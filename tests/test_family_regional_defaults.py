"""FAMILY: new users start with metric units and day/month/year dates."""

from app.family.regional_defaults import apply_regional_defaults
from app.models.user import UserPreferences


def test_upstream_defaults_become_uae_defaults():
    prefs = UserPreferences(user_id=1, unit_system="imperial")
    apply_regional_defaults(prefs)
    assert prefs.unit_system == "metric"
    assert prefs.date_format == "dmy"


def test_other_choices_are_kept():
    prefs = UserPreferences(user_id=1, unit_system="metric", date_format="ymd")
    apply_regional_defaults(prefs)
    assert prefs.unit_system == "metric"
    assert prefs.date_format == "ymd"


def test_new_preferences_row_gets_uae_defaults(db_session, test_user):
    from app.crud.user_preferences import user_preferences

    db_session.query(UserPreferences).filter_by(user_id=test_user.id).delete()
    db_session.commit()
    prefs = user_preferences.get_or_create_by_user_id(db_session, user_id=test_user.id)
    assert prefs.unit_system == "metric"
    assert prefs.date_format == "dmy"
