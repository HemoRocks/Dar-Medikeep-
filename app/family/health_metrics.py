"""FAMILY: Health Connect data that Vitals has no column for.

The Android app sends these in the same list as its vitals readings
(POST /family/health-import/connect); split_metrics() takes them out and
save_metrics() stores them in family_health_metrics.

Three shapes:
- a day's total or average, sent once a day with time at 00:00: steps,
  distance (m), active_calories (kcal), hydration (L), nutrition (kcal, with
  protein/carbs/fat in g), hrv (ms), resting_heart_rate (bpm). Sent again
  while the day is still going, so a newer value replaces the old one.
- a reading at a time: body_fat (%), vo2_max (ml/kg/min).
- a session with an end: sleep (minutes asleep, with minutes per stage) and
  exercise (minutes, with the activity and title).

GET /family/health-metrics/{patient_id}?days=30  everything for a person,
by kind, for the charts on /activity.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Dict, Iterable, List, Optional, Tuple

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api import deps
from app.family.metric_models import FamilyHealthMetric
from app.models.user import User

router = APIRouter()

DAILY = {
    "steps": "count",
    "distance": "m",
    "active_calories": "kcal",
    "hydration": "L",
    "nutrition": "kcal",
    "hrv": "ms",
    "resting_heart_rate": "bpm",
}
POINT = {"body_fat": "%", "vo2_max": "ml/kg/min"}
SESSION = {"sleep": "min", "exercise": "min"}
UNITS = {**DAILY, **POINT, **SESSION}

# plausible ranges: anything outside is a sensor glitch, not a reading
_SANE = {
    "steps": (0, 200_000),
    "distance": (0, 500_000),
    "active_calories": (0, 20_000),
    "hydration": (0, 20),
    "nutrition": (0, 20_000),
    "hrv": (1, 500),
    "resting_heart_rate": (20, 250),
    "body_fat": (1, 80),
    "vo2_max": (5, 100),
    "sleep": (1, 24 * 60),
    "exercise": (1, 24 * 60),
}

STAGES = ("deep", "light", "rem", "awake")
FOOD = ("protein", "carbs", "fat")


def _time(text) -> Optional[datetime]:
    try:
        when = datetime.fromisoformat(str(text).replace("Z", ""))
    except (TypeError, ValueError):
        return None
    return when.replace(tzinfo=None, microsecond=0)


def _num(value) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number else None  # drop NaN


def split_metrics(records: Iterable[Dict]) -> Tuple[List[Dict], List[Dict]]:
    """(records Vitals understands, records for this table).

    A resting heart rate goes to both: Vitals keeps its daily heart rate, and
    this table keeps resting heart rate as a line of its own.
    """
    vitals, metrics = [], []
    for record in records:
        kind = record.get("type")
        if kind in UNITS:
            metrics.append(record)
        else:
            vitals.append(record)
            if kind == "heart_rate" and record.get("resting"):
                metrics.append({**record, "type": "resting_heart_rate"})
    return vitals, metrics


def _row(record: Dict) -> Optional[Dict]:
    kind = record.get("type")
    start = _time(record.get("time"))
    value = _num(record.get("value"))
    if kind not in UNITS or start is None or value is None:
        return None
    low, high = _SANE[kind]
    if not low <= value <= high:
        return None
    end = _time(record.get("end")) if kind in SESSION else None
    details = None
    if kind == "sleep":
        stages = record.get("stages") or {}
        details = {s: round(_num(stages.get(s)) or 0) for s in STAGES if _num(stages.get(s))}
    elif kind == "exercise":
        details = {
            k: record.get(k)
            for k in ("activity", "title")
            if isinstance(record.get(k), str) and record.get(k)
        }
        for k in ("calories", "distance"):
            if _num(record.get(k)):
                details[k] = round(_num(record.get(k)), 1)
    elif kind == "nutrition":
        details = {k: round(_num(record.get(k)), 1) for k in FOOD if _num(record.get(k)) is not None}
    if kind in DAILY:
        start = start.replace(hour=0, minute=0, second=0)
    # a night's sleep belongs to the morning it ends
    day = (end or start).date() if kind == "sleep" else start.date()
    if kind in ("steps",):
        value = round(value)
    else:
        value = round(value, 2)
    return {
        "kind": kind,
        "day": day,
        "start_time": start,
        "end_time": end,
        "value": value,
        "unit": UNITS[kind],
        "details": details or None,
        "device": (record.get("device") or None) and str(record.get("device"))[:200],
    }


def save_metrics(db: Session, patient_id: int, records: Iterable[Dict], source: str) -> Dict:
    """Stores new rows and updates changed ones. Does not commit."""
    rows: Dict[Tuple[str, datetime], Dict] = {}
    for record in records:
        row = _row(record)
        if row:
            rows[(row["kind"], row["start_time"])] = row  # last one wins
    counts: Dict[str, int] = defaultdict(int)
    if not rows:
        return {"saved": 0, "updated": 0, "skipped": 0, "counts": {}}

    first = min(start for _, start in rows)
    existing = {
        (m.kind, m.start_time): m
        for m in db.query(FamilyHealthMetric)
        .filter(
            FamilyHealthMetric.patient_id == patient_id,
            FamilyHealthMetric.kind.in_({kind for kind, _ in rows}),
            FamilyHealthMetric.start_time >= first,
        )
        .all()
    }
    saved = updated = skipped = 0
    new = []
    for key, row in rows.items():
        counts[row["kind"]] += 1
        old = existing.get(key)
        if old is None:
            new.append(FamilyHealthMetric(patient_id=patient_id, source=source, **row))
            saved += 1
        elif (
            old.value != row["value"]
            or old.end_time != row["end_time"]
            or (old.details or None) != row["details"]
        ):
            old.value = row["value"]
            old.end_time = row["end_time"]
            old.details = row["details"]
            old.day = row["day"]
            updated += 1
        else:
            skipped += 1
    for start in range(0, len(new), 500):
        db.add_all(new[start : start + 500])
        db.flush()
    return {"saved": saved, "updated": updated, "skipped": skipped, "counts": dict(counts)}


@router.get("/{patient_id}")
def get_metrics(
    patient_id: int,
    days: int = Query(30, ge=1, le=3660),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Every kind for one person, oldest first, from `days` ago until today.

    Body fat and VO2 max are measured rarely, so the latest one is always
    included even when it is older.
    """
    deps.verify_patient_access(patient_id, db, current_user, required_permission="view")
    since = date.today() - timedelta(days=days - 1)
    query = db.query(FamilyHealthMetric).filter(FamilyHealthMetric.patient_id == patient_id)
    rows = (
        query.filter(FamilyHealthMetric.day >= since)
        .order_by(FamilyHealthMetric.start_time)
        .all()
    )
    out: Dict[str, List[Dict]] = defaultdict(list)
    for m in rows:
        out[m.kind].append(_out(m))
    for kind in POINT:
        if not out.get(kind):
            latest = (
                query.filter(FamilyHealthMetric.kind == kind)
                .order_by(FamilyHealthMetric.start_time.desc())
                .first()
            )
            if latest:
                out[kind].append(_out(latest))
    last = (
        query.order_by(FamilyHealthMetric.updated_at.desc()).first()
    )
    return {
        "since": since.isoformat(),
        "units": UNITS,
        "kinds": out,
        "last_import": last.updated_at.isoformat() if last else None,
    }


def _out(m: FamilyHealthMetric) -> Dict:
    return {
        "day": m.day.isoformat(),
        "start": m.start_time.isoformat(),
        "end": m.end_time.isoformat() if m.end_time else None,
        "value": m.value,
        "details": m.details,
    }
