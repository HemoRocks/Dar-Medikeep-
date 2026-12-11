"""FAMILY: import Apple Health and Samsung Health exports into Vitals.

POST /family/health-import/read   the export file(s): what is in them
POST /family/health-import/save   save what /read found (by its token)
POST /family/health-import/connect  readings the Android app read from
                                    Health Connect, saved straight away;
                                    records carry Health Connect ids, so
                                    repeats, edits and deletions are handled

An Apple export can be hundreds of MB, so /read keeps what it found in memory
for a while (the app runs one worker) and /save only sends the token back.
"""

from __future__ import annotations

import os
import secrets
import shutil
import tempfile
import time
from datetime import date, datetime
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api import deps
from app.core.logging.config import get_logger
from app.family import health_import, health_metrics
from app.family.metric_models import FamilyHealthConnectRecord, FamilyHealthMetric
from app.models.clinical import Vitals
from app.models.user import User

logger = get_logger(__name__, "app")

router = APIRouter()

MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB: years of Apple Watch data
KEEP_SECONDS = 60 * 60
_found: Dict[str, Dict] = {}


def _forget_old():
    now = time.time()
    for token in [k for k, v in _found.items() if v["expires"] < now]:
        _found.pop(token, None)


def _existing_times(db: Session, patient_id: int, source: str) -> set:
    rows = (
        db.query(Vitals.recorded_date)
        .filter(Vitals.patient_id == patient_id, Vitals.import_source == source)
        .all()
    )
    return {r[0].replace(microsecond=0) for r in rows if r[0]}


def _latest(readings) -> Dict[str, Dict]:
    out: Dict[str, Dict] = {}
    for r in readings:
        for column, value in r.values.items():
            out[column] = {"value": value, "date": r.recorded.isoformat()}
    return out


@router.post("/read")
async def read_export(
    files: List[UploadFile] = File(...),
    patient_id: int = Form(...),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(patient_id, db, current_user, required_permission="edit")

    folder = tempfile.mkdtemp(prefix="dar-health-")
    try:
        items = []
        total = 0
        for i, upload in enumerate(files):
            path = os.path.join(folder, f"{i}")
            with open(path, "wb") as out:
                while chunk := await upload.read(1024 * 1024):
                    total += len(chunk)
                    if total > MAX_TOTAL_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail={"error_code": "HEALTH_TOO_BIG", "message": "The export is larger than 2 GB."},
                        )
                    out.write(chunk)
            items.append((os.path.basename(upload.filename or f"file-{i}"), path))
        try:
            data = await run_in_threadpool(health_import.read_files, items)
        except health_import.NotAHealthExport as e:
            raise HTTPException(
                status_code=400,
                detail={"error_code": "HEALTH_NOT_EXPORT", "message": str(e)},
            ) from e
        except Exception as e:  # a broken zip or XML
            logger.warning("Health export could not be read", extra={"error": str(e)[:200]})
            raise HTTPException(
                status_code=400,
                detail={"error_code": "HEALTH_UNREADABLE", "message": "The file could not be read."},
            ) from e
    finally:
        shutil.rmtree(folder, ignore_errors=True)

    existing = _existing_times(db, patient_id, data.source)
    duplicates = sum(1 for r in data.readings if r.recorded.replace(microsecond=0) in existing)

    _forget_old()
    token = secrets.token_urlsafe(24)
    _found[token] = {
        "user_id": current_user.id,
        "patient_id": patient_id,
        "source": data.source,
        "readings": data.readings,
        "expires": time.time() + KEEP_SECONDS,
    }
    logger.info(
        "Health export read",
        extra={
            "patient_id": patient_id,
            "user_id": current_user.id,
            "source": data.source,
            "rows": len(data.readings),
        },
    )
    return {
        "token": token,
        "source": data.source,
        "source_name": health_import.SOURCE_NAMES.get(data.source, data.source),
        "counts": data.counts,
        "total": len(data.readings),
        "new_count": len(data.readings) - duplicates,
        "duplicate_count": duplicates,
        "first": data.first.isoformat() if data.first else None,
        "last": data.last.isoformat() if data.last else None,
        "latest": _latest(data.readings),
    }


class SaveIn(BaseModel):
    token: str
    patient_id: int
    since: Optional[date] = None
    kinds: Optional[List[str]] = None


_KIND_COLUMNS = {
    "blood_pressure": ("systolic_bp", "diastolic_bp"),
    "blood_glucose": ("blood_glucose",),
    "weight": ("weight",),
    "height": ("height",),
    "bmi": ("bmi",),
    "heart_rate": ("heart_rate",),
    "oxygen_saturation": ("oxygen_saturation",),
    "respiratory_rate": ("respiratory_rate",),
    "temperature": ("temperature",),
}


