"""FAMILY: one-tap doctor visit summary PDF. All records here are made up."""

from datetime import date, datetime, timedelta

from app.family import doctor_visit
from app.models.clinical import Allergy, Condition, Medication, Vitals
from app.models.labs import LabResult

URL = "/api/v1/family/doctor-visit"
TODAY = date.today()


def _seed(db, patient_id):
    old = TODAY - timedelta(days=400)
    recent = TODAY - timedelta(days=30)
    db.add_all(
        [
            Medication(patient_id=patient_id, medication_name="Metformin", status="active"),
            Medication(patient_id=patient_id, medication_name="Old antibiotic", status="completed"),
            Medication(
                patient_id=patient_id,
                medication_name="No status, ended",
                effective_period_end=TODAY - timedelta(days=5),
            ),
            Medication(patient_id=patient_id, medication_name="No status, ongoing"),
            Allergy(patient_id=patient_id, allergen="Penicillin", severity="severe", reaction="Rash", status="active"),
            Allergy(patient_id=patient_id, allergen="Dust", severity="mild", reaction="Sneezing", status="resolved"),
            Condition(patient_id=patient_id, diagnosis="Type 2 diabetes", status="chronic"),
            Condition(patient_id=patient_id, diagnosis="Flu", status="resolved"),
            LabResult(patient_id=patient_id, test_name="HbA1c", status="completed", completed_date=recent),
            LabResult(patient_id=patient_id, test_name="Old CBC", status="completed", completed_date=old),
            LabResult(patient_id=patient_id, test_name="Cancelled", status="cancelled", completed_date=recent),
            Vitals(
                patient_id=patient_id,
                recorded_date=datetime.combine(recent, datetime.min.time()),
                systolic_bp=128,
                diastolic_bp=82,
                weight=170.0,
            ),
            Vitals(
                patient_id=patient_id,
                recorded_date=datetime.combine(TODAY - timedelta(days=10), datetime.min.time()),
                systolic_bp=124,
                diastolic_bp=80,
                weight=169.0,
            ),
            Vitals(
                patient_id=patient_id,
                recorded_date=datetime.combine(old, datetime.min.time()),
                blood_glucose=140.0,
            ),
        ]
    )
    db.commit()


def test_collect_picks_current_and_recent(db_session, test_patient):
    _seed(db_session, test_patient.id)
    found = doctor_visit.collect(db_session, test_patient.id, months=6)
    meds = {
        m.medication_name
        for m in db_session.query(Medication).filter(Medication.id.in_(found["medications"]))
    }
    assert meds == {"Metformin", "No status, ongoing"}
    assert len(found["allergies"]) == 1
    assert len(found["conditions"]) == 1
    labs = {l.test_name for l in db_session.query(LabResult).filter(LabResult.id.in_(found["lab_results"]))}
    assert labs == {"HbA1c"}
    # glucose only has a reading from over a year ago
    assert found["vitals"] == ["blood_pressure", "weight"]


def test_longer_period_brings_older_readings(db_session, test_patient):
    _seed(db_session, test_patient.id)
    found = doctor_visit.collect(db_session, test_patient.id, months=24)
    assert "blood_glucose" in found["vitals"]
    assert len(found["lab_results"]) == 2


def test_build_request_respects_include(db_session, test_patient):
    _seed(db_session, test_patient.id)
    found = doctor_visit.collect(db_session, test_patient.id, months=6)
    req = doctor_visit.build_request(found, ["medications", "vitals"], "Visit")
    assert [g.category for g in req.selected_records] == ["medications"]
    assert [c.vital_type for c in req.trend_charts.vital_charts] == ["blood_pressure", "weight"]
    assert req.trend_charts.vital_charts[0].date_from == found["since"]
    assert req.report_title == "Visit"


def test_summary_counts(client, user_token_headers, test_patient, db_session):
    _seed(db_session, test_patient.id)
    r = client.get(f"{URL}/summary?months=6", headers=user_token_headers)
    assert r.status_code == 200
    counts = r.json()["counts"]
    assert counts == {
        "medications": 2,
        "allergies": 1,
        "conditions": 1,
        "lab_results": 1,
        "vitals": ["blood_pressure", "weight"],
    }


def test_report_is_a_pdf(client, user_token_headers, test_patient, db_session):
    _seed(db_session, test_patient.id)
    r = client.post(f"{URL}/report", headers=user_token_headers, json={"months": 6})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF")
    assert "doctor-visit-" in r.headers["content-disposition"]


def test_report_with_nothing_is_204(client, user_token_headers, test_patient):
    r = client.post(f"{URL}/report", headers=user_token_headers, json={"months": 3})
    assert r.status_code == 204


def test_report_rejects_unknown_section(client, user_token_headers, test_patient):
    r = client.post(f"{URL}/report", headers=user_token_headers, json={"include": ["secrets"]})
    assert r.status_code == 422


def test_months_bounds(client, user_token_headers, test_patient):
    assert client.get(f"{URL}/summary?months=0", headers=user_token_headers).status_code == 422
    assert client.post(f"{URL}/report", headers=user_token_headers, json={"months": 99}).status_code == 422


def test_needs_sign_in(client):
    assert client.get(f"{URL}/summary").status_code in (401, 403)
