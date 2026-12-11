"""FAMILY: lab Observation and Immunization FHIR mappers."""

from datetime import date

from app.family.fhir_mappers import (
    NOT_LAB,
    ImmunizationMapper,
    LabObservationMapper,
)
from app.services.importers.mappers import resource_mapper_registry
from app.services.importers.mappers.base_mapper import MappedRecord, Skipped
from app.schemas.immunization import ImmunizationCreate
from app.schemas.lab_result import LabResultCreate

BUNDLE = {"resourceType": "Bundle", "entry": []}
LAB = {"coding": [{"system": "http://terminology.hl7.org/CodeSystem/observation-category", "code": "laboratory"}]}


def _obs(**over):
    r = {
        "resourceType": "Observation",
        "id": "o1",
        "status": "final",
        "category": [LAB],
        "code": {"coding": [{"system": "http://loinc.org", "code": "4548-4", "display": "Hemoglobin A1c"}]},
        "effectiveDateTime": "2025-03-04T08:00:00+04:00",
        "valueQuantity": {"value": 6.1, "unit": "%"},
        "referenceRange": [{"low": {"value": 4.0}, "high": {"value": 5.6}}],
    }
    r.update(over)
    return r


def test_registered():
    assert isinstance(resource_mapper_registry.get_mapper("Observation"), LabObservationMapper)
    assert isinstance(resource_mapper_registry.get_mapper("Immunization"), ImmunizationMapper)


def test_lab_value_range_and_flag():
    m = LabObservationMapper().map(_obs(), BUNDLE)
    assert isinstance(m, MappedRecord)
    d = m.data
    assert d["test_name"] == "Hemoglobin A1c"
    assert d["test_code"] == "4548-4"
    assert d["completed_date"] == date(2025, 3, 4)
    assert (d["value"], d["unit"], d["ref_range_min"], d["ref_range_max"]) == (6.1, "%", 4.0, 5.6)
    assert d["labs_result"] == "high"
    assert d["status"] == "completed"
    LabResultCreate.model_validate({**d, "patient_id": 1})


def test_lab_interpretation_code_wins():
    interp = [{"coding": [{"code": "LL"}]}]
    assert LabObservationMapper().map(_obs(interpretation=interp), BUNDLE).data["labs_result"] == "critical"


def test_lab_text_value_goes_to_notes():
    r = _obs(valueString="Negative")
    del r["valueQuantity"]
    m = LabObservationMapper().map(r, BUNDLE)
    assert m.data["value"] is None and "Negative" in m.data["notes"]


def test_vital_sign_skipped_and_error_dropped():
    vs = _obs(category=[{"coding": [{"code": "vital-signs"}]}])
    assert LabObservationMapper().map(vs, BUNDLE) == Skipped(NOT_LAB)
    assert LabObservationMapper().map(_obs(status="entered-in-error"), BUNDLE) is None


def test_reimport_hash_stable():
    mapper = LabObservationMapper()
    a = mapper.map(_obs(), BUNDLE)
    b = mapper.map(_obs(id="other"), BUNDLE)
    assert a.hash_parts == b.hash_parts


def _imm(**over):
    r = {
        "resourceType": "Immunization",
        "id": "i1",
        "status": "completed",
        "vaccineCode": {"coding": [{"system": "http://hl7.org/fhir/sid/cvx", "code": "208", "display": "COVID-19 mRNA"}]},
        "occurrenceDateTime": "2021-05-01",
        "lotNumber": "EW0182",
        "manufacturer": {"display": "Pfizer"},
        "protocolApplied": [{"doseNumberPositiveInt": 2}],
    }
    r.update(over)
    return r


def test_immunization():
    m = ImmunizationMapper().map(_imm(), BUNDLE)
    d = m.data
    assert d["vaccine_name"] == "COVID-19 mRNA"
    assert d["date_administered"] == date(2021, 5, 1)
    assert d["dose_number"] == 2 and d["lot_number"] == "EW0182" and d["manufacturer"] == "Pfizer"
    assert m.source_codes == {"cvx": "208"}
    ImmunizationCreate.model_validate({**d, "patient_id": 1})


def test_immunization_not_done_or_undated():
    assert ImmunizationMapper().map(_imm(status="not-done"), BUNDLE) is None
    assert ImmunizationMapper().map(_imm(occurrenceDateTime=None), BUNDLE) is None


def test_only_lab_observations_are_accepted():
    mapper = LabObservationMapper()
    assert mapper.accepts(_obs())
    assert not mapper.accepts(_obs(category=[{"coding": [{"code": "vital-signs"}]}]))


def test_import_lab_and_vaccine_rows(client, db_session, user_token_headers, test_patient):
    """A portal bundle's lab result and vaccine are written; a vital sign is listed as unsupported."""
    import io
    import json

    from app.models.clinical import Immunization
    from app.models.labs import LabResult

    ref = {"reference": f"Patient/p1"}
    bundle = {
        "resourceType": "Bundle",
        "type": "collection",
        "entry": [
            {"resource": {"resourceType": "Patient", "id": "p1"}},
            {"resource": {**_obs(), "subject": ref}},
            {"resource": {**_obs(id="v1", category=[{"coding": [{"code": "vital-signs"}]}]), "subject": ref}},
            {"resource": {**_imm(), "patient": ref}},
        ],
    }
    url = f"/api/v1/health-records/patient/{test_patient.id}/import/execute"
    files = {"file": ("b.json", io.BytesIO(json.dumps(bundle).encode()), "application/json")}
    r = client.post(url, files=files, headers=user_token_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["counts"]["lab_result"]["created"] == 1
    assert body["counts"]["immunization"]["created"] == 1
    assert body["unsupported"] == {"Observation": 1}
    lab = db_session.query(LabResult).filter_by(patient_id=test_patient.id).one()
    assert lab.value == 6.1 and lab.labs_result == "high"
    assert db_session.query(Immunization).filter_by(patient_id=test_patient.id).count() == 1
    files = {"file": ("b.json", io.BytesIO(json.dumps(bundle).encode()), "application/json")}
    again = client.post(url, files=files, headers=user_token_headers).json()
    assert again["counts"]["lab_result"]["skipped_duplicate"] == 1
