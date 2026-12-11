"""FAMILY: "what moves with what" for one person (idea 9, Bearable-style).

Builds one value per day for each thing we track, then pairs a few outcomes
(symptoms, pain, blood pressure, glucose, weight, sleep) with possible drivers
(sleep, steps, exercise, resting heart rate, each medicine taken or not) on
the same day and with the driver one day earlier. Spearman's rank correlation
is used, since daily health data is skewed and has outliers.

Only links with enough paired days and at least a moderate strength are
returned, strongest first. These are patterns, not causes; the UI says so.

GET /family/correlations/{patient_id}?days=90
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, timedelta
from typing import Dict, Iterable, List, Optional, Tuple

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api import deps
from app.family.metric_models import FamilyHealthMetric
from app.models.clinical import Medication, Symptom, SymptomOccurrence, Vitals
from app.models.user import User

router = APIRouter()

Series = Dict[date, float]

MIN_DAYS = 10  # paired days needed before a link is shown
MIN_GROUP = 4  # days on and off a medicine needed for a medicine link
MIN_RHO = 0.3  # weaker links are noise at these sample sizes
MAX_FINDINGS = 12

SEVERITY_SCORE = {"mild": 1, "moderate": 2, "severe": 3, "critical": 4}

# what we explain, and what may explain it
OUTCOMES = ("symptoms", "pain", "systolic", "glucose", "weight", "sleep")
DRIVERS = ("sleep", "steps", "exercise", "resting_heart_rate", "hrv")
UNITS = {
    "symptoms": "severity",
    "pain": "0-10",
    "systolic": "mmHg",
    "glucose": "mg/dL",
    "weight": "kg",
    "sleep": "h",
    "steps": "steps",
    "exercise": "min",
    "resting_heart_rate": "bpm",
    "hrv": "ms",
}


# ---------- maths ----------


def _ranks(values: List[float]) -> List[float]:
    """1-based ranks, ties get their average rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            ranks[order[k]] = avg
        i = j + 1
    return ranks


def pearson(x: List[float], y: List[float]) -> Optional[float]:
    n = len(x)
    if n < 2:
        return None
    mx, my = sum(x) / n, sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    if sxx == 0 or syy == 0:
        return None
    return sxy / math.sqrt(sxx * syy)


def spearman(x: List[float], y: List[float]) -> Optional[float]:
    return pearson(_ranks(x), _ranks(y))


def strength(rho: float) -> str:
    a = abs(rho)
    return "strong" if a >= 0.6 else "moderate" if a >= 0.4 else "weak"


def pair(outcome: Series, driver: Series, lag: int = 0) -> Tuple[List[float], List[float]]:
    """Values on days both have; lag=1 pairs the outcome with the driver the day before."""
    xs, ys = [], []
    for day, value in sorted(outcome.items()):
        d = day - timedelta(days=lag)
        if d in driver:
            xs.append(driver[d])
            ys.append(value)
    return xs, ys


def find_links(
    series: Dict[str, Series], medicines: Dict[str, Series]
) -> List[Dict]:
    """Every outcome x driver link that clears the bars, strongest first."""
    found: List[Dict] = []
    for outcome in OUTCOMES:
        out = series.get(outcome)
        if not out:
            continue
        for driver in DRIVERS:
            if driver == outcome or not series.get(driver):
                continue
            for lag in (0, 1):
                xs, ys = pair(out, series[driver], lag)
                if len(xs) < MIN_DAYS:
                    continue
                rho = spearman(xs, ys)
                if rho is None or abs(rho) < MIN_RHO:
                    continue
                found.append(
                    {
                        "outcome": outcome,
                        "driver": driver,
                        "kind": "metric",
                        "lag_days": lag,
                        "rho": round(rho, 2),
                        "strength": strength(rho),
                        "direction": "up" if rho > 0 else "down",
                        "days": len(xs),
                        "points": [[round(a, 2), round(b, 2)] for a, b in zip(xs, ys)][-120:],
                    }
                )
        for name, taken in medicines.items():
            xs, ys = pair(out, taken, 0)
            on = [b for a, b in zip(xs, ys) if a]
            off = [b for a, b in zip(xs, ys) if not a]
            if len(on) < MIN_GROUP or len(off) < MIN_GROUP:
                continue
            rho = spearman(xs, ys)
            if rho is None or abs(rho) < MIN_RHO:
                continue
            found.append(
                {
                    "outcome": outcome,
                    "driver": name,
                    "kind": "medicine",
                    "lag_days": 0,
                    "rho": round(rho, 2),
                    "strength": strength(rho),
                    "direction": "up" if rho > 0 else "down",
                    "days": len(xs),
                    "on_mean": round(sum(on) / len(on), 2),
                    "off_mean": round(sum(off) / len(off), 2),
                }
            )
    # one entry per outcome/driver: keep the stronger lag
    best: Dict[Tuple[str, str], Dict] = {}
    for f in found:
        key = (f["outcome"], f["driver"])
        if key not in best or abs(f["rho"]) > abs(best[key]["rho"]):
            best[key] = f
    return sorted(best.values(), key=lambda f: -abs(f["rho"]))[:MAX_FINDINGS]


