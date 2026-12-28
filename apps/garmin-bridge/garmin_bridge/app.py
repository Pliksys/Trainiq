"""Puente sin estado entre Trainiq y Garmin Connect.

Reutiliza la librería `garminconnect` (la misma versión que el backend de MapRide).
No guarda nada: Trainiq le pasa en cada petición los tokens de Garmin (que guarda
cifrados en su base de datos) y recibe los datos y, si la librería los ha renovado,
los tokens nuevos. El estado intermedio del código de verificación (MFA) también lo
guarda Trainiq, cifrado.

Errores (campo `code`):
- 401 `auth`: credenciales o código incorrectos, o sesión caducada (volver a conectar).
- 429 `rate_limited`: Garmin pide esperar.
- 502 `unavailable`: no se pudo hablar con Garmin.
"""

from __future__ import annotations

import base64
import io
import logging
import re
import tempfile
import zipfile
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from garminconnect import (
    Garmin,
    GarminConnectAuthenticationError,
    GarminConnectConnectionError,
    GarminConnectTooManyRequestsError,
)
from pydantic import BaseModel, Field

log = logging.getLogger("garmin_bridge")


class TokenClient(Protocol):
    def dumps(self) -> str: ...


class GarminClient(Protocol):
    display_name: str | None
    full_name: str | None
    client: TokenClient

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]: ...
    def resume_login(self, client_state: dict[str, Any], mfa_code: str) -> tuple[Any, Any]: ...
    def get_activities_by_date(self, startdate: str, enddate: str | None = None) -> list[dict[str, Any]]: ...
    def download_activity(self, activity_id: str, dl_fmt: Any = ...) -> bytes: ...
    def upload_activity(self, activity_path: str) -> Any: ...
    def set_activity_name(self, activity_id: str, title: str) -> Any: ...
    def delete_activity(self, activity_id: str) -> Any: ...
    def get_stats(self, cdate: str) -> dict[str, Any]: ...
    def get_sleep_data(self, cdate: str) -> dict[str, Any]: ...
    def get_hrv_data(self, cdate: str) -> dict[str, Any] | None: ...
    def get_stress_data(self, cdate: str) -> dict[str, Any]: ...
    def get_training_readiness(self, cdate: str) -> list[dict[str, Any]]: ...
    def get_max_metrics_latest(self, cdate: str | None = None) -> dict[str, Any]: ...
    def get_max_metrics_range(self, start: str, end: str) -> Any: ...
    def get_training_status(self, cdate: str) -> dict[str, Any]: ...
    def get_heart_rate_zones_v2(self, generate_defaults: bool = False) -> list[dict[str, Any]]: ...
    def get_lactate_threshold(self, *, latest: bool = True) -> dict[str, Any]: ...
    def upload_workout(self, workout_json: dict[str, Any]) -> dict[str, Any]: ...
    def schedule_workout(self, workout_id: int | str, date_str: str) -> dict[str, Any]: ...
    def delete_workout(self, workout_id: int | str) -> Any: ...


ClientFactory = Callable[..., GarminClient]


def default_factory(email: str | None = None, password: str | None = None, return_on_mfa: bool = False) -> GarminClient:
    return Garmin(email=email, password=password, return_on_mfa=return_on_mfa)  # type: ignore[return-value]


