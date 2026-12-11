"""FAMILY: today's doses, dose log and missed-dose caregiver alerts."""

from datetime import date, datetime

import pytest

from app.core.events import register_all_events
from app.core.events.registry import get_event_registry
from app.family import doses, missed_doses
from app.family.dose_models import FamilyCaregiverAlert, FamilyDoseLog
from app.models.clinical import Medication
from app.models.notifications import NotificationHistory
from app.models.sharing import PatientShare

DAY = date(2026, 12, 10)  # a Thursday (weekday 3)
BASE = "/api/v1/family/doses"


@pytest.fixture
def med(db_session, test_patient):
    m = Medication(
        patient_id=test_patient.id,
        medication_name="Metformin",
        dosage="500 mg",
        status="active",
        reminder_enabled=True,
        reminder_times=["08:00", "20:00"],
    )
    db_session.add(m)
    db_session.commit()
    return m


@pytest.fixture
def at(monkeypatch):
    def set_now(hhmm, day=DAY):
        now = datetime.combine(day, datetime.strptime(hhmm, "%H:%M").time())
        monkeypatch.setattr(doses, "_now_local", lambda: now)
        return now

    return set_now


def test_slots_respect_days_period_and_status(med):
    assert missed_doses.slots_for_day(med, DAY) == ["08:00", "20:00"]
    med.reminder_days = [0, 1]  # Mon, Tue only
    assert missed_doses.slots_for_day(med, DAY) == []
    med.reminder_days = None
    med.effective_period_end = date(2026, 12, 9)
    assert missed_doses.slots_for_day(med, DAY) == []
    med.effective_period_end = None
    med.status = "stopped"
    assert missed_doses.slots_for_day(med, DAY) == []


def test_status_moves_from_later_to_due_to_missed():
    slot = datetime(2026, 12, 10, 8, 0)
    assert doses.dose_status(None, slot, datetime(2026, 12, 10, 7, 59), 60) == "later"
    assert doses.dose_status(None, slot, datetime(2026, 12, 10, 8, 30), 60) == "due"
    assert doses.dose_status(None, slot, datetime(2026, 12, 10, 9, 0), 60) == "missed"
    assert doses.dose_status("taken", slot, datetime(2026, 12, 10, 9, 0), 60) == "taken"


def test_today_mark_and_undo(client, user_token_headers, test_patient, med, at):
    at("08:30")
    url = f"{BASE}/{test_patient.id}"
    got = client.get(f"{url}/today", headers=user_token_headers).json()
    assert [(d["time"], d["status"]) for d in got["doses"]] == [("08:00", "due"), ("20:00", "later")]

    body = {"medication_id": med.id, "date": DAY.isoformat(), "time": "08:00", "status": "taken"}
    r = client.post(f"{url}/log", headers=user_token_headers, json=body)
    assert r.status_code == 201, r.text
    # marking twice keeps one row
    client.post(f"{url}/log", headers=user_token_headers, json={**body, "status": "skipped"})
    got = client.get(f"{url}/today", headers=user_token_headers).json()
    assert got["doses"][0]["status"] == "skipped"

    r = client.delete(
        f"{url}/log",
        headers=user_token_headers,
        params={"medication_id": med.id, "date": DAY.isoformat(), "time": "08:00"},
    )
    assert r.status_code == 204
    got = client.get(f"{url}/today", headers=user_token_headers).json()
    assert got["doses"][0]["status"] == "due"


def test_mark_rejects_times_without_a_dose_and_future_days(client, user_token_headers, test_patient, med, at):
    at("08:30")
    url = f"{BASE}/{test_patient.id}/log"
    bad_time = {"medication_id": med.id, "date": DAY.isoformat(), "time": "09:00"}
    assert client.post(url, headers=user_token_headers, json=bad_time).status_code == 422
    tomorrow = {"medication_id": med.id, "date": "2026-12-11", "time": "08:00"}
    assert client.post(url, headers=user_token_headers, json=tomorrow).status_code == 422