@router.post("/save", status_code=201)
def save_export(
    body: SaveIn,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(body.patient_id, db, current_user, required_permission="edit")
    _forget_old()
    found = _found.get(body.token)
    if not found or found["user_id"] != current_user.id or found["patient_id"] != body.patient_id:
        raise HTTPException(
            status_code=410,
            detail={"error_code": "HEALTH_EXPIRED", "message": "Please choose the file again."},
        )

    allowed = None
    if body.kinds is not None:
        allowed = {c for k in body.kinds for c in _KIND_COLUMNS.get(k, ())}
    # the pulse taken with a blood pressure reading goes with that reading
    bp_pulse = body.kinds is None or "blood_pressure" in body.kinds

    existing = _existing_times(db, body.patient_id, found["source"])
    since = datetime.combine(body.since, datetime.min.time()) if body.since else None
    device_name = health_import.SOURCE_NAMES.get(found["source"])
    objects = []
    skipped = 0
    for reading in found["readings"]:
        when = reading.recorded.replace(microsecond=0)
        if when in existing or (since and when < since):
            skipped += 1
            continue
        is_bp = "systolic_bp" in reading.values
        values = {
            k: v
            for k, v in reading.values.items()
            if allowed is None
            or k in allowed
            or (k == "heart_rate" and is_bp and bp_pulse)
        }
        if not values or (is_bp and "systolic_bp" not in values):
            skipped += 1
            continue
        objects.append(
            Vitals(
                patient_id=body.patient_id,
                recorded_date=when,
                device_used=(reading.device or device_name)[:200] if (reading.device or device_name) else None,
                import_source=found["source"],
                **values,
            )
        )
        existing.add(when)

    for start in range(0, len(objects), 500):
        db.bulk_save_objects(objects[start : start + 500])
        db.flush()
    db.commit()
    _found.pop(body.token, None)

    logger.info(
        "Health export saved",
        extra={
            "patient_id": body.patient_id,
            "user_id": current_user.id,
            "source": found["source"],
            "saved": len(objects),
            "skipped": skipped,
        },
    )
    return {"saved": len(objects), "skipped": skipped}


# ---------- Health Connect (the Dar Android app) ----------

# Samsung Health readings can arrive twice: once from an earlier Samsung export
# file and again through Health Connect. Both count when looking for repeats.
_CONNECT_SEEN_SOURCES = (health_import.HEALTH_CONNECT, health_import.SAMSUNG)
_DAILY_COLUMNS = ("weight", "height", "heart_rate", "oxygen_saturation", "respiratory_rate", "temperature")


class ConnectIn(BaseModel):
    patient_id: int
    records: List[Dict]
    # ids of Health Connect records deleted on the phone since the last sync
    deleted: List[str] = []


# Kinds whose rows map one to one to a Health Connect record, so an edit or a
# deletion on the phone can reach the row. Weight, height and the other daily
# vitals are folded into one row a day and keep what they have.
_POINT_VITALS = {"blood_pressure": "systolic_bp", "blood_glucose": "blood_glucose"}
_ONE_TO_ONE_METRICS = set(health_metrics.POINT) | set(health_metrics.SESSION)


def _remove_imported(db: Session, patient_id: int, kind: str, recorded: datetime) -> int:
    """Deletes the row a Health Connect record made. Rows from other sources stay."""
    if kind in _POINT_VITALS:
        column = getattr(Vitals, _POINT_VITALS[kind])
        return (
            db.query(Vitals)
            .filter(
                Vitals.patient_id == patient_id,
                Vitals.import_source == health_import.HEALTH_CONNECT,
                Vitals.recorded_date == recorded,
                column.isnot(None),
            )
            .delete(synchronize_session=False)
        )
    if kind in _ONE_TO_ONE_METRICS:
        return (
            db.query(FamilyHealthMetric)
            .filter(
                FamilyHealthMetric.patient_id == patient_id,
                FamilyHealthMetric.kind == kind,
                FamilyHealthMetric.start_time == recorded,
                FamilyHealthMetric.source == health_import.HEALTH_CONNECT,
            )
            .delete(synchronize_session=False)
        )
    return 0


def _version(value) -> Optional[int]:
    """Health Connect's last-changed time in epoch milliseconds."""
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _sort_by_id(db: Session, patient_id: int, records: List[Dict]):
    """(records to save, ledger rows to write, removed count, repeats).

    A record whose id was imported before is a repeat unless Health Connect
    says it changed since; then the row it made is removed and it is saved
    again. Records without an id (daily totals) always go through.
    """
    ids = [str(r["id"])[:64] for r in records if r.get("id")]
    known = {}
    for start in range(0, len(ids), 900):
        for row in (
            db.query(FamilyHealthConnectRecord)
            .filter(
                FamilyHealthConnectRecord.patient_id == patient_id,
                FamilyHealthConnectRecord.record_id.in_(ids[start : start + 900]),
            )
            .all()
        ):
            known[row.record_id] = row
    keep, ledger, removed, repeats = [], {}, 0, 0
    for record in records:
        record_id = str(record.get("id") or "")[:64]
        if not record_id:
            keep.append(record)
            continue
        if record_id in ledger:
            repeats += 1  # the same record twice in one upload
            continue
        version = _version(record.get("version"))
        when = health_import._connect_time(record.get("time"))
        old = known.get(record_id)
        if old is not None:
            if version is None or (_version(old.version) or 0) >= version:
                repeats += 1
                continue
            removed += _remove_imported(db, patient_id, old.kind, old.recorded)
        if when is None:
            continue
        keep.append(record)
        ledger[record_id] = (old, str(record.get("type") or "")[:40], when, version)
    return keep, ledger, removed, repeats


def _write_ledger(db: Session, patient_id: int, ledger: Dict) -> None:
    for record_id, (old, kind, when, version) in ledger.items():
        if old is None:
            db.add(
                FamilyHealthConnectRecord(
                    patient_id=patient_id,
                    record_id=record_id,
                    kind=kind,
                    recorded=when,
                    version=None if version is None else str(version),
                )
            )
        else:
            old.kind, old.recorded = kind, when
            old.version = None if version is None else str(version)


def _apply_deletions(db: Session, patient_id: int, deleted: List[str]) -> int:
    ids = list({str(i)[:64] for i in deleted if i})
    removed = 0
    for start in range(0, len(ids), 900):
        rows = (
            db.query(FamilyHealthConnectRecord)
            .filter(
                FamilyHealthConnectRecord.patient_id == patient_id,
                FamilyHealthConnectRecord.record_id.in_(ids[start : start + 900]),
            )
            .all()
        )
        for row in rows:
            removed += _remove_imported(db, patient_id, row.kind, row.recorded)
            db.delete(row)
    return removed


@router.post("/connect", status_code=201)
def save_connect(
    body: ConnectIn,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    deps.verify_patient_access(body.patient_id, db, current_user, required_permission="edit")
    if len(body.records) > 50000 or len(body.deleted) > 50000:
        raise HTTPException(
            status_code=413,
            detail={"error_code": "HEALTH_TOO_BIG", "message": "Send fewer readings at a time."},
        )
    deleted = _apply_deletions(db, body.patient_id, body.deleted)
    records, ledger, replaced, repeats = _sort_by_id(db, body.patient_id, body.records)
    db.flush()
    vital_records, metric_records = health_metrics.split_metrics(records)
    data = health_import.read_connect_records(vital_records)

    rows = (
        db.query(Vitals)
        .filter(
            Vitals.patient_id == body.patient_id,
            Vitals.import_source.in_(_CONNECT_SEEN_SOURCES),
        )
        .all()
    )
    seen_times = {r.recorded_date.replace(microsecond=0) for r in rows if r.recorded_date}
    # one row per day for daily readings: a day that has one keeps it
    seen_daily = {
        (r.recorded_date.date(), column)
        for r in rows
        if r.recorded_date
        for column in _DAILY_COLUMNS
        if getattr(r, column) is not None and r.systolic_bp is None
    }

    objects = []
    skipped = repeats
    for reading in data.readings:
        when = reading.recorded.replace(microsecond=0)
        values = dict(reading.values)
        is_point = "systolic_bp" in values or "blood_glucose" in values
        if when in seen_times:
            skipped += 1
            continue
        if not is_point:
            values = {k: v for k, v in values.items() if (when.date(), k) not in seen_daily}
            if not values:
                skipped += 1
                continue
        objects.append(
            Vitals(
                patient_id=body.patient_id,
                recorded_date=when,
                device_used=(reading.device or "Health Connect")[:200],
                import_source=health_import.HEALTH_CONNECT,
                **values,
            )
        )
        seen_times.add(when)
        if not is_point:
            seen_daily.update((when.date(), k) for k in values)

    for start in range(0, len(objects), 500):
        db.bulk_save_objects(objects[start : start + 500])
        db.flush()
    metrics = health_metrics.save_metrics(
        db, body.patient_id, metric_records, health_import.HEALTH_CONNECT
    )
    _write_ledger(db, body.patient_id, ledger)
    db.commit()
    logger.info(
        "Health Connect readings saved",
        extra={
            "patient_id": body.patient_id,
            "user_id": current_user.id,
            "saved": len(objects),
            "skipped": skipped,
            "metrics_saved": metrics["saved"],
            "metrics_updated": metrics["updated"],
            "deleted": deleted,
            "replaced": replaced,
        },
    )
    return {
        "saved": len(objects) + metrics["saved"] + metrics["updated"],
        "skipped": skipped + metrics["skipped"],
        "counts": {**data.counts, **metrics["counts"]},
        "vitals_saved": len(objects),
        "metrics": metrics,
        "deleted": deleted,
    }
