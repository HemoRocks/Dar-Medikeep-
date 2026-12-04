"""FAMILY: sleep, steps, exercise and more from Health Connect.

All readings here are made up.
"""

from datetime import date, timedelta

from app.family import health_metrics
from app.family.metric_models import FamilyHealthMetric

TODAY = date.today()
T = TODAY.isoformat()
Y = (TODAY - timedelta(days=1)).isoformat()

RECORDS = [
    {"type": "steps", "time": f"{Y}T00:00:00", "value": 9100},
    {"type": "steps", "time": f"{T}T00:00:00", "value": 4000},
    {"type": "distance", "time": f"{T}T00:00:00", "value": 3100.5},
    {"type": "active_calories", "time": f"{T}T00:00:00", "value": 310},
    {"type": "hydration", "time": f"{T}T00:00:00", "value": 1.5},
    {"type": "nutrition", "time": f"{T}T00:00:00", "value": 1900, "protein": 90, "carbs": 200, "fat": 70},
    {"type": "hrv", "time": f"{T}T00:00:00", "value": 41.7},
    {"type": "body_fat", "time": f"{T}T07:00:00", "value": 21.4},
    {"type": "vo2_max", "time": f"{T}T07:00:00", "value": 41},
    {
        "type": "sleep",
        "time": f"{Y}T23:40:00",
        "end": f"{T}T06:55:00",
        "value": 415,
        "stages": {"deep": 80, "light": 230, "rem": 85, "awake": 20},
    },
    {
        "type": "exercise",
        "time": f"{T}T07:10:00",
        "end": f"{T}T07:52:00",
        "value": 42,
        "activity": "walking",
        "title": "Morning walk",
    },
    {"type": "heart_rate", "time": f"{T}T12:00:00", "value": 60, "resting": True},
]

URL = "/api/v1/family/health-import/connect"


def test_split_sends_resting_heart_rate_to_both():
    vitals, metrics = health_metrics.split_metrics(RECORDS)
    assert [r["type"] for r in vitals] == ["heart_rate"]
    assert "resting_heart_rate" in {r["type"] for r in metrics}
    assert "sleep" in {r["type"] for r in metrics}


def test_sleep_counts_for_the_morning_it_ends():
    row = health_metrics._row(RECORDS[9])
    assert row["day"] == TODAY
    assert row["details"] == {"deep": 80, "light": 230, "rem": 85, "awake": 20}


def test_glitches_are_dropped():
    assert health_metrics._row({"type": "steps", "time": f"{T}T00:00:00", "value": -5}) is None
    assert health_metrics._row({"type": "hrv", "time": "nonsense", "value": 40}) is None
    assert health_metrics._row({"type": "unknown", "time": f"{T}T00:00:00", "value": 1}) is None


def test_import_then_read(client, user_token_headers, test_patient, db_session):
    body = {"patient_id": test_patient.id, "records": RECORDS}
    first = client.post(URL, headers=user_token_headers, json=body)
    assert first.status_code == 201, first.text
    out = first.json()
    assert out["metrics"]["saved"] == 12  # 11 + resting heart rate
    assert out["counts"]["sleep"] == 1

    # the same again saves nothing
    again = client.post(URL, headers=user_token_headers, json=body).json()
    assert again["metrics"]["saved"] == 0
    assert again["metrics"]["updated"] == 0

    # later the same day: today's steps grew, so the day's row changes
    later = client.post(
        URL,
        headers=user_token_headers,
        json={"patient_id": test_patient.id, "records": [
            {"type": "steps", "time": f"{T}T00:00:00", "value": 8412},
        ]},
    ).json()
    assert later["metrics"]["updated"] == 1
    steps = (
        db_session.query(FamilyHealthMetric)
        .filter_by(patient_id=test_patient.id, kind="steps")
        .order_by(FamilyHealthMetric.day)
        .all()
    )
    assert [s.value for s in steps] == [9100, 8412]

    got = client.get(
        f"/api/v1/family/health-metrics/{test_patient.id}?days=7", headers=user_token_headers
    )
    assert got.status_code == 200, got.text
    kinds = got.json()["kinds"]
    assert kinds["sleep"][0]["details"]["deep"] == 80
    assert kinds["exercise"][0]["details"]["activity"] == "walking"
    assert kinds["nutrition"][0]["details"]["protein"] == 90
    assert kinds["resting_heart_rate"][0]["value"] == 60
    assert got.json()["last_import"]


def test_other_person_cannot_read(client, admin_token_headers, test_patient):
    r = client.get(f"/api/v1/family/health-metrics/{test_patient.id}", headers=admin_token_headers)
    assert r.status_code in (403, 404)
