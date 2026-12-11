"""FAMILY: tell caregivers when a dose goes unmarked (Medisafe-style "Medfriend").

Every minute, for each enabled FamilyCaregiverAlert, look at the reminder
slot that was due ``grace_minutes`` ago. If that medication has no
FamilyDoseLog row (taken or skipped) for the slot, publish
MedicationDoseMissedEvent to the caregiver. The caregiver gets it on their
own notification channels once they turn on "Missed dose" in
Settings > Notifications, the same way upstream reminders work.

Like upstream's reminder scheduler this matches the exact minute, and
NotificationHistory is the idempotency key (medication, date, time,
recipient), so restarts and overlapping instances don't send twice. PHI
stays out of logs.
"""

import asyncio
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Dict, Iterable, List, Optional, Set, Tuple

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.events.base import DomainEvent
from app.core.events.bus import get_event_bus
from app.core.logging.config import get_logger
from app.core.logging.constants import LogFields
from app.family.dose_models import FamilyCaregiverAlert, FamilyDoseLog
from app.models.clinical import Medication
from app.models.notifications import NotificationHistory
from app.models.patient import Patient
from app.services.reminder_scheduler_base import (
    MinuteReminderScheduler,
    facility_day_start_utc,
)

logger = get_logger(__name__, "app")

EVENT_TYPE = "medication_dose_missed"


@dataclass(frozen=True)
class MedicationDoseMissedEvent(DomainEvent):
    """``user_id`` is the caregiver being told, not the patient's owner."""

    patient_id: int = 0
    patient_name: str = ""
    medication_id: int = 0
    medication_name: str = ""
    dosage: Optional[str] = None
    scheduled_time_local: str = ""
    scheduled_local_date: str = ""
    grace_minutes: int = 0
    is_test: bool = False


def dose_missed_template(data: Dict) -> Tuple[str, str]:
    who = data.get("patient_name") or "Someone"
    name = data.get("medication_name") or "a medicine"
    dosage = data.get("dosage")
    at = data.get("scheduled_time_local") or ""
    dosage_part = f" ({dosage})" if dosage else ""
    if data.get("is_test"):
        return (
            "Test: missed dose alert",
            "This is a test. If you got it, missed-dose alerts will reach you here.",
        )
    return (
        f"{who} may have missed {name}",
        f"The {at} dose of {name}{dosage_part} for {who} is not marked as "
        "taken or skipped yet. Check in with them, or mark it in Dar.",
    )


def register_events(registry) -> None:
    registry.register(
        event_type=EVENT_TYPE,
        label="Missed Dose",
        description=(
            "When a family member you look after has not marked a medicine "
            "as taken or skipped"
        ),
        category="medical",
        template_fn=dose_missed_template,
        is_implemented=True,
    )


# ---------------------------------------------------------------------------
# schedule helpers, shared with the API
# ---------------------------------------------------------------------------


def slots_for_day(med, day: date) -> List[str]:
    """Reminder times ("HH:MM") a medication has on ``day``; [] if none."""
    if not getattr(med, "reminder_enabled", False) or med.status != "active":
        return []
    start = getattr(med, "effective_period_start", None)
    end = getattr(med, "effective_period_end", None)
    if start and start > day:
        return []
    if end and end < day:
        return []
    days = med.reminder_days
    if days and day.weekday() not in days:
        return []
    times = med.reminder_times if isinstance(med.reminder_times, list) else []
    return sorted({t for t in times if isinstance(t, str) and len(t) == 5})


def logged_slots(
    db: Session, medication_ids: Iterable[int], day: date
) -> Dict[Tuple[int, str], FamilyDoseLog]:
    ids = list(medication_ids)
    if not ids:
        return {}
    rows = (
        db.query(FamilyDoseLog)
        .filter(FamilyDoseLog.medication_id.in_(ids))
        .filter(FamilyDoseLog.scheduled_date == day)
        .all()
    )
    return {(r.medication_id, r.scheduled_time): r for r in rows}


# ---------------------------------------------------------------------------
# scheduler
# ---------------------------------------------------------------------------


class MissedDoseSchedulerService(MinuteReminderScheduler):
    JOB_ID = "family_missed_dose_tick"
    JOB_NAME = "Missed Dose Tick"
    LABEL = "Missed dose"
    EVENT_PREFIX = "family_missed_dose"
    TICK_COMPLETE_EVENT = "family_missed_dose_tick_complete"

    async def _run_tick(self, db: Session, now_local: datetime) -> Dict[str, int]:
        events = await asyncio.to_thread(find_missed, db, now_local)
        for event in events:
            await get_event_bus().publish(event)
            logger.info(
                "Missed dose alert published",
                extra={
                    LogFields.CATEGORY: "app",
                    LogFields.EVENT: "family_missed_dose_published",
                    "medication_id": event.medication_id,
                    LogFields.PATIENT_ID: event.patient_id,
                    LogFields.USER_ID: event.user_id,
                    "scheduled_time_local": event.scheduled_time_local,
                },
            )
        return {"due": len(events)}


def find_missed(db: Session, now_local: datetime) -> List[MedicationDoseMissedEvent]:
    """The alerts to send this minute (already-sent ones left out)."""
    alerts = (
        db.query(FamilyCaregiverAlert)
        .filter(FamilyCaregiverAlert.enabled.is_(True))
        .all()
    )
    if not alerts:
        return []

    # (patient_id, grace) -> recipients
    groups: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    for a in alerts:
        groups[(a.patient_id, int(a.grace_minutes or 60))].append(a.user_id)

    out: List[MedicationDoseMissedEvent] = []
    for (patient_id, grace), users in groups.items():
        slot = now_local - timedelta(minutes=grace)
        day, hhmm = slot.date(), slot.strftime("%H:%M")
        meds = (
            db.query(Medication)
            .filter(Medication.patient_id == patient_id)
            .filter(Medication.reminder_enabled.is_(True))
            .filter(Medication.status == "active")
            .filter(
                or_(
                    Medication.effective_period_start.is_(None),
                    Medication.effective_period_start <= day,
                )
            )
            .all()
        )
        due = [m for m in meds if hhmm in slots_for_day(m, day)]
        if not due:
            continue
        logged = logged_slots(db, [m.id for m in due], day)
        missed = [m for m in due if (m.id, hhmm) not in logged]
        if not missed:
            continue
        sent = _already_sent(db, day, hhmm)
        patient = db.query(Patient).filter(Patient.id == patient_id).first()
        name = (patient.first_name if patient else "") or ""
        for med in missed:
            for user_id in users:
                if (med.id, user_id) in sent:
                    continue
                out.append(
                    MedicationDoseMissedEvent(
                        user_id=user_id,
                        patient_id=patient_id,
                        patient_name=name,
                        medication_id=med.id,
                        medication_name=med.medication_name,
                        dosage=med.dosage,
                        scheduled_time_local=hhmm,
                        scheduled_local_date=day.isoformat(),
                        grace_minutes=grace,
                    )
                )
    return out


def _already_sent(db: Session, day: date, hhmm: str) -> Set[Tuple[int, int]]:
    rows = (
        db.query(NotificationHistory.user_id, NotificationHistory.event_data)
        .filter(NotificationHistory.event_type == EVENT_TYPE)
        .filter(NotificationHistory.created_at >= facility_day_start_utc(day))
        .all()
    )
    sent = set()
    for user_id, data in rows:
        data = data or {}
        if (
            not data.get("is_test")
            and data.get("scheduled_local_date") == day.isoformat()
            and data.get("scheduled_time_local") == hhmm
        ):
            sent.add((data.get("medication_id"), user_id))
    return sent
