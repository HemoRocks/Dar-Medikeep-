"""Estimate how much of a medication is left and when it runs out.

Mirrored by frontend/src/utils/medicationSupply.js for the "N days left" badge;
keep the two in sync.

The user records how many units they had on ``supply_counted_on``. Daily use is
``doses_per_day`` when set, otherwise the number of reminder times scaled by the
share of weekdays the reminders are active on. Without a known daily use there
is no estimate.
"""

import math
from datetime import date, timedelta
from typing import NamedTuple, Optional, Sequence

DEFAULT_REFILL_ALERT_DAYS = 7


class SupplyEstimate(NamedTuple):
    remaining: float
    days_left: int
    runs_out_on: date


def daily_use(
    doses_per_day: Optional[float],
    reminder_times: Optional[Sequence[str]] = None,
    reminder_days: Optional[Sequence[int]] = None,
) -> Optional[float]:
    if doses_per_day is not None and doses_per_day > 0:
        return float(doses_per_day)
    times = len(reminder_times or [])
    if not times:
        return None
    active_days = len(reminder_days) if reminder_days else 7
    return times * active_days / 7


def estimate_supply(
    on_hand: Optional[float],
    counted_on: Optional[date],
    per_day: Optional[float],
    today: date,
) -> Optional[SupplyEstimate]:
    if on_hand is None or counted_on is None or not per_day or per_day <= 0:
        return None
    elapsed = max((today - counted_on).days, 0)
    remaining = max(on_hand - per_day * elapsed, 0.0)
    days_left = math.floor(remaining / per_day)
    return SupplyEstimate(remaining, days_left, today + timedelta(days=days_left))
