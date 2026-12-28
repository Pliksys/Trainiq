from __future__ import annotations

import base64
import io
import json
import zipfile
from typing import Any

import pytest
from fastapi.testclient import TestClient
from garminconnect import GarminConnectAuthenticationError, GarminConnectConnectionError, GarminConnectTooManyRequestsError

from garmin_bridge.app import create_app, extract_fit


class FakeTokens:
    def __init__(self, owner: "FakeGarmin") -> None:
        self.owner = owner

    def dumps(self) -> str:
        return json.dumps({"email": self.owner.email, "gen": self.owner.gen})


class FakeGarmin:
    """Imita la parte de `garminconnect.Garmin` que usa el puente."""

    mfa_emails: set[str] = {"mfa@x.es"}
    refresh = False
    rate_limited = False
    no_status = False
    empty_status_on: str | None = None
    no_year = False

    class ActivityDownloadFormat:
        ORIGINAL = "original"

    def __init__(self, email: str | None = None, password: str | None = None, return_on_mfa: bool = False) -> None:
        self.email, self.password, self.gen = email, password, 0
        self.display_name = None
        self.full_name = None
        self.client = FakeTokens(self)

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]:
        if tokenstore:
            data = json.loads(tokenstore)
            if data.get("email") == "caducada@x.es":
                raise GarminConnectAuthenticationError("caducada")
            self.email, self.gen = data["email"], data["gen"] + (1 if FakeGarmin.refresh else 0)
            return None, None
        if self.password != "buena":
            raise GarminConnectAuthenticationError("credenciales")
        if self.email in FakeGarmin.mfa_emails:
            return "needs_mfa", {"cookies": "x"}
        self.full_name = "Atleta"
        return None, None

    def resume_login(self, client_state: dict[str, Any], mfa_code: str) -> tuple[Any, Any]:
        if mfa_code != "123456" or client_state != {"cookies": "x"}:
            raise GarminConnectAuthenticationError("código")
        self.full_name = "Atleta MFA"
        return None, None

    def get_activities_by_date(self, startdate: str, enddate: str | None = None) -> list[dict[str, Any]]:
        if FakeGarmin.rate_limited:
            raise GarminConnectTooManyRequestsError("espera")
        return [{"activityId": 42, "activityName": "Rodaje", "activityType": {"typeKey": "running"}, "startTimeGMT": "2026-12-01 07:00:00", "duration": 3000.0, "distance": 10000.0}]

    uploaded: list[bytes] = []
    names: dict[str, str] = {}
    removed: list[str] = []
    upload_error: Exception | None = None
    upload_result: dict[str, Any] = {"detailedImportResult": {"successes": [{"internalId": 77}]}}

    def upload_activity(self, activity_path: str) -> Any:
        if FakeGarmin.upload_error:
            raise FakeGarmin.upload_error
        with open(activity_path, "rb") as f:
            FakeGarmin.uploaded.append(f.read())
        return FakeGarmin.upload_result

    def set_activity_name(self, activity_id: str, title: str) -> Any:
        FakeGarmin.names[activity_id] = title

    def delete_activity(self, activity_id: str) -> Any:
        if activity_id == "404":
            raise GarminConnectConnectionError("HTTP 404 Not Found")
        if activity_id == "500":
            raise GarminConnectConnectionError("HTTP 500")
        FakeGarmin.removed.append(activity_id)

    def get_stats(self, cdate: str) -> dict[str, Any]:
        return {
            "restingHeartRate": 48,
            "bodyBatteryHighestValue": 78,
            "bodyBatteryLowestValue": 21,
            "totalSteps": 8421,
            "dailyStepGoal": 10000,
            "averageStressLevel": 27,
            "maxStressLevel": -1,
        }

    def get_sleep_data(self, cdate: str) -> dict[str, Any]:
        return {
            "dailySleepDTO": {
                "sleepTimeSeconds": 25200,
                "deepSleepSeconds": 5400,
                "lightSleepSeconds": 14400,
                "remSleepSeconds": 5400,
                "awakeSleepSeconds": 600,
                "sleepScores": {"overall": {"value": 82, "qualifierKey": "GOOD"}},
                "sleepStartTimestampLocal": 1796515200000,
                "sleepEndTimestampLocal": 1796541000000,
                # 00:00 local (UTC+1) = 23:00 UTC del día anterior.
                "sleepStartTimestampGMT": 1796511600000,
                "sleepEndTimestampGMT": 1796537400000,
                "awakeCount": 2,
                "avgSleepStress": 18.0,
                "averageSpO2Value": 96.0,
                "lowestSpO2Value": 88,
            },
            "restlessMomentsCount": 31,
            "bodyBatteryChange": 52,
            "sleepLevels": [
                {"startGMT": "2026-12-05T23:00:00.0", "endGMT": "2026-12-05T23:40:00.0", "activityLevel": 1.0},
                {"startGMT": "2026-12-05T23:40:00.0", "endGMT": "2026-12-06T00:30:00.0", "activityLevel": 0.0},
                {"startGMT": "2026-12-06T00:30:00.0", "endGMT": "2026-12-06T00:40:00.0", "activityLevel": 3.0},
            ],
            "sleepHeartRate": [
                {"value": 50, "startGMT": 1796511600000},
                {"value": 54, "startGMT": 1796511720000},
                {"value": 46, "startGMT": 1796511900000},
            ],
            "hrvData": [{"value": 60.0, "startGMT": 1796511600000}],
            "sleepStress": [{"value": -1, "startGMT": 1796511600000}],
        }

    def get_stress_data(self, cdate: str) -> dict[str, Any]:
        return {
            "startTimestampGMT": "2026-11-30T23:00:00.0",
            "startTimestampLocal": "2026-12-01T00:00:00.0",
            # 00:00 y 00:20 locales.
            "stressValuesArray": [[1796079600000, 20], [1796080800000, -2]],
            "bodyBatteryValuesArray": [[1796079600000, "MEASURED", 30, 2.0], [1796080800000, "MEASURED", 34, 2.0]],
        }

    def get_training_readiness(self, cdate: str) -> list[dict[str, Any]]:
        return [
            {"timestamp": "2026-12-01T05:40:00.0", "score": 40, "level": "LOW", "hrvFactorPercent": 70},
            {"timestamp": "2026-12-01T07:10:00.0", "score": 63, "level": "MODERATE", "recoveryTime": 600, "feedbackShort": "WELL_RECOVERED"},
        ]

    def get_hrv_data(self, cdate: str) -> dict[str, Any] | None:
        if cdate == "2026-12-02":
            raise RuntimeError("sin VFC esa noche")
        return {"hrvSummary": {"lastNightAvg": 54, "weeklyAvg": 51, "status": "BALANCED"}}

    def get_max_metrics_latest(self, cdate: str | None = None) -> dict[str, Any]:
        # Como Garmin: el último, se pida la fecha que se pida.
        return {"generic": {"calendarDate": "2026-12-27", "vo2MaxPreciseValue": 54.3, "vo2MaxValue": 54.0}, "cycling": {"calendarDate": "2026-12-27", "vo2MaxValue": 58.0}}

    def get_max_metrics_range(self, start: str, end: str) -> Any:
        if (start, end) == ("2025-12-27", "2026-12-27"):
            if FakeGarmin.no_year:
                raise GarminConnectConnectionError("HTTP 400")
        else:
            assert (start, end) == ("2026-10-28", "2026-11-27")
        return [
            {"generic": {"calendarDate": "2026-11-26", "vo2MaxPreciseValue": 53.8}, "cycling": None},
            {"generic": {"calendarDate": "2026-11-10", "vo2MaxPreciseValue": 53.1}, "cycling": {"calendarDate": "2026-11-10", "vo2MaxPreciseValue": 57.7}},
            {"generic": {"calendarDate": "2026-12-27", "vo2MaxPreciseValue": 54.3}, "cycling": None},
        ]

    def get_training_status(self, cdate: str) -> dict[str, Any]:
        if FakeGarmin.no_status:
            raise GarminConnectConnectionError("HTTP 500")
        if cdate == FakeGarmin.empty_status_on:
            return {"mostRecentTrainingStatus": None, "mostRecentTrainingLoadBalance": None}
        return {
            "mostRecentTrainingStatus": {
                "latestTrainingStatusData": {
                    "1": {"calendarDate": "2026-12-27", "trainingStatusFeedbackPhrase": "DETRAINING_1", "primaryTrainingDevice": False},
                    "2": {
                        "calendarDate": "2026-12-26",
                        "trainingStatusFeedbackPhrase": "MAINTAINING_3",
                        "primaryTrainingDevice": True,
                        "acuteTrainingLoadDTO": {"dailyTrainingLoadAcute": 862, "dailyTrainingLoadChronic": 713, "dailyAcuteChronicWorkloadRatio": 1.2, "acwrStatus": "OPTIMAL"},
                    },
                }
            },
            "mostRecentTrainingLoadBalance": {
                "metricsTrainingLoadBalanceDTOMap": {
                    "2": {"monthlyLoadAerobicLow": 1112.9, "monthlyLoadAerobicHigh": 1272.3, "monthlyLoadAnaerobic": 322.4, "trainingBalanceFeedbackPhrase": "BALANCED", "primaryTrainingDevice": True}
                }
            },
        }

    def get_heart_rate_zones_v2(self, generate_defaults: bool = False) -> list[dict[str, Any]]:
        return [
            {"sport": "DEFAULT", "trainingMethod": "LACTATE_THRESHOLD", "maxHeartRateUsed": 186, "restingHeartRateUsed": 46, "lactateThresholdHeartRateUsed": 168},
            {"sport": "CYCLING", "trainingMethod": "LACTATE_THRESHOLD", "maxHeartRateUsed": 180, "restingHeartRateUsed": 46, "lactateThresholdHeartRateUsed": 160},
            {"sport": "WALKING", "trainingMethod": "HR_MAX", "maxHeartRateUsed": 186},
        ]

    def get_lactate_threshold(self, *, latest: bool = True) -> dict[str, Any]:
        return {"speed_and_heart_rate": {"heartRate": 169, "speed": 0.38, "calendarDate": "2026-11-03"}, "power": {}}

    workouts: dict[str, dict[str, Any]] = {}
    schedules: dict[str, str] = {}
    next_id = 0

    def upload_workout(self, workout_json: dict[str, Any]) -> dict[str, Any]:
        if not workout_json.get("workoutSegments"):
            raise ValueError("Invalid workout")
        FakeGarmin.next_id += 1
        wid = str(999 + FakeGarmin.next_id)
        FakeGarmin.workouts[wid] = workout_json
        return {"workoutId": int(wid), "workoutName": workout_json["workoutName"]}

    def schedule_workout(self, workout_id: int | str, date_str: str) -> dict[str, Any]:
        FakeGarmin.schedules[str(workout_id)] = date_str
        return {"workoutScheduleId": 7000 + int(workout_id), "calendarDate": date_str}

    def delete_workout(self, workout_id: int | str) -> Any:
        FakeGarmin.workouts.pop(str(workout_id), None)
        FakeGarmin.schedules.pop(str(workout_id), None)
        return None

    def download_activity(self, activity_id: str, dl_fmt: Any = None) -> bytes:
        assert dl_fmt == "original"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr(f"{activity_id}_ACTIVITY.fit", b"FITDATA")
        return buf.getvalue()


