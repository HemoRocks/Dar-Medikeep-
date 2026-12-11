"""FAMILY: import many lab report PDFs at once, and read the results.

    POST /family/lab-import/read      one PDF -> one or more reports (by date)
    POST /family/lab-import/save      one reviewed report -> lab result + tests
    GET  /family/lab-import/insights/{patient_id}
                                      trends and summary across all reports

The screen (frontend/src/family/labs/) sends the files one by one to /read,
shows every report found with its own date for review, saves each with
/save, and then attaches the PDF with the usual file upload (which also
unlocks password-protected PDFs). Nothing is saved by /read.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from datetime import date
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api import deps
from app.core.http.error_handling import MedicalRecordsAPIException
from app.core.logging.config import get_logger
from app.family import lab_analysis
from app.family.lab_names import canonical, parse_range
from app.models.labs import LabResult, LabTestComponent
from app.models.user import User

logger = get_logger(__name__, "app")

router = APIRouter()

MAX_BYTES = 25 * 1024 * 1024

_QUALITATIVE = {
    "negative": "negative",
    "non reactive": "negative",
    "non-reactive": "negative",
    "nonreactive": "negative",
    "nil": "negative",
    "absent": "negative",
    "not detected": "undetected",
    "undetected": "undetected",
    "positive": "positive",
    "reactive": "positive",
    "present": "positive",
    "detected": "detected",
}

_CATEGORY_TITLES = {
    "hematology": "Blood count",
    "hepatology": "Liver function",
    "chemistry": "Chemistry",
    "endocrinology": "Hormones",
    "immunology": "Immunology",
    "cardiology": "Heart",
    "toxicology": "Toxicology",
    "microbiology": "Microbiology",
}


def _error(code: str, message: str, http_status: int = 400):
    return MedicalRecordsAPIException(
        error_code=code, http_status_code=http_status, message=message
    )


# ---------- Reading ----------


def normalize(result) -> Dict:
    """A parsed LabTestResult as the fields of a lab test component."""
    ref_min, ref_max = parse_range(result.reference_range)
    ref_text = None if (ref_min is not None or ref_max is not None) else (result.reference_range or None)
    value = result.value
    result_type = "quantitative"
    qualitative_value = textual_value = None
    if value is None and result.qualitative_value:
        mapped = _QUALITATIVE.get(result.qualitative_value.strip().lower())
        if mapped:
            result_type, qualitative_value = "qualitative", mapped
            ref_min = ref_max = None
            ref_text = None
        else:
            result_type, textual_value = "textual", result.qualitative_value.strip()
            ref_min = ref_max = None
            ref_text = result.reference_range or None

    unit_text = (result.unit or "").upper()
    urine = result_type != "quantitative" or "HPF" in unit_text or "LPF" in unit_text
    name, category = canonical(result.test_name, result.unit or "", urine=urine)
    status = lab_analysis.status_of(value, ref_min, ref_max, None, qualitative_value)
    if status is None and result.flag:
        flag = result.flag.lower()
        status = {"high": "high", "low": "low", "abnormal": "abnormal", "critical": "critical"}.get(flag)
    return {
        "test_name": result.test_name[:200],
        "canonical_test_name": name,
        "category": category,
        "result_type": result_type,
        "value": value,
        "qualitative_value": qualitative_value,
        "textual_value": textual_value,
        "unit": (result.unit or None) if result_type != "qualitative" else None,
        "ref_range_min": ref_min,
        "ref_range_max": ref_max,
        "ref_range_text": ref_text,
        "status": status,
        "test_date": result.test_date,
    }


def _title(components: List[Dict], lab_name: Optional[str]) -> str:
    cats = []
    for c in components:
        label = _CATEGORY_TITLES.get(c.get("category") or "")
        if label and label not in cats:
            cats.append(label)
    if len(components) <= 2:
        title = ", ".join(c.get("canonical_test_name") or c["test_name"] for c in components)
    elif cats:
        title = ", ".join(cats[:3])
    else:
        title = "Lab tests"
    return f"{title} ({lab_name})" if lab_name else title


def _fingerprint_items(components) -> set:
    items = set()
    for c in components:
        name = (c.get("canonical_test_name") or c.get("test_name") or "").strip().lower()
        if c.get("value") is not None:
            items.add((name, round(float(c["value"]), 3)))
        else:
            items.add((name, (c.get("qualitative_value") or c.get("textual_value") or "").lower()))
    return items


def fingerprint(day: Optional[str], components) -> str:
    raw = repr((day, sorted(_fingerprint_items(components), key=repr)))
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def _existing_duplicate(db: Session, patient_id: int, day: Optional[str], components) -> Optional[Dict]:
    """A saved report of the same day with (almost) the same results."""
    if not day or not components:
        return None
    try:
        when = date.fromisoformat(day)
    except ValueError:
        return None
    new = _fingerprint_items(components)
    saved = (
        db.query(LabResult)
        .filter(LabResult.patient_id == patient_id, LabResult.completed_date == when)
        .all()
    )
    for lab in saved:
        rows = db.query(LabTestComponent).filter(LabTestComponent.lab_result_id == lab.id).all()
        old = _fingerprint_items(
            [
                {
                    "canonical_test_name": r.canonical_test_name,
                    "test_name": r.test_name,
                    "value": r.value,
                    "qualitative_value": r.qualitative_value,
                    "textual_value": r.textual_value,
                }
                for r in rows
            ]
        )
        if old and len(new & old) >= 0.8 * len(new):
            return {"lab_result_id": lab.id, "test_name": lab.test_name}
    return None


def _summary_points(components):
    return [
        {
            "name": c.get("canonical_test_name") or c["test_name"],
            "value": c.get("value"),
            "text": c.get("qualitative_value") or c.get("textual_value"),
            "unit": c.get("unit"),
            "ref_min": c.get("ref_range_min"),
            "ref_max": c.get("ref_range_max"),
            "ref_text": c.get("ref_range_text"),
            "status": c.get("status"),
        }
        for c in components
    ]


@router.post("/read")
async def read_file(
    request: Request,
    file: UploadFile = File(...),
    patient_id: int = Form(...),
    pdf_password: Optional[str] = Form(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="edit")

    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise _error("FILE_TOO_LARGE", "This file is larger than 25 MB.")
    if data[:4] != b"%PDF":
        raise _error("NOT_A_PDF", "This file is not a PDF.")

    from app.family.pdf_unlock import unlock_pdf_for_patient

    data = unlock_pdf_for_patient(db, data, patient_id, pdf_password)

    from app.family.lab_reader import read_report

    report = await run_in_threadpool(read_report, data)
    components = [normalize(r) for r in report["results"]]

    groups: Dict[Optional[str], List[Dict]] = defaultdict(list)
    for c in components:
        groups[c.pop("test_date") or report["report_date"]].append(c)

    from app.family import lab_identity
    from app.models.patient import Patient
    from app.services.patient_access import PatientAccessService

    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    family = PatientAccessService(db).get_accessible_patients(current_user, "edit")

    reports = []
    for day in sorted(groups, key=lambda d: d or ""):
        rows = groups[day]
        identity = lab_identity.read_identity(report["first_page"], day)
        person = lab_identity.match(identity, patient)
        suggested = lab_identity.best(identity, family) if person != "match" else None
        reports.append(
            {
                "date": day,
                "lab_name": report["lab_name"],
                "title": _title(rows, report["lab_name"]),
                "components": rows,
                "summary": lab_analysis.report_summary(_summary_points(rows)),
                "fingerprint": fingerprint(day, rows),
                "duplicate_of": _existing_duplicate(db, patient_id, day, rows),
                # who the report says it is for, against the chosen person
                "person": person,
                "suggested_patient_id": suggested if suggested != patient_id else None,
            }
        )

    logger.info(
        "Lab report read for bulk import",
        extra={
            "patient_id": patient_id,
            "user_id": current_user.id,
            "report_count": len(reports),
            "test_count": len(components),
            "ocr_pages": report["ocr_pages"],
        },
    )
    return {
        "reports": reports,
        "page_count": report["page_count"],
        "ocr_pages": report["ocr_pages"],
        "needs_ocr": report["needs_ocr"],
        "ocr_available": _ocr_available(),
    }


def _ocr_available() -> bool:
    try:
        from app.services.pdf_text_extraction_service import pdf_extraction_service

        return bool(pdf_extraction_service.ocr_available)
    except Exception:
        return False


# ---------- Saving ----------


class ComponentIn(BaseModel):
    test_name: str = Field(..., min_length=1, max_length=200)
    canonical_test_name: Optional[str] = None
    category: Optional[str] = None
    result_type: str = "quantitative"
    value: Optional[float] = None
    qualitative_value: Optional[str] = None
    textual_value: Optional[str] = None
    unit: Optional[str] = None
    ref_range_min: Optional[float] = None
    ref_range_max: Optional[float] = None
    ref_range_text: Optional[str] = None
    status: Optional[str] = None


class ReportIn(BaseModel):
    patient_id: int
    test_name: str = Field(..., min_length=1, max_length=200)
    completed_date: Optional[date] = None
    facility: Optional[str] = Field(None, max_length=200)
    notes: Optional[str] = Field(None, max_length=5000)
    components: List[ComponentIn] = Field(..., min_length=1, max_length=400)


@router.post("/save", status_code=201)
def save_report(
    body: ReportIn,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(body.patient_id, db, current_user, required_permission="edit")

    from app.crud.lab_result import lab_result as lab_result_crud
    from app.schemas.lab_result import LabResultCreate
    from app.schemas.lab_test_component import LabTestComponentCreate

    # Check every test first, so nothing half-saved is left behind.
    checked = []
    skipped = 0
    for order, c in enumerate(body.components):
        try:
            data = c.model_dump()
            if data["status"] not in (None, "normal", "high", "low", "critical", "abnormal"):
                data["status"] = None
            checked.append(
                LabTestComponentCreate(**data, lab_result_id=1, display_order=order)
            )
        except Exception as e:
            skipped += 1
            logger.info("Bulk import skipped a test", extra={"reason": str(e)[:200]})
    if not checked:
        raise _error("NOTHING_TO_SAVE", "None of these results could be saved.")

    any_out = any(c.status in ("high", "low", "abnormal", "critical") for c in checked)
    lab = lab_result_crud.create(
        db,
        obj_in=LabResultCreate(
            patient_id=body.patient_id,
            test_name=body.test_name,
            test_category="blood work",
            facility=body.facility,
            status="completed",
            labs_result="abnormal" if any_out else "normal",
            completed_date=body.completed_date,
            notes=body.notes,
            is_panel=len(checked) > 1,
        ),
    )
    for c in checked:
        c.lab_result_id = lab.id
        db.add(LabTestComponent(**c.model_dump()))
    db.commit()

    logger.info(
        "Bulk import saved a lab report",
        extra={
            "patient_id": body.patient_id,
            "user_id": current_user.id,
            "lab_result_id": lab.id,
            "test_count": len(checked),
            "skipped": skipped,
        },
    )
    return {"lab_result_id": lab.id, "saved": len(checked), "skipped": skipped}


# ---------- Reading the results for you ----------


@router.get("/insights/{patient_id}")
def insights(
    patient_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="view")

    labs = (
        db.query(LabResult)
        .filter(LabResult.patient_id == patient_id)
        .all()
    )
    lab_by_id = {lab.id: lab for lab in labs}
    if not labs:
        return {"overview": lab_analysis.overview([]), "trends": [], "reports": []}

    rows = (
        db.query(LabTestComponent)
        .filter(LabTestComponent.lab_result_id.in_(list(lab_by_id)))
        .all()
    )

    points = []
    per_report: Dict[int, List[Dict]] = defaultdict(list)
    for r in rows:
        lab = lab_by_id[r.lab_result_id]
        day = lab.completed_date or lab.ordered_date or (lab.created_at.date() if lab.created_at else None)
        name = r.canonical_test_name or r.test_name
        text = r.qualitative_value or r.textual_value
        point = {
            "key": name.strip(),
            "display_name": name.strip(),
            "name": name.strip(),
            "date": day,
            "value": r.value,
            "text": text,
            "unit": r.unit,
            "ref_min": r.ref_range_min,
            "ref_max": r.ref_range_max,
            "ref_text": r.ref_range_text,
            "status": r.status,
            "category": r.category,
            "lab_result_id": lab.id,
        }
        points.append(point)
        per_report[lab.id].append(point)

    test_trends = lab_analysis.trends(points)
    reports = []
    for lab_id, items in per_report.items():
        lab = lab_by_id[lab_id]
        day = lab.completed_date or lab.ordered_date
        reports.append(
            {
                "lab_result_id": lab_id,
                "test_name": lab.test_name,
                "facility": lab.facility,
                "date": day.isoformat() if day else None,
                "summary": lab_analysis.report_summary(items),
            }
        )
    reports.sort(key=lambda r: r["date"] or "", reverse=True)
    return {
        "overview": lab_analysis.overview(test_trends),
        "trends": test_trends,
        "reports": reports,
    }
