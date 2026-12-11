"""FAMILY: today's doses, marking them taken/skipped, and missed-dose alerts.

GET    /family/doses/{patient_id}/today     today's scheduled doses with status
POST   /family/doses/{patient_id}/log       mark a dose taken or skipped
DELETE /family/doses/{patient_id}/log       undo that
GET    /family/doses/{patient_id}/alerts    who may be told, and who is
PUT    /family/doses/{patient_id}/alerts    choose who is told, and after how long

A dose is "due" from its time until grace_minutes later, then "missed".
Statuses: taken, skipped, missed, due, later. The checker that sends the
alerts is app/family/missed_doses.py.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api import deps
from app.core.utils.datetime_utils import get_facility_timezone
from app.family.dose_models import FamilyCaregiverAlert, FamilyDoseLog
from app.family.missed_doses import logged_slots, slots_for_day
from app.models.base import get_utc_now
from app.models.clinical import Medication
from app.models.patient import Patient
from app.models.sharing import PatientShare
from app.models.user import User

router = APIRouter()

DEFAULT_GRACE = 60
GRACE_CHOICES = (30, 60, 120, 240)


def _now_local() -> datetime:
    return datetime.now(get_facility_timezone()).replace(tzinfo=None)


def _grace(db: Session, patient_id: int) -> int:
    rows = (
        db.query(FamilyCaregiverAlert.grace_minutes)
        .filter(FamilyCaregiverAlert.patient_id == patient_id)
        .filter(FamilyCaregiverAlert.enabled.is_(True))
        .all()
    )
    return min((r[0] for r in rows), default=DEFAULT_GRACE)


def dose_status(logged: Optional[str], slot: datetime, now: datetime, grace: int) -> str:
    if logged:
        return logged
    if now < slot:
        return "later"
    if now < slot + timedelta(minutes=grace):
        return "due"
    return "missed"


@router.get("/{patient_id}/today")
def today(
    patient_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="view")
    now = _now_local()
    day = now.date()
    grace = _grace(db, patient_id)
    meds = (
        db.query(Medication)
        .filter(Medication.patient_id == patient_id)
        .filter(Medication.reminder_enabled.is_(True))
        .filter(Medication.status == "active")
        .all()
    )
    logs = logged_slots(db, [m.id for m in meds], day)
    doses = []
    for med in meds:
        for hhmm in slots_for_day(med, day):
            slot = datetime.combine(day, datetime.strptime(hhmm, "%H:%M").time())
            log = logs.get((med.id, hhmm))
            doses.append(
                {
                    "medication_id": med.id,
                    "medication_name": med.medication_name,
                    "dosage": med.dosage,
                    "time": hhmm,
                    "status": dose_status(log.status if log else None, slot, now, grace),
                    "recorded_at": log.recorded_at.isoformat() if log else None,
                }
            )
    doses.sort(key=lambda d: (d["time"], d["medication_name"] or ""))
    return {"date": day.isoformat(), "grace_minutes": grace, "doses": doses}


class DoseMark(BaseModel):
    medication_id: int
    date: date
    time: str = Field(pattern=r"^\d{2}:\d{2}$")
    status: Literal["taken", "skipped"] = "taken"


def _check_slot(db: Session, patient_id: int, medication_id: int, day: date, hhmm: str):
    med = (
        db.query(Medication)
        .filter(Medication.id == medication_id, Medication.patient_id == patient_id)
        .first()
    )
    if not med:
        raise HTTPException(status_code=404, detail="Medication not found")
    today_local = _now_local().date()
    if day > today_local or day < today_local - timedelta(days=1):
        raise HTTPException(status_code=422, detail="Only today's and yesterday's doses")
    if hhmm not in slots_for_day(med, day):
        raise HTTPException(status_code=422, detail="No dose at that time")
    return med


@router.post("/{patient_id}/log", status_code=201)
def mark(
    patient_id: int,
    body: DoseMark,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="edit")
    _check_slot(db, patient_id, body.medication_id, body.date, body.time)
    row = (
        db.query(FamilyDoseLog)
        .filter_by(
            medication_id=body.medication_id,
            scheduled_date=body.date,
            scheduled_time=body.time,
        )
        .first()
    )
    if row is None:
        row = FamilyDoseLog(
            medication_id=body.medication_id,
            patient_id=patient_id,
            scheduled_date=body.date,
            scheduled_time=body.time,
        )
        db.add(row)
    row.status = body.status
    row.recorded_by_user_id = current_user.id
    row.recorded_at = get_utc_now()
    db.commit()
    return {"status": row.status, "recorded_at": row.recorded_at.isoformat()}


@router.delete("/{patient_id}/log", status_code=204)
def unmark(
    patient_id: int,
    medication_id: int = Query(...),
    day: date = Query(..., alias="date"),
    time: str = Query(..., pattern=r"^\d{2}:\d{2}$"),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="edit")
    db.query(FamilyDoseLog).filter_by(
        patient_id=patient_id,
        medication_id=medication_id,
        scheduled_date=day,
        scheduled_time=time,
    ).delete()
    db.commit()


def _people(db: Session, patient: Patient) -> List[Dict]:
    """The owner and everyone the record is shared with right now."""
    now = get_utc_now()
    shares = (
        db.query(PatientShare)
        .filter(PatientShare.patient_id == patient.id)
        .filter(PatientShare.is_active.is_(True))
        .filter(or_(PatientShare.expires_at.is_(None), PatientShare.expires_at > now))
        .all()
    )
    ids = [patient.owner_user_id] + [
        s.shared_with_user_id for s in shares if s.shared_with_user_id != patient.owner_user_id
    ]
    users = {u.id: u for u in db.query(User).filter(User.id.in_(ids)).all()}
    return [
        {
            "user_id": uid,
            "name": (users[uid].full_name or users[uid].username) if uid in users else "",
            "relation": "owner" if uid == patient.owner_user_id else "shared",
        }
        for uid in dict.fromkeys(ids)
        if uid in users
    ]


@router.get("/{patient_id}/alerts")
def get_alerts(
    patient_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="view")
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    rows = {
        a.user_id: a
        for a in db.query(FamilyCaregiverAlert).filter_by(patient_id=patient_id).all()
    }
    people = [
        {
            **p,
            "enabled": bool(rows.get(p["user_id"]) and rows[p["user_id"]].enabled),
            "is_me": p["user_id"] == current_user.id,
        }
        for p in _people(db, patient)
    ]
    return {
        "grace_minutes": _grace(db, patient_id) if rows else DEFAULT_GRACE,
        "grace_choices": list(GRACE_CHOICES),
        "people": people,
    }


class AlertSettings(BaseModel):
    user_ids: List[int] = []
    grace_minutes: int = DEFAULT_GRACE


@router.put("/{patient_id}/alerts")
def put_alerts(
    patient_id: int,
    body: AlertSettings,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="edit")
    if body.grace_minutes not in GRACE_CHOICES:
        raise HTTPException(status_code=422, detail="Pick one of the offered wait times")
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    allowed = {p["user_id"] for p in _people(db, patient)}
    wanted = set(body.user_ids)
    if not wanted <= allowed:
        raise HTTPException(status_code=422, detail="Someone on the list can't see this person")
    rows = {
        a.user_id: a
        for a in db.query(FamilyCaregiverAlert).filter_by(patient_id=patient_id).all()
    }
    for uid in allowed | set(rows):
        row = rows.get(uid)
        if uid in wanted:
            if row is None:
                row = FamilyCaregiverAlert(patient_id=patient_id, user_id=uid)
                db.add(row)
            row.enabled = True
            row.grace_minutes = body.grace_minutes
        elif row is not None:
            row.enabled = False
    db.commit()
    return get_alerts(patient_id, db, current_user)
