"""FAMILY: correlation maths for the Patterns view."""

from datetime import date, timedelta

from app.family.correlations import MIN_DAYS, find_links, pair, spearman, strength

D0 = date(2026, 1, 1)


def _days(values, start=0):
    return {D0 + timedelta(days=start + i): float(v) for i, v in enumerate(values)}


def test_spearman_basics():
    assert spearman([1, 2, 3, 4], [10, 20, 30, 40]) == 1.0
    assert spearman([1, 2, 3, 4], [4, 3, 2, 1]) == -1.0
    assert spearman([1, 1, 1], [1, 2, 3]) is None  # no spread
    assert abs(spearman([1, 2, 2, 3], [1, 2, 3, 4]) - 0.9487) < 1e-3  # ties


def test_strength_words():
    assert (strength(0.7), strength(-0.45), strength(0.3)) == ("strong", "moderate", "weak")


def test_pair_with_lag():
    out = _days([5, 6, 7], start=1)
    drv = _days([1, 2, 3])
    xs, ys = pair(out, drv, lag=1)
    assert xs == [1, 2, 3] and ys == [5, 6, 7]


def test_finds_sleep_symptom_link_and_ignores_noise():
    n = 20
    sleep = _days([5 + (i % 5) for i in range(n)])
    symptoms = _days([9 - (5 + (i % 5)) for i in range(n)])
    noise = _days([(i * 7) % 3 for i in range(n)])
    found = find_links({"sleep": sleep, "symptoms": symptoms, "steps": noise}, {})
    top = found[0]
    assert (top["outcome"], top["driver"], top["direction"]) == ("symptoms", "sleep", "down")
    assert top["strength"] == "strong" and top["days"] >= MIN_DAYS
    assert not any(f["driver"] == "steps" and f["outcome"] == "symptoms" for f in found)


def test_too_few_days_shows_nothing():
    assert find_links({"sleep": _days([1, 2, 3]), "symptoms": _days([3, 2, 1])}, {}) == []


def test_medicine_on_off_means():
    n = 20
    on = _days([1 if i >= 10 else 0 for i in range(n)])
    bp = _days([125 + (i % 3) if i >= 10 else 138 + (i % 3) for i in range(n)])
    found = find_links({"systolic": bp}, {"Amlodipine": on})
    f = found[0]
    assert f["kind"] == "medicine" and f["driver"] == "Amlodipine"
    assert f["on_mean"] < f["off_mean"] and f["direction"] == "down"


def test_endpoint_end_to_end(client, user_token_headers, test_patient, db_session):
    """Sleep from Health Connect and logged symptoms come back as one link."""
    from datetime import datetime

    from app.family.metric_models import FamilyHealthMetric
    from app.models.clinical import Symptom, SymptomOccurrence

    today = date.today()
    symptom = Symptom(
        patient_id=test_patient.id, symptom_name="Headache", first_occurrence_date=today - timedelta(days=30)
    )
    db_session.add(symptom)
    db_session.flush()
    for i in range(20):
        day = today - timedelta(days=i)
        hours = 5 + (i % 4)
        db_session.add(
            FamilyHealthMetric(
                patient_id=test_patient.id, kind="sleep", day=day,
                start_time=datetime.combine(day, datetime.min.time()), value=hours * 60, unit="min",
            )
        )
        if hours < 7:
            db_session.add(
                SymptomOccurrence(
                    symptom_id=symptom.id, occurrence_date=day,
                    severity="severe" if hours == 5 else "mild",
                )
            )
    db_session.commit()
    r = client.get(f"/api/v1/family/correlations/{test_patient.id}?days=30", headers=user_token_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["tracked"]["sleep"] == 20
    top = body["findings"][0]
    assert (top["outcome"], top["driver"], top["direction"]) == ("symptoms", "sleep", "down")


def test_endpoint_other_person_refused(client, admin_token_headers, test_patient):
    r = client.get(f"/api/v1/family/correlations/{test_patient.id}", headers=admin_token_headers)
    assert r.status_code in (403, 404)