# ---------- data ----------


def _mean_by_day(pairs: Iterable[Tuple[date, Optional[float]]]) -> Series:
    sums: Dict[date, List[float]] = defaultdict(list)
    for day, value in pairs:
        if value is not None:
            sums[day].append(float(value))
    return {d: sum(v) / len(v) for d, v in sums.items()}


def build_series(db: Session, patient_id: int, since: date, until: date) -> Tuple[Dict[str, Series], Dict[str, Series]]:
    series: Dict[str, Series] = {}

    rows = (
        db.query(FamilyHealthMetric.kind, FamilyHealthMetric.day, FamilyHealthMetric.value)
        .filter(
            FamilyHealthMetric.patient_id == patient_id,
            FamilyHealthMetric.day >= since,
            FamilyHealthMetric.kind.in_(("sleep", "steps", "exercise", "resting_heart_rate", "hrv")),
        )
        .all()
    )
    by_kind: Dict[str, Dict[date, float]] = defaultdict(lambda: defaultdict(float))
    for kind, day, value in rows:
        if kind in ("sleep", "exercise"):  # sessions add up over the day
            by_kind[kind][day] += value
        else:
            by_kind[kind][day] = value
    for kind, days in by_kind.items():
        series[kind] = {d: (v / 60 if kind == "sleep" else v) for d, v in days.items()}

    vitals = (
        db.query(Vitals.recorded_date, Vitals.systolic_bp, Vitals.blood_glucose, Vitals.weight, Vitals.pain_scale)
        .filter(Vitals.patient_id == patient_id, Vitals.recorded_date >= since)
        .all()
    )
    series["systolic"] = _mean_by_day((v[0].date(), v[1]) for v in vitals)
    series["glucose"] = _mean_by_day((v[0].date(), v[2]) for v in vitals)
    # stored in lbs; shown in kg
    series["weight"] = _mean_by_day((v[0].date(), v[3] * 0.45359237 if v[3] else None) for v in vitals)

    occurrences = (
        db.query(SymptomOccurrence.occurrence_date, SymptomOccurrence.severity, SymptomOccurrence.pain_scale)
        .join(Symptom, Symptom.id == SymptomOccurrence.symptom_id)
        .filter(Symptom.patient_id == patient_id, SymptomOccurrence.occurrence_date >= since)
        .all()
    )
    pain = _mean_by_day((o[0], o[2]) for o in occurrences)
    for day, value in _mean_by_day((v[0].date(), v[4]) for v in vitals).items():
        pain.setdefault(day, value)
    series["pain"] = pain
    if occurrences:
        # a symptom-free day counts as 0, but only on days something else was logged
        severity: Series = {}
        for day, sev, _ in occurrences:
            severity[day] = severity.get(day, 0) + SEVERITY_SCORE.get((sev or "").lower(), 1)
        logged = set().union(*(s.keys() for s in series.values()))
        for day in logged:
            severity.setdefault(day, 0.0)
        series["symptoms"] = severity

    series = {k: v for k, v in series.items() if v}
    days = sorted(set().union(*(s.keys() for s in series.values()))) if series else []

    medicines: Dict[str, Series] = {}
    meds = (
        db.query(Medication.medication_name, Medication.effective_period_start, Medication.effective_period_end)
        .filter(Medication.patient_id == patient_id, Medication.effective_period_start.isnot(None))
        .all()
    )
    for name, start, end in meds:
        taken = {d: 1.0 if start <= d <= (end or until) else 0.0 for d in days}
        if any(taken.values()) and not all(taken.values()):
            medicines[name] = taken
    return series, medicines


@router.get("/{patient_id}")
def get_correlations(
    patient_id: int,
    days: int = Query(90, ge=14, le=730),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Links between what a person tracks, strongest first."""
    deps.verify_patient_access(patient_id, db, current_user, required_permission="view")
    until = date.today()
    since = until - timedelta(days=days - 1)
    series, medicines = build_series(db, patient_id, since, until)
    return {
        "since": since.isoformat(),
        "days": days,
        "units": UNITS,
        "tracked": {k: len(v) for k, v in series.items()},
        "min_days": MIN_DAYS,
        "findings": find_links(series, medicines),
    }
