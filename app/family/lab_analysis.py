"""FAMILY: the app reads the lab results for you.

Plain facts (no medical advice) that the screens turn into sentences in the
reader's language:

- report_summary(): for one report, which results are outside the lab's own
  range, and which qualitative results came back positive;
- trends(): each test over time across all reports and labs (units
  converted where needed), with the latest value, the change since the one
  before, and whether it just went out of range, came back into range, or
  stayed out;
- overview(): counts and lists for the whole person.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Dict, Iterable, List, Optional

from app.family.lab_names import norm_unit, to_unit

POSITIVE = {"positive", "detected", "reactive", "present"}
STEADY_PCT = 5.0


def status_of(
    value: Optional[float],
    ref_min: Optional[float],
    ref_max: Optional[float],
    given: Optional[str] = None,
    qualitative: Optional[str] = None,
) -> Optional[str]:
    if qualitative:
        q = qualitative.strip().lower()
        if q in POSITIVE:
            return "abnormal"
        if q in {"negative", "undetected", "not detected", "non reactive", "nil", "absent"}:
            return "normal"
    if value is not None:
        if ref_min is not None and value < ref_min:
            return "low"
        if ref_max is not None and value > ref_max:
            return "high"
        if ref_min is not None or ref_max is not None:
            return "normal"
    given = (given or "").lower() or None
    return given if given in {"normal", "high", "low", "abnormal", "critical"} else None


def _out(status: Optional[str]) -> bool:
    return status in {"high", "low", "abnormal", "critical"}


def report_summary(points: Iterable[Dict]) -> Dict:
    """points: dicts with name, value, text, unit, ref_min, ref_max,
    ref_text, status."""
    points = list(points)
    flagged = []
    for p in points:
        status = status_of(
            p.get("value"), p.get("ref_min"), p.get("ref_max"), p.get("status"), p.get("text")
        )
        if _out(status):
            flagged.append(
                {
                    "name": p.get("name"),
                    "value": p.get("value"),
                    "text": p.get("text"),
                    "unit": p.get("unit"),
                    "status": status,
                    "ref_min": p.get("ref_min"),
                    "ref_max": p.get("ref_max"),
                    "ref_text": p.get("ref_text"),
                }
            )
    return {
        "test_count": len(points),
        "out_of_range_count": len(flagged),
        "normal_count": len(points) - len(flagged),
        "out_of_range": flagged,
    }


def _as_date(value) -> Optional[date]:
    if value is None or isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def trends(points: Iterable[Dict]) -> List[Dict]:
    """points: dicts with key, name, date, value, text, unit, ref_min,
    ref_max, status, category, lab_result_id. One entry per test, newest
    first by latest date."""
    by_key: Dict[str, List[Dict]] = defaultdict(list)
    for p in points:
        if not p.get("key") or _as_date(p.get("date")) is None:
            continue
        by_key[p["key"]].append(p)

    out = []
    for key, items in by_key.items():
        items.sort(key=lambda p: (_as_date(p["date"]), p.get("lab_result_id") or 0))
        latest = items[-1]
        unit = norm_unit(latest.get("unit"))
        series = []
        for p in items:
            status = status_of(
                p.get("value"), p.get("ref_min"), p.get("ref_max"), p.get("status"), p.get("text")
            )
            value = p.get("value")
            ref_min, ref_max = p.get("ref_min"), p.get("ref_max")
            if value is not None and norm_unit(p.get("unit")) != unit:
                converted = to_unit(value, p.get("unit") or "", unit, key)
                if converted is None:
                    continue  # a unit we cannot compare; keep it out of the line
                factor = converted / value if value else None
                value = converted
                if factor:
                    ref_min = ref_min * factor if ref_min is not None else None
                    ref_max = ref_max * factor if ref_max is not None else None
            series.append(
                {
                    "date": _as_date(p["date"]).isoformat(),
                    "value": round(value, 4) if isinstance(value, float) else value,
                    "text": p.get("text"),
                    "status": status,
                    "ref_min": ref_min,
                    "ref_max": ref_max,
                    "lab_result_id": p.get("lab_result_id"),
                }
            )
        if not series:
            continue
        last = series[-1]
        prev = series[-2] if len(series) > 1 else None
        change = change_pct = None
        direction = None
        if prev and last["value"] is not None and prev["value"] is not None:
            change = last["value"] - prev["value"]
            if prev["value"]:
                change_pct = round(change / abs(prev["value"]) * 100, 1)
            if change_pct is not None and abs(change_pct) < STEADY_PCT:
                direction = "steady"
            else:
                direction = "up" if change > 0 else "down" if change < 0 else "steady"
        times_out = sum(1 for s in series if _out(s["status"]))
        if prev is None:
            note = "out_of_range" if _out(last["status"]) else ("in_range" if last["status"] else None)
        elif _out(last["status"]) and not _out(prev["status"]):
            note = "newly_out_of_range"
        elif not _out(last["status"]) and _out(prev["status"]):
            note = "back_in_range"
        elif _out(last["status"]):
            note = "still_out_of_range"
        else:
            note = "in_range" if last["status"] else None
        out.append(
            {
                "key": key,
                "name": latest.get("display_name") or key,
                "category": latest.get("category"),
                "unit": unit,
                "points": series,
                "latest": last,
                "previous": prev,
                "change": round(change, 4) if change is not None else None,
                "change_pct": change_pct,
                "direction": direction,
                "times_out_of_range": times_out,
                "count": len(series),
                "note": note,
            }
        )
    out.sort(key=lambda t: (t["latest"]["date"], t["name"]), reverse=True)
    return out


def overview(test_trends: List[Dict]) -> Dict:
    def names(note):
        return [t["key"] for t in test_trends if t["note"] == note]

    out_now = [t["key"] for t in test_trends if _out(t["latest"]["status"])]
    dates = sorted({p["date"] for t in test_trends for p in t["points"]})
    return {
        "test_count": len(test_trends),
        "report_dates": dates,
        "first_date": dates[0] if dates else None,
        "last_date": dates[-1] if dates else None,
        "out_of_range_now": out_now,
        "newly_out_of_range": names("newly_out_of_range"),
        "back_in_range": names("back_in_range"),
        "still_out_of_range": names("still_out_of_range"),
        "repeatedly_out_of_range": [
            t["key"] for t in test_trends if t["times_out_of_range"] >= 2
        ],
        "tracked_over_time": [t["key"] for t in test_trends if t["count"] >= 2],
    }
