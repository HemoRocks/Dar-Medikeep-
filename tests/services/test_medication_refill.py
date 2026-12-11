"""Refill / low-stock reminders: supply estimate, template and daily scheduler check."""

from datetime import date, datetime
from unittest.mock import AsyncMock, patch

import pytest
from pydantic import ValidationError

from app.crud.patient import patient as patient_crud
from app.models.clinical import Medication
from app.models.notifications import NotificationHistory
from app.schemas.medication import MedicationUpdate
from app.schemas.patient import PatientCreate
from app.services.medication_reminder_scheduler import (
    MedicationReminderSchedulerService,
)
from app.services.medication_supply import daily_use, estimate_supply
from app.services.notification_templates import medication_refill_due_template

TODAY = date(2026, 12, 11)


class TestSupplyEstimate:
    def test_explicit_doses_per_day_wins(self):
        assert daily_use(3, ["08:00"], None) == 3

    def test_falls_back_to_reminder_schedule(self):
        assert daily_use(None, ["08:00", "20:00"], None) == 2
        assert daily_use(None, ["08:00"], [0, 2, 4]) == pytest.approx(3 / 7)

    def test_unknown_use_gives_no_estimate(self):
        assert daily_use(None, [], None) is None
        assert estimate_supply(30, TODAY, None, TODAY) is None
        assert estimate_supply(None, TODAY, 1, TODAY) is None

    def test_counts_down_from_count_date(self):
        est = estimate_supply(30, date(2026, 12, 1), 2, TODAY)
        assert est.remaining == 10
        assert est.days_left == 5
        assert est.runs_out_on == date(2026, 12, 16)

    def test_never_negative(self):
        est = estimate_supply(5, date(2026, 11, 1), 1, TODAY)
        assert est.remaining == 0 and est.days_left == 0

    def test_future_count_date_is_treated_as_today(self):
        assert estimate_supply(10, date(2026, 12, 20), 1, TODAY).days_left == 10


class TestTemplate:
    def test_low_supply_message(self):
        title, body = medication_refill_due_template(
            {"medication_name": "Metformin", "days_left": 5, "remaining": 10, "runs_out_on": "2026-12-16"}
        )
        assert title == "Refill soon: Metformin"
        assert "Only 5 days of Metformin left" in body

    def test_run_out_message(self):
        title, _ = medication_refill_due_template({"medication_name": "Metformin", "days_left": 0})
        assert title == "Out of Metformin"


class TestSchemaValidation:
    def test_rejects_bad_values(self):
        with pytest.raises(ValidationError):
            MedicationUpdate(doses_per_day=0)
        with pytest.raises(ValidationError):
            MedicationUpdate(supply_on_hand=-1)
        with pytest.raises(ValidationError):
            MedicationUpdate(refill_alert_days=0)

    def test_empty_strings_become_none(self):
        m = MedicationUpdate(supply_on_hand="", doses_per_day="", refill_alert_days="")
        assert m.supply_on_hand is None and m.doses_per_day is None


@pytest.fixture(autouse=True)
def reset_scheduler():
    MedicationReminderSchedulerService.reset_instance()
    yield
    MedicationReminderSchedulerService.reset_instance()


@pytest.fixture
def mock_bus():
    with patch("app.services.medication_reminder_scheduler.get_event_bus") as factory:
        factory.return_value.publish = AsyncMock()
        yield factory.return_value


@pytest.fixture
def patient(db_session, test_user):
    return patient_crud.create_for_user(
        db_session,
        user_id=test_user.id,
        patient_data=PatientCreate(
            first_name="Refill", last_name="Test", birth_date=date(1990, 1, 1),
            gender="F", address="1 Test Way",
        ),
    )


def _med(db, patient_id, **overrides):
    values = dict(
        medication_name="Metformin", status="active", patient_id=patient_id,
        refill_reminder_enabled=True, refill_alert_days=7,
        supply_on_hand=30, supply_counted_on=date(2026, 12, 1), doses_per_day=2,
    )
    values.update(overrides)
    med = Medication(**values)
    db.add(med)
    db.commit()
    db.refresh(med)
    return med


async def _check(db):
    return await MedicationReminderSchedulerService.get_instance()._process_refill_check(db, TODAY)


@pytest.mark.asyncio
class TestRefillScheduler:
    async def test_publishes_when_low(self, db_session, patient, mock_bus):
        med = _med(db_session, patient.id)
        assert await _check(db_session) == (1, 1)
        event = mock_bus.publish.call_args.args[0]
        assert event.medication_id == med.id
        assert event.days_left == 5
        assert event.scheduled_local_date == "2026-12-11"

    async def test_skips_when_plenty_left(self, db_session, patient, mock_bus):
        _med(db_session, patient.id, supply_on_hand=100)
        assert await _check(db_session) == (0, 0)
        mock_bus.publish.assert_not_called()

    async def test_skips_when_disabled_or_inactive(self, db_session, patient, mock_bus):
        _med(db_session, patient.id, refill_reminder_enabled=False)
        _med(db_session, patient.id, status="completed")
        _med(db_session, patient.id, supply_on_hand=None)
        assert await _check(db_session) == (0, 0)

    async def test_dedups_same_day(self, db_session, patient, mock_bus):
        med = _med(db_session, patient.id)
        db_session.add(
            NotificationHistory(
                user_id=patient.owner_user_id, event_type="medication_refill_due",
                event_data={"medication_id": med.id, "scheduled_local_date": "2026-12-11"},
                title="t", message_preview="m",
                status="sent",
            )
        )
        db_session.commit()
        assert await _check(db_session) == (1, 0)

    async def test_tick_runs_check_once_per_day(self, db_session, patient, mock_bus):
        _med(db_session, patient.id)
        service = MedicationReminderSchedulerService.get_instance()
        early = await service._run_tick(db_session, datetime(2026, 12, 11, 8, 59))
        assert "refill_due" not in early
        first = await service._run_tick(db_session, datetime(2026, 12, 11, 9, 0))
        second = await service._run_tick(db_session, datetime(2026, 12, 11, 9, 1))
        assert first["refill_published"] == 1
        assert "refill_due" not in second
