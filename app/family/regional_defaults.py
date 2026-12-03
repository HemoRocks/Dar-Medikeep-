"""FAMILY: regional defaults for new users (UAE by default).

Upstream creates every user's preferences as imperial units and US dates
(month/day/year). This family edition is used in the UAE, so new preference
rows start as metric (kg, cm, °C) with day/month/year dates instead.

Only rows being inserted are touched: once a person changes a setting in
Settings, their choice is kept. Override with the FAMILY_UNIT_SYSTEM and
FAMILY_DATE_FORMAT environment variables.
"""

import os

from sqlalchemy import event

from app.models.user import UserPreferences

UPSTREAM_UNIT_SYSTEM = "imperial"
UPSTREAM_DATE_FORMAT = "mdy"

DEFAULT_UNIT_SYSTEM = os.getenv("FAMILY_UNIT_SYSTEM", "metric")
DEFAULT_DATE_FORMAT = os.getenv("FAMILY_DATE_FORMAT", "dmy")


def apply_regional_defaults(prefs: UserPreferences) -> None:
    if prefs.unit_system in (None, UPSTREAM_UNIT_SYSTEM):
        prefs.unit_system = DEFAULT_UNIT_SYSTEM
    if prefs.date_format in (None, UPSTREAM_DATE_FORMAT):
        prefs.date_format = DEFAULT_DATE_FORMAT


@event.listens_for(UserPreferences, "before_insert")
def _new_preferences(_mapper, _connection, target: UserPreferences) -> None:
    apply_regional_defaults(target)