@pytest.fixture()
def api() -> TestClient:
    FakeGarmin.refresh = False
    FakeGarmin.rate_limited = False
    FakeGarmin.workouts = {}
    FakeGarmin.schedules = {}
    FakeGarmin.next_id = 0
    import garmin_bridge.app as mod

    mod.Garmin = FakeGarmin  # type: ignore[misc]  # para ActivityDownloadFormat
    return TestClient(create_app(FakeGarmin))


def test_login_directo(api: TestClient) -> None:
    r = api.post("/login", json={"email": "a@x.es", "password": "buena"})
    assert r.status_code == 200
    assert r.json() == {"status": "connected", "tokens": json.dumps({"email": "a@x.es", "gen": 0}), "displayName": "Atleta"}


def test_login_incorrecto(api: TestClient) -> None:
    r = api.post("/login", json={"email": "a@x.es", "password": "mala"})
    assert r.status_code == 401
    assert r.json()["code"] == "auth"


def test_login_con_mfa_sin_estado(api: TestClient) -> None:
    r = api.post("/login", json={"email": "mfa@x.es", "password": "buena"})
    assert r.json() == {"status": "mfa_required", "state": {"cookies": "x"}}
    bad = api.post("/login/mfa", json={"email": "mfa@x.es", "state": {"cookies": "x"}, "code": "000000"})
    assert bad.status_code == 401
    ok = api.post("/login/mfa", json={"email": "mfa@x.es", "state": {"cookies": "x"}, "code": " 123456 "})
    assert ok.json()["displayName"] == "Atleta MFA"


