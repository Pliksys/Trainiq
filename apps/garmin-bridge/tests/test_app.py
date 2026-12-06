from __future__ import annotations

import base64
import io
import json
import zipfile
from typing import Any

import pytest
from fastapi.testclient import TestClient
from garminconnect import GarminConnectAuthenticationError, GarminConnectTooManyRequestsError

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

    def get_stats(self, cdate: str) -> dict[str, Any]:
        return {"restingHeartRate": 48, "bodyBatteryHighestValue": 78, "bodyBatteryLowestValue": 21}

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
            }
        }

    def get_hrv_data(self, cdate: str) -> dict[str, Any] | None:
        if cdate == "2026-12-02":
            raise RuntimeError("sin VFC esa noche")
        return {"hrvSummary": {"lastNightAvg": 54, "weeklyAvg": 51, "status": "BALANCED"}}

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
    # Si falta un dato (VFC), el resto del día se devuelve igual.
    assert d2["hrvLastNight"] is None and d2["sleepSeconds"] == 25200.0
    assert api.post("/wellness", json={"tokens": tokens, "dates": []}).status_code == 422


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