class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class MfaBody(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    state: dict[str, Any]
    code: str = Field(min_length=4, max_length=12)


class TokensBody(BaseModel):
    tokens: str = Field(min_length=2)


class UploadBody(TokensBody):
    # .fit en base64 (una sesión de fuerza ocupa unos pocos KB).
    fit: str = Field(min_length=16, max_length=2_000_000)
    name: str = Field(min_length=1, max_length=200)


class NameBody(TokensBody):
    name: str = Field(min_length=1, max_length=200)


class WorkoutUpsert(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    workout: dict[str, Any]
    # Entreno anterior en Garmin: se borra y se vuelve a crear (con su programación).
    garminWorkoutId: str | None = None


class WorkoutsBody(TokensBody):
    upsert: list[WorkoutUpsert] = Field(default_factory=list, max_length=60)
    delete: list[str] = Field(default_factory=list, max_length=200)


class ActivitiesBody(TokensBody):
    start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class WellnessBody(TokensBody):
    # Como mucho 31 días por petición (5 llamadas a Garmin por día).
    dates: list[str] = Field(min_length=1, max_length=31)


class FitnessBody(TokensBody):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": code, "message": message})


def _summary(a: dict[str, Any]) -> dict[str, Any]:
    """Lo justo para decidir qué descargar (el detalle sale del .fit)."""
    return {
        "activityId": a.get("activityId"),
        "name": a.get("activityName"),
        "type": (a.get("activityType") or {}).get("typeKey"),
        "startTimeGMT": a.get("startTimeGMT"),
        "startTimeLocal": a.get("startTimeLocal"),
        "duration": a.get("duration"),
        "distance": a.get("distance"),
        "avgHr": a.get("averageHR"),
        "manual": bool(a.get("manualActivity")),
    }


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _int(v: Any) -> int | None:
    n = _num(v)
    return round(n) if n is not None else None


def _str(v: Any) -> str | None:
    return v if isinstance(v, str) and v else None


def _ts(v: Any) -> float | None:
    """Instante de Garmin en ms UTC: viene como número o como «2026-12-17T22:33:00.0» (GMT)."""
    n = _num(v)
    if n is not None:
        return n
    if isinstance(v, str) and len(v) >= 16:
        try:
            dt = datetime.fromisoformat(v[:19]).replace(tzinfo=timezone.utc)
        except ValueError:
            return None
        return dt.timestamp() * 1000
    return None


def _compact(d: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in d.items() if v is not None and v != {} and v != []}


# Fases del hipnograma de Garmin (activityLevel) → 0 profundo, 1 ligero, 2 REM, 3 despierto.
SLEEP_PHASES = {0: 0, 1: 1, 2: 2, 3: 3}
NIGHT_STEP_MIN = 5
DAY_STEP_MIN = 15


def _buckets(points: list[tuple[float, float]], start_ms: float, step_min: int, n: int) -> list[float | None]:
    """Media de los valores en tramos de `step_min` desde `start_ms` (None si no hay)."""
    sums = [0.0] * n
    counts = [0] * n
    for t, v in points:
        i = int((t - start_ms) // (step_min * 60_000))
        if 0 <= i < n:
            sums[i] += v
            counts[i] += 1
    return [round(sums[i] / counts[i], 1) if counts[i] else None for i in range(n)]


def _series(items: Any, time_key: str, value_key: str) -> list[tuple[float, float]]:
    out = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        t, v = _ts(it.get(time_key)), _num(it.get(value_key))
        # Garmin marca «sin dato» con valores negativos (estrés -1/-2).
        if t is not None and v is not None and v >= 0:
            out.append((t, v))
    return out


def night_series(sleep: dict[str, Any] | None) -> dict[str, Any] | None:
    """La noche en tramos de 5 min desde que te duermes: fases, FC, VFC, respiración, SpO2, estrés y Body Battery."""
    sl = sleep or {}
    s = sl.get("dailySleepDTO") or {}
    start, end = _num(s.get("sleepStartTimestampGMT")), _num(s.get("sleepEndTimestampGMT"))
    if start is None or end is None or end <= start:
        return None
    n = int((end - start) // (NIGHT_STEP_MIN * 60_000)) + 1
    levels = []
    for lv in sl.get("sleepLevels") or []:
        a, b, ph = _ts(lv.get("startGMT")), _ts(lv.get("endGMT")), _num(lv.get("activityLevel"))
        if a is None or b is None or ph is None or round(ph) not in SLEEP_PHASES:
            continue
        levels.append([round((a - start) / 60_000), round((b - start) / 60_000), SLEEP_PHASES[round(ph)]])
    out = {
        "stepMin": NIGHT_STEP_MIN,
        "levels": levels,
        "hr": _buckets(_series(sl.get("sleepHeartRate"), "startGMT", "value"), start, NIGHT_STEP_MIN, n),
        "hrv": _buckets(_series(sl.get("hrvData"), "startGMT", "value"), start, NIGHT_STEP_MIN, n),
        "resp": _buckets(_series(sl.get("wellnessEpochRespirationDataDTOList"), "startTimeGMT", "respirationValue"), start, NIGHT_STEP_MIN, n),
        "spo2": _buckets(_series(sl.get("wellnessEpochSPO2DataDTOList"), "epochTimestamp", "spo2Reading"), start, NIGHT_STEP_MIN, n),
        "stress": _buckets(_series(sl.get("sleepStress"), "startGMT", "value"), start, NIGHT_STEP_MIN, n),
        "bodyBattery": _buckets(_series(sl.get("sleepBodyBattery"), "startGMT", "value"), start, NIGHT_STEP_MIN, n),
    }
    # Una serie sin ningún dato no se manda.
    return {k: v for k, v in out.items() if not (isinstance(v, list) and all(x is None for x in v))}


def _local_offset_ms(stress: dict[str, Any], sleep_dto: dict[str, Any]) -> float | None:
    """Diferencia entre la hora local y la UTC de ese día, según Garmin."""
    a, b = _ts(stress.get("startTimestampLocal")), _ts(stress.get("startTimestampGMT"))
    if a is None or b is None:
        a, b = _num(sleep_dto.get("sleepStartTimestampLocal")), _num(sleep_dto.get("sleepStartTimestampGMT"))
    if a is None or b is None or abs(a - b) > 14 * 3600_000:
        return None
    return a - b


def day_series(date: str, stress: dict[str, Any] | None, sleep_dto: dict[str, Any]) -> dict[str, Any] | None:
    """Estrés y Body Battery del día en tramos de 15 min (hora local, de 0 a 24 h)."""
    st = stress or {}
    offset = _local_offset_ms(st, sleep_dto)
    if offset is None:
        return None
    day_start = datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp() * 1000 - offset
    n = 24 * 60 // DAY_STEP_MIN
    stress_pts = []
    for row in st.get("stressValuesArray") or []:
        if isinstance(row, list) and len(row) >= 2:
            t, v = _num(row[0]), _num(row[1])
            if t is not None and v is not None and v >= 0:
                stress_pts.append((t, v))
    bb_pts = []
    for row in st.get("bodyBatteryValuesArray") or []:
        if isinstance(row, list) and len(row) >= 2:
            # [instante, "MEASURED", nivel, versión] (o [instante, nivel]).
            t = _num(row[0])
            v = _num(row[2]) if len(row) >= 3 and _num(row[2]) is not None else _num(row[1])
            if t is not None and v is not None and v >= 0:
                bb_pts.append((t, v))
    out = {
        "stepMin": DAY_STEP_MIN,
        "stress": _buckets(stress_pts, day_start, DAY_STEP_MIN, n),
        "bodyBattery": _buckets(bb_pts, day_start, DAY_STEP_MIN, n),
    }
    out = {k: v for k, v in out.items() if not (isinstance(v, list) and all(x is None for x in v))}
    return out if len(out) > 1 else None


def _readiness(items: Any) -> dict[str, Any]:
    """La lectura más reciente de la disposición para entrenar del día."""
    rows = [r for r in (items if isinstance(items, list) else [items] if isinstance(items, dict) else []) if isinstance(r, dict)]
    if not rows:
        return {}
    r = max(rows, key=lambda x: str(x.get("timestamp") or x.get("timestampLocal") or ""))
    return _compact(
        {
            "score": _int(r.get("score")),
            "level": _str(r.get("level")),
            "feedback": _str(r.get("feedbackShort")),
            "recoveryTimeMin": _int(r.get("recoveryTime")),
            "factors": _compact(
                {
                    "sleep": _int(r.get("sleepScoreFactorPercent")),
                    "recovery": _int(r.get("recoveryTimeFactorPercent")),
                    "acwr": _int(r.get("acwrFactorPercent")),
                    "hrv": _int(r.get("hrvFactorPercent")),
                    "stressHistory": _int(r.get("stressHistoryFactorPercent")),
                }
            ),
        }
    )


def _vo2(m: Any, key: str, until: str | None = None) -> float | None:
    """VO₂máx de carrera (`generic`) o bici (`cycling`): el más reciente, sin pasar de `until`."""
    rows = [r.get(key) for r in (m if isinstance(m, list) else [m]) if isinstance(r, dict)]
    rows = [r for r in rows if isinstance(r, dict) and (until is None or "" < str(r.get("calendarDate") or "") <= until)]
    d = max(rows, key=lambda r: str(r.get("calendarDate") or ""), default={})
    v = _num(d.get("vo2MaxPreciseValue"))
    return v if v is not None else _num(d.get("vo2MaxValue"))


def _vo2_history(m: Any) -> list[dict[str, Any]]:
    """VO₂máx de cada semana (su lunes) con datos: el último de carrera y de bici."""
    weeks: dict[str, dict[str, Any]] = {}
    rows = [r for r in (m if isinstance(m, list) else []) if isinstance(r, dict)]
    for key, name in (("generic", "run"), ("cycling", "bike")):
        for r in sorted((r[key] for r in rows if isinstance(r.get(key), dict)), key=lambda r: str(r.get("calendarDate") or "")):
            v = _vo2({key: r}, key)
            try:
                day = datetime.fromisoformat(str(r.get("calendarDate"))[:10])
            except ValueError:
                continue
            if v is not None:
                monday = (day - timedelta(days=day.weekday())).date().isoformat()
                weeks.setdefault(monday, {"date": monday})[name] = v
    return [weeks[k] for k in sorted(weeks)]


def _device(by_device: Any) -> dict[str, Any]:
    """Los datos del reloj principal (Garmin los da por dispositivo); si no lo marca, los más recientes."""
    rows = [r for r in by_device.values() if isinstance(r, dict)] if isinstance(by_device, dict) else []
    return max(rows, key=lambda r: (bool(r.get("primaryTrainingDevice")), str(r.get("calendarDate") or "")), default={})


def _phrase(v: Any) -> str | None:
    """«MAINTAINING_3» → «MAINTAINING»."""
    s = _str(v)
    return re.sub(r"_\d+$", "", s) if s else None


def _has_status(status: Any) -> bool:
    st = status if isinstance(status, dict) else {}
    return bool(_device((st.get("mostRecentTrainingStatus") or {}).get("latestTrainingStatusData")))


def fitness_summary(vo2: Any, vo2_prev: Any, prev_until: str, status: Any, vo2_year: Any = None) -> dict[str, Any]:
    """VO₂máx (el de hoy, el de hace 30 días y su evolución), estado de entrenamiento, carga y su reparto."""
    st = status if isinstance(status, dict) else {}
    ts = _device((st.get("mostRecentTrainingStatus") or {}).get("latestTrainingStatusData"))
    acute = ts.get("acuteTrainingLoadDTO") or {}
    bal = _device((st.get("mostRecentTrainingLoadBalance") or {}).get("metricsTrainingLoadBalanceDTOMap"))
    return _compact(
        {
            "vo2max": _compact(
                {
                    "run": _vo2(vo2, "generic"),
                    "bike": _vo2(vo2, "cycling"),
                    "runPrev": _vo2(vo2_prev, "generic", prev_until),
                    "bikePrev": _vo2(vo2_prev, "cycling", prev_until),
                }
            ),
            "vo2History": _vo2_history(vo2_year),
            "status": _phrase(ts.get("trainingStatusFeedbackPhrase")),
            "load": _compact(
                {
                    "acute": _int(acute.get("dailyTrainingLoadAcute")),
                    "chronic": _int(acute.get("dailyTrainingLoadChronic")),
                    "ratio": _num(acute.get("dailyAcuteChronicWorkloadRatio")),
                    "status": _str(acute.get("acwrStatus")),
                }
            ),
            "balance": _compact(
                {
                    "aerobicLow": _int(bal.get("monthlyLoadAerobicLow")),
                    "aerobicHigh": _int(bal.get("monthlyLoadAerobicHigh")),
                    "anaerobic": _int(bal.get("monthlyLoadAnaerobic")),
                    "feedback": _phrase(bal.get("trainingBalanceFeedbackPhrase")),
                }
            ),
        }
    )


SLEEP_SUBSCORES = {
    "totalDuration": "duration",
    "stress": "stress",
    "awakeCount": "awakeCount",
    "remPercentage": "rem",
    "lightPercentage": "light",
    "deepPercentage": "deep",
    "restlessness": "restlessness",
}


def wellness_details(
    stats: dict[str, Any] | None,
    sleep: dict[str, Any] | None,
    hrv: dict[str, Any] | None,
    stress: dict[str, Any] | None,
    readiness: Any,
) -> dict[str, Any]:
    """Todo lo demás que da Garmin del día (lo que no tiene columna propia en Trainiq)."""
    st = stats or {}
    sl = sleep or {}
    s = sl.get("dailySleepDTO") or {}
    scores = s.get("sleepScores") or {}
    h = (hrv or {}).get("hrvSummary") or {}
    base = h.get("baseline") or {}
    hr_night = [v for _, v in _series(sl.get("sleepHeartRate"), "startGMT", "value")]
    sub = {}
    for key, name in SLEEP_SUBSCORES.items():
        v = scores.get(key) or {}
        q = _compact({"value": _int(v.get("value")), "qualifier": _str(v.get("qualifierKey"))})
        if q:
            sub[name] = q
    return _compact(
        {
            "day": _compact(
                {
                    "steps": _int(st.get("totalSteps")),
                    "stepGoal": _int(st.get("dailyStepGoal")),
                    "distanceM": _int(st.get("totalDistanceMeters")),
                    "activeKcal": _int(st.get("activeKilocalories")),
                    "totalKcal": _int(st.get("totalKilocalories")),
                    "floorsUp": _num(st.get("floorsAscended")),
                    "floorsDown": _num(st.get("floorsDescended")),
                    "moderateMin": _int(st.get("moderateIntensityMinutes")),
                    "vigorousMin": _int(st.get("vigorousIntensityMinutes")),
                    "intensityGoalMin": _int(st.get("intensityMinutesGoal")),
                    "activeS": _int(st.get("activeSeconds")),
                    "highlyActiveS": _int(st.get("highlyActiveSeconds")),
                    "sedentaryS": _int(st.get("sedentarySeconds")),
                    "minHr": _int(st.get("minHeartRate")),
                    "maxHr": _int(st.get("maxHeartRate")),
                    "restingHr7d": _int(st.get("lastSevenDaysAvgRestingHeartRate")),
                    "stressAvg": _int(st.get("averageStressLevel")) if (_num(st.get("averageStressLevel")) or 0) >= 0 else None,
                    "stressMax": _int(st.get("maxStressLevel")) if (_num(st.get("maxStressLevel")) or 0) >= 0 else None,
                    "restStressS": _int(st.get("restStressDuration")),
                    "lowStressS": _int(st.get("lowStressDuration")),
                    "mediumStressS": _int(st.get("mediumStressDuration")),
                    "highStressS": _int(st.get("highStressDuration")),
                    "bodyBatteryCharged": _int(st.get("bodyBatteryChargedValue")),
                    "bodyBatteryDrained": _int(st.get("bodyBatteryDrainedValue")),
                    "bodyBatteryAtWake": _int(st.get("bodyBatteryAtWakeTime")),
                    "bodyBatteryLatest": _int(st.get("bodyBatteryMostRecentValue")),
                    "spo2Avg": _num(st.get("averageSpo2")),
                    "spo2Low": _num(st.get("lowestSpo2")),
                    "respirationAvg": _num(st.get("avgWakingRespirationValue")),
                }
            ),
            "sleep": _compact(
                {
                    "napS": _int(s.get("napTimeSeconds")),
                    "awakeCount": _int(s.get("awakeCount")),
                    "restlessMoments": _int(sl.get("restlessMomentsCount")),
                    "avgHr": round(sum(hr_night) / len(hr_night), 1) if hr_night else None,
                    "avgStress": _num(s.get("avgSleepStress")),
                    "respirationAvg": _num(s.get("averageRespirationValue")),
                    "respirationLow": _num(s.get("lowestRespirationValue")),
                    "respirationHigh": _num(s.get("highestRespirationValue")),
                    "spo2Avg": _num(s.get("averageSpO2Value")) or _num(s.get("avgSpO2")),
                    "spo2Low": _num(s.get("lowestSpO2Value")),
                    "bodyBatteryChange": _int(sl.get("bodyBatteryChange")),
                    "breathingDisruption": _str(s.get("breathingDisruptionSeverity")),
                    "feedback": _str(s.get("sleepScoreFeedback")),
                    "scores": sub,
                }
            ),
            "hrv": _compact(
                {
                    "max5Min": _num(h.get("lastNight5MinHigh")),
                    "feedback": _str(h.get("feedbackPhrase")),
                    "baseline": _compact(
                        {
                            "lowUpper": _num(base.get("lowUpper")),
                            "balancedLow": _num(base.get("balancedLow")),
                            "balancedUpper": _num(base.get("balancedUpper")),
                        }
                    ),
                }
            ),
            "readiness": _readiness(readiness),
        }
    )


def wellness_day(
    date: str,
    stats: dict[str, Any] | None,
    sleep: dict[str, Any] | None,
    hrv: dict[str, Any] | None,
    stress: dict[str, Any] | None = None,
    readiness: Any = None,
) -> dict[str, Any]:
    """Métricas de un día: sueño de la noche anterior, Body Battery, FC en reposo y VFC, y el resto en `details` y `series`."""
    s = (sleep or {}).get("dailySleepDTO") or {}
    scores = s.get("sleepScores") or {}
    h = (hrv or {}).get("hrvSummary") or {}
    st = stats or {}
    series = _compact({"night": night_series(sleep), "day": day_series(date, stress, s)})
    return {
        "date": date,
        "sleepSeconds": _num(s.get("sleepTimeSeconds")),
        "deepSleepSeconds": _num(s.get("deepSleepSeconds")),
        "lightSleepSeconds": _num(s.get("lightSleepSeconds")),
        "remSleepSeconds": _num(s.get("remSleepSeconds")),
        "awakeSleepSeconds": _num(s.get("awakeSleepSeconds")),
        "sleepScore": _num((scores.get("overall") or {}).get("value")),
        # Hora local de acostarse y levantarse (ms desde 1970 en hora local de Garmin).
        "sleepStartLocal": _num(s.get("sleepStartTimestampLocal")),
        "sleepEndLocal": _num(s.get("sleepEndTimestampLocal")),
        "bodyBatteryHigh": _num(st.get("bodyBatteryHighestValue")),
        "bodyBatteryLow": _num(st.get("bodyBatteryLowestValue")),
        "restingHr": _num(st.get("restingHeartRate")),
        "hrvLastNight": _num(h.get("lastNightAvg")),
        "hrvWeeklyAvg": _num(h.get("weeklyAvg")),
        "hrvStatus": h.get("status") if isinstance(h.get("status"), str) else None,
        "details": wellness_details(stats, sleep, hrv, stress, readiness) or None,
        "series": series or None,
    }


# Deportes de las zonas de FC de Garmin → deportes de Trainiq.
HR_SPORTS = {"DEFAULT": "default", "RUNNING": "run", "CYCLING": "bike", "SWIMMING": "swim"}


def hr_thresholds(zones: list[dict[str, Any]] | None, lt: dict[str, Any] | None) -> dict[str, Any]:
    """FC máxima, en reposo y umbral de lactato que usa Garmin en cada deporte."""
    sports = []
    for z in zones or []:
        sport = HR_SPORTS.get(str(z.get("sport") or "").upper())
        if not sport:
            continue
        sports.append(
            {
                "sport": sport,
                "method": z.get("trainingMethod") if isinstance(z.get("trainingMethod"), str) else None,
                "maxHr": _num(z.get("maxHeartRateUsed")),
                "restHr": _num(z.get("restingHeartRateUsed")),
                "lthr": _num(z.get("lactateThresholdHeartRateUsed")),
            }
        )
    hr = ((lt or {}).get("speed_and_heart_rate")) or {}
    return {
        "sports": sports,
        # Último umbral de lactato detectado por el reloj (carrera).
        "lactateThreshold": {
            "heartRate": _num(hr.get("heartRate")),
            "heartRateCycling": _num(hr.get("heartRateCycling")),
            "date": hr.get("calendarDate") if isinstance(hr.get("calendarDate"), str) else None,
        },
    }


def uploaded_id(result: Any) -> int | None:
    """Id de la actividad en la respuesta de subida (Garmin a veces la procesa después y no lo da)."""
    try:
        if hasattr(result, "json"):
            result = result.json()
        ok = ((result or {}).get("detailedImportResult") or {}).get("successes") or []
        return ok[0].get("internalId") if ok else None
    except Exception:  # noqa: BLE001
        return None


def extract_fit(data: bytes) -> bytes:
    """El "original" de Garmin es un zip con el .fit dentro (a veces ya es el .fit)."""
    if data[:2] != b"PK":
        return data
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".fit")] or z.namelist()
        if not names:
            raise _error(502, "unavailable", "El fichero de Garmin está vacío")
        return z.read(names[0])


def create_app(factory: ClientFactory = default_factory) -> FastAPI:
    app = FastAPI(title="Trainiq Garmin bridge", docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(HTTPException)
    async def http_error(_req: Any, exc: HTTPException) -> JSONResponse:
        detail = exc.detail if isinstance(exc.detail, dict) else {"code": "error", "message": str(exc.detail)}
        return JSONResponse(status_code=exc.status_code, content=detail)

    def call(fn: Callable[[], Any]) -> Any:
        try:
            return fn()
        except HTTPException:
            raise
        except GarminConnectAuthenticationError:
            raise _error(401, "auth", "Sesión de Garmin no válida: vuelve a conectar la cuenta")
        except GarminConnectTooManyRequestsError:
            raise _error(429, "rate_limited", "Garmin pide esperar un poco")
        except GarminConnectConnectionError as e:
            log.warning("Error de conexión con Garmin: %s", type(e).__name__)
            raise _error(502, "unavailable", "No se pudo hablar con Garmin")

    def session(tokens: str) -> GarminClient:
        client = factory()
        call(lambda: client.login(tokens))  # la librería acepta el JSON de tokens directamente
        return client

    def connected(client: GarminClient) -> dict[str, Any]:
        return {"status": "connected", "tokens": client.client.dumps(), "displayName": client.full_name or client.display_name}

    def with_tokens(client: GarminClient, original: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Devuelve los tokens solo si la librería los ha renovado."""
        try:
            current = client.client.dumps()
        except Exception:  # noqa: BLE001
            current = original
        return {**payload, "tokens": current if current != original else None}

    @app.get("/healthz")
    def healthz() -> dict[str, bool]:
        return {"ok": True}

    @app.post("/login")
    def login(body: LoginBody) -> dict[str, Any]:
        client = factory(email=body.email, password=body.password, return_on_mfa=True)
        status, state = call(client.login)
        if status == "needs_mfa":
            return {"status": "mfa_required", "state": state}
        return connected(client)

    @app.post("/login/mfa")
    def login_mfa(body: MfaBody) -> dict[str, Any]:
        client = factory(email=body.email, return_on_mfa=True)
        call(lambda: client.resume_login(body.state, body.code.strip()))
        return connected(client)

    @app.post("/activities")
    def activities(body: ActivitiesBody) -> dict[str, Any]:
        client = session(body.tokens)
        items = call(lambda: client.get_activities_by_date(body.start, body.end))
        return with_tokens(client, body.tokens, {"activities": [_summary(a) for a in items or []]})

    @app.post("/activities/{activity_id}/fit")
    def activity_fit(activity_id: int, body: TokensBody) -> dict[str, Any]:
        client = session(body.tokens)
        data = call(lambda: client.download_activity(str(activity_id), dl_fmt=Garmin.ActivityDownloadFormat.ORIGINAL))
        fit = extract_fit(data)
        return with_tokens(client, body.tokens, {"fit": base64.b64encode(fit).decode()})

    @app.post("/activities/upload")
    def upload(body: UploadBody) -> dict[str, Any]:
        """Sube una actividad .fit hecha en Trainiq y le pone su nombre.

        `activityId` es null si Garmin aún no ha dado el id o si ya la tenía (409): en los dos
        casos cuenta como subida y Trainiq la reconoce al sincronizar.
        """
        try:
            data = base64.b64decode(body.fit, validate=True)
        except ValueError:
            raise _error(422, "bad_fit", "El archivo no es un .fit válido")
        if data[8:12] != b".FIT":
            raise _error(422, "bad_fit", "El archivo no es un .fit válido")
        client = session(body.tokens)

        def send() -> Any:
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "trainiq.fit"
                path.write_bytes(data)
                try:
                    return client.upload_activity(str(path))
                except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
                    raise
                except Exception as e:  # noqa: BLE001
                    if "409" in str(e) or "duplicate" in str(e).lower():
                        return None
                    log.warning("Error subiendo una actividad: %s", type(e).__name__)
                    raise _error(502, "upload_failed", "Garmin no aceptó la actividad")

        activity_id = uploaded_id(call(send))
        if activity_id is not None:
            try:
                client.set_activity_name(str(activity_id), body.name)
            except Exception as e:  # noqa: BLE001  (ya está subida: sin nombre también vale)
                log.warning("No se pudo poner nombre a la actividad: %s", type(e).__name__)
        return with_tokens(client, body.tokens, {"activityId": activity_id})

    @app.post("/activities/{activity_id}/name")
    def rename_activity(activity_id: int, body: NameBody) -> dict[str, Any]:
        """Pone nombre a una actividad que subió Trainiq (si al subirla Garmin aún no dio su id)."""
        client = session(body.tokens)
        call(lambda: client.set_activity_name(str(activity_id), body.name))
        return with_tokens(client, body.tokens, {})

    @app.post("/activities/{activity_id}/delete")
    def delete_activity(activity_id: int, body: TokensBody) -> dict[str, Any]:
        """Borra una actividad que subió Trainiq (Trainiq solo pide borrar las suyas)."""
        client = session(body.tokens)
        try:
            call(lambda: client.delete_activity(str(activity_id)))
        except HTTPException as e:
            cause = str(e.__context__ or "")
            if e.status_code != 502 or "404" not in cause:
                raise
        return with_tokens(client, body.tokens, {})

    @app.post("/hr-thresholds")
    def hr(body: TokensBody) -> dict[str, Any]:
        """FC máxima, en reposo y umbral de lactato por deporte (zonas de FC de Garmin)."""
        client = session(body.tokens)
        zones = call(lambda: client.get_heart_rate_zones_v2())
        try:
            lt = call(lambda: client.get_lactate_threshold(latest=True))
        except HTTPException as e:
            if e.status_code in (401, 429):
                raise
            lt = None
        return with_tokens(client, body.tokens, hr_thresholds(zones, lt))

    @app.post("/workouts")
    def workouts(body: WorkoutsBody) -> dict[str, Any]:
        """Entrenos de Trainiq en el calendario de Garmin (para el reloj).

        `delete` borra entrenos (y su programación) creados antes por Trainiq; `upsert` sube
        cada entreno y lo programa en su fecha. Los errores de un entreno no paran el resto.
        """
        client = session(body.tokens)

        def attempt(fn: Callable[[], Any]) -> tuple[Any, str | None]:
            try:
                return call(fn), None
            except HTTPException as e:
                if e.status_code in (401, 429):
                    raise
                detail = e.detail if isinstance(e.detail, dict) else {}
                return None, str(detail.get("message") or e.detail)
            except Exception as e:  # noqa: BLE001  (p. ej. Garmin rechaza el JSON)
                log.warning("Garmin rechazó un entreno: %s", e)
                return None, str(e)[:300] or type(e).__name__

        deleted: list[str] = []
        for wid in body.delete:
            _, err = attempt(lambda wid=wid: client.delete_workout(wid))
            # Si ya no existe en Garmin, también cuenta como borrado.
            if err is None or "404" in err or "not found" in err.lower():
                deleted.append(wid)

        results: list[dict[str, Any]] = []
        for item in body.upsert:
            if item.garminWorkoutId:
                attempt(lambda item=item: client.delete_workout(item.garminWorkoutId))
            created, err = attempt(lambda item=item: client.upload_workout(item.workout))
            wid = (created or {}).get("workoutId") if isinstance(created, dict) else None
            if not wid:
                results.append({"key": item.key, "error": err or "Garmin no devolvió el entreno"})
                continue
            sched, err = attempt(lambda wid=wid, item=item: client.schedule_workout(wid, item.date))
            sid = None
            if isinstance(sched, dict):
                sid = sched.get("workoutScheduleId") or sched.get("scheduleId") or sched.get("id")
            results.append({"key": item.key, "workoutId": str(wid), "scheduleId": str(sid) if sid else None, "error": err})
        return with_tokens(client, body.tokens, {"results": results, "deleted": deleted})

    def optional(fn: Callable[[], Any]) -> Any:
        # Un dato que falta (p. ej. sin VFC esa noche) no estropea el resto.
        try:
            return call(fn)
        except HTTPException as e:
            if e.status_code in (401, 429):
                raise
            return None
        except Exception:  # noqa: BLE001
            return None

    @app.post("/fitness")
    def fitness(body: FitnessBody) -> dict[str, Any]:
        """VO₂máx, estado de entrenamiento y carga en una fecha."""
        client = session(body.tokens)
        day = datetime.fromisoformat(body.date)
        month_ago = (day - timedelta(days=30)).date().isoformat()
        # «latest» parece dar el último aunque se pida otra fecha: el de hace un mes sale del histórico.
        # Con el año entero basta una petición; si Garmin no lo da, se piden solo los dos últimos meses.
        year = optional(lambda: client.get_max_metrics_range((day - timedelta(days=365)).date().isoformat(), body.date))
        prev = year
        if _vo2(year, "generic", month_ago) is None and _vo2(year, "cycling", month_ago) is None:
            since = (day - timedelta(days=60)).date().isoformat()
            prev = optional(lambda: client.get_max_metrics_range(since, month_ago))
        status = optional(lambda: client.get_training_status(body.date))
        if not _has_status(status):
            # Pasada la medianoche, Garmin aún no tiene el estado del día nuevo: vale el de ayer.
            yesterday = (day - timedelta(days=1)).date().isoformat()
            status = optional(lambda: client.get_training_status(yesterday))
        summary = fitness_summary(
            optional(lambda: client.get_max_metrics_latest(body.date)),
            prev,
            month_ago,
            status,
            year,
        )
        return with_tokens(client, body.tokens, {"fitness": summary})

    @app.post("/wellness")
    def wellness(body: WellnessBody) -> dict[str, Any]:
        """Métricas diarias de cada fecha: sueño, Body Battery, FC en reposo, VFC, estrés, disposición y el resto."""
        client = session(body.tokens)

        days = []
        for d in body.dates:
            days.append(
                wellness_day(
                    d,
                    optional(lambda d=d: client.get_stats(d)),
                    optional(lambda d=d: client.get_sleep_data(d)),
                    optional(lambda d=d: client.get_hrv_data(d)),
                    optional(lambda d=d: client.get_stress_data(d)),
                    optional(lambda d=d: client.get_training_readiness(d)),
                )
            )
        return with_tokens(client, body.tokens, {"days": days})

    return app