def test_actividades_y_renovacion_de_tokens(api: TestClient) -> None:
    tokens = json.dumps({"email": "a@x.es", "gen": 0})
    r = api.post("/activities", json={"tokens": tokens, "start": "2026-11-01", "end": "2026-12-01"})
    assert r.json()["activities"][0]["activityId"] == 42
    assert r.json()["tokens"] is None
    FakeGarmin.refresh = True
    r = api.post("/activities", json={"tokens": tokens, "start": "2026-11-01", "end": "2026-12-01"})
    assert json.loads(r.json()["tokens"])["gen"] == 1


def test_descarga_fit(api: TestClient) -> None:
    tokens = json.dumps({"email": "a@x.es", "gen": 0})
    r = api.post("/activities/42/fit", json={"tokens": tokens})
    assert base64.b64decode(r.json()["fit"]) == b"FITDATA"


def test_errores(api: TestClient) -> None:
    caducada = json.dumps({"email": "caducada@x.es", "gen": 0})
    assert api.post("/activities", json={"tokens": caducada, "start": "2026-11-01", "end": "2026-12-01"}).status_code == 401
    FakeGarmin.rate_limited = True
    ok = json.dumps({"email": "a@x.es", "gen": 0})
    r = api.post("/activities", json={"tokens": ok, "start": "2026-11-01", "end": "2026-12-01"})
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