def test_alert_settings_only_for_people_who_can_see(
    client, user_token_headers, test_patient, test_user, test_admin_user, db_session
):
    url = f"{BASE}/{test_patient.id}/alerts"
    got = client.get(url, headers=user_token_headers).json()
    assert [p["user_id"] for p in got["people"]] == [test_user.id]
    assert got["people"][0]["is_me"] and not got["people"][0]["enabled"]

    # the admin can't see this person yet
    r = client.put(url, headers=user_token_headers, json={"user_ids": [test_admin_user.id]})
    assert r.status_code == 422

    db_session.add(
        PatientShare(
            patient_id=test_patient.id,
            shared_by_user_id=test_user.id,
            shared_with_user_id=test_admin_user.id,
            permission_level="view",
        )
    )
    db_session.commit()
    r = client.put(
        url,
        headers=user_token_headers,
        json={"user_ids": [test_admin_user.id], "grace_minutes": 30},
    )
    assert r.status_code == 200, r.text
    on = {p["user_id"]: p["enabled"] for p in r.json()["people"]}
    assert on == {test_user.id: False, test_admin_user.id: True}
    assert r.json()["grace_minutes"] == 30

    assert client.put(url, headers=user_token_headers, json={"grace_minutes": 7}).status_code == 422


def test_other_person_cannot_read(client, admin_token_headers, test_patient):
    r = client.get(f"{BASE}/{test_patient.id}/today", headers=admin_token_headers)
    assert r.status_code in (403, 404)


def test_checker_finds_unmarked_doses_once(db_session, test_patient, test_user, med):
    db_session.add(FamilyCaregiverAlert(patient_id=test_patient.id, user_id=test_user.id, grace_minutes=60))
    db_session.commit()

    # 08:00 dose, 60 minute wait: checked at 09:00
    assert missed_doses.find_missed(db_session, datetime(2026, 12, 10, 8, 59)) == []
    events = missed_doses.find_missed(db_session, datetime(2026, 12, 10, 9, 0))
    assert len(events) == 1
    e = events[0]
    assert (e.user_id, e.medication_id, e.scheduled_time_local) == (test_user.id, med.id, "08:00")
    assert e.patient_name == test_patient.first_name
    assert e.event_type() == "medication_dose_missed"

    # once sent, not again
    db_session.add(
        NotificationHistory(
            user_id=test_user.id,
            event_type="medication_dose_missed",
            event_data=e.to_notification_data(),
            title="t",
            status="sent",
        )
    )
    db_session.commit()
    assert missed_doses.find_missed(db_session, datetime(2026, 12, 10, 9, 0)) == []


def test_checker_skips_marked_doses_and_disabled_alerts(db_session, test_patient, test_user, med):
    alert = FamilyCaregiverAlert(patient_id=test_patient.id, user_id=test_user.id, grace_minutes=60)
    db_session.add(alert)
    db_session.add(
        FamilyDoseLog(
            medication_id=med.id,
            patient_id=test_patient.id,
            scheduled_date=DAY,
            scheduled_time="08:00",
            status="taken",
        )
    )
    db_session.commit()
    assert missed_doses.find_missed(db_session, datetime(2026, 12, 10, 9, 0)) == []

    # 20:00 dose missed, but alerts turned off
    alert.enabled = False
    db_session.commit()
    assert missed_doses.find_missed(db_session, datetime(2026, 12, 10, 21, 0)) == []


def test_dose_crossing_midnight(db_session, test_patient, test_user, med):
    med.reminder_times = ["23:30"]
    db_session.add(FamilyCaregiverAlert(patient_id=test_patient.id, user_id=test_user.id, grace_minutes=60))
    db_session.commit()
    events = missed_doses.find_missed(db_session, datetime(2026, 12, 11, 0, 30))
    assert [(e.scheduled_local_date, e.scheduled_time_local) for e in events] == [("2026-12-10", "23:30")]


def test_event_is_registered_with_a_template():
    register_all_events()
    title, body = get_event_registry().get_template(
        "medication_dose_missed",
        {"patient_name": "Mona", "medication_name": "Metformin", "dosage": "500 mg", "scheduled_time_local": "08:00"},
    )
    assert title == "Mona may have missed Metformin"
    assert "08:00" in body and "500 mg" in body
