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
import zipfile
from collections.abc import Callable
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
    def get_stats(self, cdate: str) -> dict[str, Any]: ...
    def get_sleep_data(self, cdate: str) -> dict[str, Any]: ...
    def get_hrv_data(self, cdate: str) -> dict[str, Any] | None: ...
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
    # Como mucho 31 días por petición (3 llamadas a Garmin por día).
    dates: list[str] = Field(min_length=1, max_length=31)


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
        "manual": bool(a.get("manualActivity")),
    }


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def wellness_day(date: str, stats: dict[str, Any] | None, sleep: dict[str, Any] | None, hrv: dict[str, Any] | None) -> dict[str, Any]:
    """Métricas de un día: sueño de la noche anterior, Body Battery, FC en reposo y VFC."""
    s = (sleep or {}).get("dailySleepDTO") or {}
    scores = s.get("sleepScores") or {}
    h = (hrv or {}).get("hrvSummary") or {}
    st = stats or {}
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

    @app.post("/wellness")
    def wellness(body: WellnessBody) -> dict[str, Any]:
        """Métricas diarias (sueño, Body Battery, FC en reposo, VFC) de cada fecha."""
        client = session(body.tokens)

        def optional(fn: Callable[[], Any]) -> Any:
            # Un dato que falta (p. ej. sin VFC esa noche) no estropea el resto del día.
            try:
                return call(fn)
            except HTTPException as e:
                if e.status_code in (401, 429):
                    raise
                return None
            except Exception:  # noqa: BLE001
                return None

        days = []
        for d in body.dates:
            days.append(
                wellness_day(
                    d,
                    optional(lambda d=d: client.get_stats(d)),
                    optional(lambda d=d: client.get_sleep_data(d)),
                    optional(lambda d=d: client.get_hrv_data(d)),
                )
            )
        return with_tokens(client, body.tokens, {"days": days})

    return app