def test_extract_fit_sin_zip() -> None:
    assert extract_fit(b".FITxx") == b".FITxx"


def test_metricas_diarias(api: TestClient) -> None:
    tokens = json.dumps({"email": "a@x.es", "gen": 0})
    r = api.post("/wellness", json={"tokens": tokens, "dates": ["2026-12-01", "2026-12-02"]})
    assert r.status_code == 200
    d1, d2 = r.json()["days"]
    details, series = d1.pop("details"), d1.pop("series")
    assert d1 == {
        "date": "2026-12-01",
        "sleepSeconds": 25200.0,
        "deepSleepSeconds": 5400.0,
        "lightSleepSeconds": 14400.0,
        "remSleepSeconds": 5400.0,
        "awakeSleepSeconds": 600.0,
        "sleepScore": 82.0,
        "sleepStartLocal": 1796515200000.0,
        "sleepEndLocal": 1796541000000.0,
        "bodyBatteryHigh": 78.0,
        "bodyBatteryLow": 21.0,
        "restingHr": 48.0,
        "hrvLastNight": 54.0,
        "hrvWeeklyAvg": 51.0,
        "hrvStatus": "BALANCED",
    }
    # El resto de lo que da Garmin (lo que falta o viene a -1 no aparece).
    assert details["day"] == {"steps": 8421, "stepGoal": 10000, "stressAvg": 27}
    assert details["sleep"] == {
        "awakeCount": 2,
        "restlessMoments": 31,
        "avgHr": 50.0,
        "avgStress": 18.0,
        "spo2Avg": 96.0,
        "spo2Low": 88.0,
        "bodyBatteryChange": 52,
    }
    assert details["readiness"] == {"score": 63, "level": "MODERATE", "feedback": "WELL_RECOVERED", "recoveryTimeMin": 600}
    night = series["night"]
    assert night["stepMin"] == 5
    assert night["levels"] == [[0, 40, 1], [40, 90, 0], [90, 100, 3]]
    # Tramos de 5 min: el primero es la media de 50 y 54; el segundo, 46.
    assert night["hr"][:3] == [52.0, 46.0, None]
    assert night["hrv"][0] == 60.0
    assert "stress" not in night and "resp" not in night
    day = series["day"]
    assert day["stepMin"] == 15 and len(day["stress"]) == 96
    assert day["stress"][:2] == [20.0, None] and day["bodyBattery"][:2] == [30.0, 34.0]
    # Si falta un dato (VFC), el resto del día se devuelve igual.
    assert d2["hrvLastNight"] is None and d2["sleepSeconds"] == 25200.0
    assert api.post("/wellness", json={"tokens": tokens, "dates": []}).status_code == 422


