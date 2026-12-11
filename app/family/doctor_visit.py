"""FAMILY: one-tap "doctor visit summary" PDF for the active family member.

Builds a custom report from what a doctor usually asks for, so nobody has to
tick records one by one in the report builder:

- medicines taken now, allergies, ongoing conditions (no date limit: they are
  current whatever their start date);
- lab results and charts of readings (blood pressure, weight, glucose, A1C,
  heart rate, oxygen) from the last few months.

GET  /family/doctor-visit/summary?months=6   counts per section, for the screen
POST /family/doctor-visit/report             the PDF

The PDF itself comes from upstream's CustomReportService, so fonts, Arabic,
units and date format follow the person's settings.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user_id, get_db
from app.core.logging.config import get_logger
from app.models.clinical import Allergy, Condition, Medication, Vitals
from app.models.labs import LabResult
from app.schemas.custom_reports import (
    CustomReportRequest,
    NoMatchingRecordsError,
    SelectiveRecordRequest,
)
from app.schemas.trend_charts import TrendChartSelection, VitalChartRequest
from app.services.custom_report_service import CustomReportService
from app.services.patient_management import get_active_patient_for_user

logger = get_logger(__name__, "app")

router = APIRouter()

SECTIONS = ("medications", "allergies", "conditions", "vitals", "lab_results")
ONGOING_CONDITIONS = ("active", "chronic", "recurrence", "relapse")
CURRENT_ALLERGIES = ("active", "unconfirmed")
# vital type -> column that says a reading of it exists
VITAL_COLUMNS = {
    "blood_pressure": Vitals.systolic_bp,
    "weight": Vitals.weight,
    "blood_glucose": Vitals.blood_glucose,
    "a1c": Vitals.a1c,
    "heart_rate": Vitals.heart_rate,
    "oxygen_saturation": Vitals.oxygen_saturation,
}
MAX_LABS = 50


def period_start(months: int, today: Optional[date] = None) -> date:
    """The first day counted: `months` months back, roughly (30.44 days each)."""
    today = today or date.today()
    return today - timedelta(days=round(months * 30.44))


def current_medication_ids(db: Session, patient_id: int, today: date) -> List[int]:
    rows = (
        db.query(Medication.id)
        .filter(Medication.patient_id == patient_id)
        .filter(
            or_(
                Medication.status == "active",
                # no status: count it when it has not ended
                (Medication.status.is_(None))
                & (
                    Medication.effective_period_end.is_(None)
                    | (Medication.effective_period_end >= today)
                ),
            )
        )
        .order_by(Medication.medication_name)
        .all()
    )
    return [r.id for r in rows]


def current_allergy_ids(db: Session, patient_id: int) -> List[int]:
    rows = (
        db.query(Allergy.id)
        .filter(Allergy.patient_id == patient_id)
        .filter(or_(Allergy.status.in_(CURRENT_ALLERGIES), Allergy.status.is_(None)))
        .all()
    )
    return [r.id for r in rows]


def ongoing_condition_ids(db: Session, patient_id: int) -> List[int]:
    rows = (
        db.query(Condition.id)
        .filter(Condition.patient_id == patient_id)
        .filter(Condition.status.in_(ONGOING_CONDITIONS))
        .all()
    )
    return [r.id for r in rows]


def recent_lab_ids(db: Session, patient_id: int, since: date) -> List[int]:
    """Lab results done (or ordered, when not done yet) since `since`, newest first."""
    rows = (
        db.query(LabResult.id)
        .filter(LabResult.patient_id == patient_id)
        .filter(LabResult.status != "cancelled")
        .filter(
            or_(
                LabResult.completed_date >= since,
                LabResult.completed_date.is_(None) & (LabResult.ordered_date >= since),
            )
        )
        .order_by(LabResult.completed_date.desc().nullslast(), LabResult.id.desc())
        .limit(MAX_LABS)
        .all()
    )
    return [r.id for r in rows]


def vital_types_with_data(db: Session, patient_id: int, since: date) -> List[str]:
    """Vital types that have at least one reading since `since`, in VITAL_COLUMNS order."""
    start = datetime.combine(since, time.min)
    found = []
    for vital_type, column in VITAL_COLUMNS.items():
        hit = (
            db.query(Vitals.id)
            .filter(Vitals.patient_id == patient_id)
            .filter(Vitals.recorded_date >= start)
            .filter(column.isnot(None))
            .first()
        )
        if hit:
            found.append(vital_type)
    return found


def collect(db: Session, patient_id: int, months: int, today: Optional[date] = None) -> Dict:
    today = today or date.today()
    since = period_start(months, today)
    return {
        "since": since,
        "medications": current_medication_ids(db, patient_id, today),
        "allergies": current_allergy_ids(db, patient_id),
        "conditions": ongoing_condition_ids(db, patient_id),
        "lab_results": recent_lab_ids(db, patient_id, since),
        "vitals": vital_types_with_data(db, patient_id, since),
    }


def build_request(
    found: Dict, include: List[str], title: str, today: Optional[date] = None
) -> CustomReportRequest:
    """The custom report request for what was found, limited to `include`."""
    today = today or date.today()
    groups = [
        SelectiveRecordRequest(category=cat, record_ids=found[cat])
        for cat in ("medications", "allergies", "conditions", "lab_results")
        if cat in include and found[cat]
    ]
    charts = None
    if "vitals" in include and found["vitals"]:
        charts = TrendChartSelection(
            vital_charts=[
                VitalChartRequest(vital_type=v, date_from=found["since"], date_to=today)
                for v in found["vitals"]
            ]
        )
    return CustomReportRequest(
        selected_records=groups,
        trend_charts=charts,
        report_title=title,
        include_patient_info=True,
        include_profile_picture=False,
        include_summary=False,
        include_header_footer=True,
    )


def _active_patient_id(db: Session, user_id: int) -> int:
    patient = get_active_patient_for_user(db, user_id)
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active patient")
    return patient.id


class SectionCount(BaseModel):
    medications: int
    allergies: int
    conditions: int
    lab_results: int
    vitals: List[str]


class SummaryResponse(BaseModel):
    since: date
    counts: SectionCount


class ReportRequest(BaseModel):
    months: int = Field(default=6, ge=1, le=24)
    include: List[str] = Field(default_factory=lambda: list(SECTIONS))
    title: str = Field(default="Doctor visit summary", min_length=1, max_length=120)


@router.get("/summary", response_model=SummaryResponse)
def summary(
    months: int = Query(6, ge=1, le=24),
    user_id: int = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    found = collect(db, _active_patient_id(db, user_id), months)
    return {
        "since": found["since"],
        "counts": {
            "medications": len(found["medications"]),
            "allergies": len(found["allergies"]),
            "conditions": len(found["conditions"]),
            "lab_results": len(found["lab_results"]),
            "vitals": found["vitals"],
        },
    }


@router.post("/report")
async def report(
    body: ReportRequest,
    user_id: int = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    unknown = set(body.include) - set(SECTIONS)
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown sections: {', '.join(sorted(unknown))}",
        )
    found = collect(db, _active_patient_id(db, user_id), body.months)
    try:
        request = build_request(found, body.include, body.title)
    except ValueError:
        # nothing to put in: CustomReportRequest needs records or charts
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    try:
        pdf = await CustomReportService(db).generate_selective_report(user_id, request)
    except NoMatchingRecordsError:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    stamp = date.today().isoformat()
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="doctor-visit-{stamp}.pdf"'
        },
    )