def test_condicion(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    body = {"tokens": json.dumps({"email": "a@x.es", "gen": 0}), "date": "2026-12-27"}
    r = api.post("/fitness", json=body)
    assert r.status_code == 200
    assert r.json()["fitness"] == {
        "vo2max": {"run": 54.3, "bike": 58.0, "runPrev": 53.8, "bikePrev": 57.7},
        "vo2History": [
            {"date": "2026-11-09", "run": 53.1, "bike": 57.7},
            {"date": "2026-11-23", "run": 53.8},
            {"date": "2026-12-21", "run": 54.3},
        ],
        "status": "MAINTAINING",
        "load": {"acute": 862, "chronic": 713, "ratio": 1.2, "status": "OPTIMAL"},
        "balance": {"aerobicLow": 1113, "aerobicHigh": 1272, "anaerobic": 322, "feedback": "BALANCED"},
    }
    # Recién pasada la medianoche el día viene vacío: se da el estado de ayer.
    monkeypatch.setattr(FakeGarmin, "empty_status_on", body["date"])
    assert api.post("/fitness", json=body).json()["fitness"] == r.json()["fitness"]
    # Si falla una parte, llega el resto.
    monkeypatch.setattr(FakeGarmin, "no_status", True)
    monkeypatch.setattr(FakeGarmin, "no_year", True)
    assert api.post("/fitness", json=body).json()["fitness"] == {"vo2max": {"run": 54.3, "bike": 58.0, "runPrev": 53.8, "bikePrev": 57.7}}


def test_umbrales_de_fc(api: TestClient) -> None:
    tokens = json.dumps({"email": "a@x.es", "gen": 0})
    r = api.post("/hr-thresholds", json={"tokens": tokens})
    assert r.status_code == 200
    body = r.json()
    assert body["sports"] == [
        {"sport": "default", "method": "LACTATE_THRESHOLD", "maxHr": 186.0, "restHr": 46.0, "lthr": 168.0},
        {"sport": "bike", "method": "LACTATE_THRESHOLD", "maxHr": 180.0, "restHr": 46.0, "lthr": 160.0},
    ]
    assert body["lactateThreshold"] == {"heartRate": 169.0, "heartRateCycling": None, "date": "2026-11-03"}


def test_entrenos_al_calendario(api: TestClient) -> None:
    tokens = json.dumps({"email": "a@x.es", "gen": 0})
    w = {"workoutName": "Calidad", "workoutSegments": [{"segmentOrder": 1, "workoutSteps": []}]}
    r = api.post(
        "/workouts",
        json={"tokens": tokens, "upsert": [{"key": "a", "date": "2026-12-08", "workout": w}, {"key": "b", "date": "2026-12-09", "workout": {"workoutName": "Mal"}}]},
    )
    assert r.status_code == 200
    res = {x["key"]: x for x in r.json()["results"]}
    assert res["a"] == {"key": "a", "workoutId": "1000", "scheduleId": "8000", "error": None}
    assert "Invalid workout" in res["b"]["error"]
    assert FakeGarmin.schedules == {"1000": "2026-12-08"}

    # Cambiar: se borra el anterior y se crea otro; borrar: desaparece.
    r = api.post("/workouts", json={"tokens": tokens, "upsert": [{"key": "a", "date": "2026-12-10", "workout": w, "garminWorkoutId": "1000"}]})
    new = r.json()["results"][0]["workoutId"]
    assert new != "1000" and FakeGarmin.schedules == {new: "2026-12-10"}
    r = api.post("/workouts", json={"tokens": tokens, "delete": [new]})
    assert r.json()["deleted"] == [new]
    assert FakeGarmin.workouts == {} and FakeGarmin.schedules == {}


FIT = b"\x0e\x10\x00\x00\x00\x00\x00\x00.FIT\x00\x00\x00\x00"


def test_subir_actividad(monkeypatch: pytest.MonkeyPatch) -> None:
    c = TestClient(create_app(FakeGarmin))
    monkeypatch.setattr(FakeGarmin, "uploaded", [])
    monkeypatch.setattr(FakeGarmin, "names", {})
    body = {"tokens": json.dumps({"email": "a@x.es", "gen": 0}), "fit": base64.b64encode(FIT).decode(), "name": "Gym A"}
    r = c.post("/activities/upload", json=body)
    assert r.status_code == 200
    assert r.json()["activityId"] == 77
    assert FakeGarmin.uploaded == [FIT]
    assert FakeGarmin.names == {"77": "Gym A"}

    # Garmin la procesa después: subida, sin id todavía.
    monkeypatch.setattr(FakeGarmin, "upload_result", {"detailedImportResult": {"successes": []}})
    assert c.post("/activities/upload", json=body).json()["activityId"] is None
    # Ya la tenía: también vale.
    monkeypatch.setattr(FakeGarmin, "upload_error", GarminConnectConnectionError("Upload error: 409 Conflict"))
    assert c.post("/activities/upload", json=body).json()["activityId"] is None
    monkeypatch.setattr(FakeGarmin, "upload_error", GarminConnectConnectionError("Upload error: 500"))
    assert c.post("/activities/upload", json=body).status_code == 502
    monkeypatch.setattr(FakeGarmin, "upload_error", GarminConnectAuthenticationError("caducada"))
    assert c.post("/activities/upload", json=body).status_code == 401
    assert c.post("/activities/upload", json={**body, "fit": base64.b64encode(b"x" * 20).decode()}).status_code == 422


def test_nombrar_actividad(monkeypatch: pytest.MonkeyPatch) -> None:
    c = TestClient(create_app(FakeGarmin))
    monkeypatch.setattr(FakeGarmin, "names", {})
    r = c.post("/activities/78/name", json={"tokens": json.dumps({"email": "a@x.es", "gen": 0}), "name": "Movilidad"})
    assert r.status_code == 200
    assert FakeGarmin.names == {"78": "Movilidad"}


def test_borrar_actividad(monkeypatch: pytest.MonkeyPatch) -> None:
    c = TestClient(create_app(FakeGarmin))
    monkeypatch.setattr(FakeGarmin, "removed", [])
    body = {"tokens": json.dumps({"email": "a@x.es", "gen": 0})}
    assert c.post("/activities/77/delete", json=body).status_code == 200
    assert FakeGarmin.removed == ["77"]
    # Si ya no está en Garmin, cuenta como borrada; otro error, no.
    assert c.post("/activities/404/delete", json=body).status_code == 200
    assert c.post("/activities/500/delete", json=body).status_code == 502
