"""FAMILY: Apple Health and Samsung Health exports into Vitals.

All readings here are made up.
"""

import io
import zipfile

import pytest

from app.family import health_import

APPLE_XML = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [
<!ELEMENT HealthData (ExportDate,Me,(Record|Correlation|Workout)*)>
]>
<HealthData locale="en_AE">
 <ExportDate value="2025-01-10 09:00:00 +0400"/>
 <Me HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"/>
 <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="kg" startDate="2025-01-05 07:00:00 +0400" endDate="2025-01-05 07:00:00 +0400" value="80"/>
 <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="kg" startDate="2025-01-05 21:00:00 +0400" endDate="2025-01-05 21:00:00 +0400" value="81"/>
 <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="Watch" unit="count/min" startDate="2025-01-05 10:00:00 +0400" endDate="2025-01-05 10:00:00 +0400" value="90"/>
 <Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" unit="count/min" startDate="2025-01-05 23:00:00 +0400" endDate="2025-01-05 23:00:00 +0400" value="58"/>
 <Record type="HKQuantityTypeIdentifierOxygenSaturation" sourceName="Watch" unit="%" startDate="2025-01-05 03:00:00 +0400" endDate="2025-01-05 03:00:00 +0400" value="0.96"/>
 <Record type="HKQuantityTypeIdentifierOxygenSaturation" sourceName="Watch" unit="%" startDate="2025-01-05 04:00:00 +0400" endDate="2025-01-05 04:00:00 +0400" value="0.98"/>
 <Record type="HKQuantityTypeIdentifierBodyTemperature" sourceName="Phone" unit="degC" startDate="2025-01-06 08:00:00 +0400" endDate="2025-01-06 08:00:00 +0400" value="37"/>
 <Record type="HKQuantityTypeIdentifierBloodGlucose" sourceName="Meter" unit="mmol&lt;180.1558800000541&gt;/L" startDate="2025-01-06 08:30:00 +0400" endDate="2025-01-06 08:30:00 +0400" value="5.5"/>
 <Correlation type="HKCorrelationTypeIdentifierBloodPressure" sourceName="Cuff" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 09:00:00 +0400">
  <Record type="HKQuantityTypeIdentifierBloodPressureSystolic" sourceName="Cuff" unit="mmHg" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 09:00:00 +0400" value="122"/>
  <Record type="HKQuantityTypeIdentifierBloodPressureDiastolic" sourceName="Cuff" unit="mmHg" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 09:00:00 +0400" value="78"/>
 </Correlation>
 <Record type="HKQuantityTypeIdentifierBloodPressureSystolic" sourceName="Cuff" unit="mmHg" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 09:00:00 +0400" value="122"/>
 <Record type="HKQuantityTypeIdentifierBloodPressureDiastolic" sourceName="Cuff" unit="mmHg" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 09:00:00 +0400" value="78"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Phone" unit="count" startDate="2025-01-06 09:00:00 +0400" endDate="2025-01-06 10:00:00 +0400" value="1200"/>
</HealthData>
"""

SAMSUNG_WEIGHT = """com.samsung.health.weight,6302012,3
start_time,height,weight,time_offset,deviceuuid,
2025-01-05 03:00:00.000,180,80.5,UTC+0400,abc,
"""

SAMSUNG_BP = """com.samsung.health.blood_pressure,6302012,3
com.samsung.health.blood_pressure.start_time,com.samsung.health.blood_pressure.systolic,com.samsung.health.blood_pressure.diastolic,com.samsung.health.blood_pressure.pulse,com.samsung.health.blood_pressure.time_offset,
2025-01-05 05:00:00.000,130,85,70,UTC+0400,
2025-01-05 06:00:00.000,999,85,70,UTC+0400,
"""

SAMSUNG_GLUCOSE = """com.samsung.health.blood_glucose,6302012,3
start_time,glucose,time_offset,
2025-01-05 04:00:00.000,6.0,UTC+0400,
"""


def _zip(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, text in files.items():
            archive.writestr(name, text)
    return buffer.getvalue()


def _by_kind(data):
    rows = {}
    for r in data.readings:
        for key in r.values:
            rows.setdefault(key, []).append(r)
    return rows


class TestApple:
    def test_export_zip(self):
        data = health_import.read_files(
            [("export.zip", _zip({"apple_health_export/export.xml": APPLE_XML}))]
        )
        assert data.source == health_import.APPLE
        rows = _by_kind(data)

        # one blood pressure reading, though Apple lists it twice
        [bp] = rows["systolic_bp"]
        assert (bp.values["systolic_bp"], bp.values["diastolic_bp"]) == (122, 78)

        [glucose] = rows["blood_glucose"]
        assert glucose.values["blood_glucose"] == pytest.approx(99.1, abs=0.1)

        # the day's last weight, in lbs
        [weight] = rows["weight"]
        assert weight.values["weight"] == pytest.approx(178.6, abs=0.1)
        # resting heart rate wins over the day's other readings
        assert weight.values["heart_rate"] == 58
        assert weight.values["oxygen_saturation"] == pytest.approx(97.0)

        [temp] = rows["temperature"]
        assert temp.values["temperature"] == pytest.approx(98.6)
        assert data.counts["blood_pressure"] == 1


class TestSamsung:
    def test_zipped_folder(self):
        data = health_import.read_files(
            [
                (
                    "samsung.zip",
                    _zip(
                        {
                            "samsunghealth_x/com.samsung.health.weight.20250110.csv": SAMSUNG_WEIGHT,
                            "samsunghealth_x/com.samsung.health.blood_pressure.20250110.csv": SAMSUNG_BP,
                            "samsunghealth_x/com.samsung.health.blood_glucose.20250110.csv": SAMSUNG_GLUCOSE,
                        }
                    ),
                )
            ]
        )
        assert data.source == health_import.SAMSUNG
        rows = _by_kind(data)
        # the second reading (999) is a typo and is left out
        [bp] = rows["systolic_bp"]
        assert bp.values == {"systolic_bp": 130, "diastolic_bp": 85, "heart_rate": 70}
        # UTC time moved to the phone's own clock
        assert bp.recorded.hour == 9
        [glucose] = rows["blood_glucose"]
        assert glucose.values["blood_glucose"] == pytest.approx(108.1, abs=0.1)
        [weight] = rows["weight"]
        assert weight.values["weight"] == pytest.approx(177.5, abs=0.1)
        assert weight.values["height"] == pytest.approx(70.9, abs=0.1)

    def test_single_csv(self):
        data = health_import.read_files(
            [("com.samsung.health.blood_glucose.20250110.csv", SAMSUNG_GLUCOSE.encode())]
        )
        assert data.counts == {"blood_glucose": 1}

    def test_not_an_export(self):
        with pytest.raises(health_import.NotAHealthExport):
            health_import.read_files([("notes.csv", b"a,b\n1,2\n")])


class TestEndpoints:
    def _read(self, client, headers, patient_id, name, data):
        return client.post(
            "/api/v1/family/health-import/read",
            headers=headers,
            files=[("files", (name, data, "application/zip"))],
            data={"patient_id": str(patient_id)},
        )

    def test_read_then_save_skips_what_is_saved(self, client, user_token_headers, test_patient):
        export = _zip({"apple_health_export/export.xml": APPLE_XML})
        r = self._read(client, user_token_headers, test_patient.id, "export.zip", export)
        assert r.status_code == 200, r.text
        found = r.json()
        assert found["source"] == "apple_health"
        assert found["new_count"] == found["total"] == 4

        s = client.post(
            "/api/v1/family/health-import/save",
            headers=user_token_headers,
            json={"token": found["token"], "patient_id": test_patient.id},
        )
        assert s.status_code == 201, s.text
        assert s.json()["saved"] == 4

        vitals = client.get(
            f"/api/v1/vitals/?patient_id={test_patient.id}", headers=user_token_headers
        ).json()
        assert any(v.get("systolic_bp") == 122 for v in vitals)

        again = self._read(client, user_token_headers, test_patient.id, "export.zip", export)
        assert again.json()["duplicate_count"] == 4
        assert again.json()["new_count"] == 0

    def test_only_chosen_kinds(self, client, user_token_headers, test_patient):
        export = _zip({"apple_health_export/export.xml": APPLE_XML})
        found = self._read(client, user_token_headers, test_patient.id, "export.zip", export).json()
        s = client.post(
            "/api/v1/family/health-import/save",
            headers=user_token_headers,
            json={"token": found["token"], "patient_id": test_patient.id, "kinds": ["blood_pressure"]},
        )
        assert s.json()["saved"] == 1

    def test_token_is_for_one_person(self, client, user_token_headers, admin_token_headers, test_patient):
        export = _zip({"apple_health_export/export.xml": APPLE_XML})
        found = self._read(client, user_token_headers, test_patient.id, "export.zip", export).json()
        s = client.post(
            "/api/v1/family/health-import/save",
            headers=admin_token_headers,
            json={"token": found["token"], "patient_id": test_patient.id},
        )
        assert s.status_code in (403, 404, 410)

    def test_not_an_export(self, client, user_token_headers, test_patient):
        r = self._read(client, user_token_headers, test_patient.id, "x.csv", b"a,b\n1,2\n")
        assert r.status_code == 400

    def test_share_target_fallback(self, client):
        r = client.post("/share-target", follow_redirects=False)
        assert r.status_code == 303
        assert r.headers["location"] == "/lab-results/import"


CONNECT_RECORDS = [
    {"type": "weight", "time": "2026-11-30T07:00:00", "value": 80, "unit": "kg"},
    {"type": "weight", "time": "2026-11-30T21:00:00", "value": 81, "unit": "kg"},
    {"type": "blood_pressure", "time": "2026-11-30T09:00:00", "systolic": 124, "diastolic": 79, "device": "Omron"},
    {"type": "blood_glucose", "time": "2026-11-30T08:30:00", "value": 5.5, "unit": "mmol/L"},
    {"type": "heart_rate", "time": "2026-11-30T23:00:00", "value": 61, "resting": True},
    {"type": "temperature", "time": "2026-12-01T08:00:00", "value": 37, "unit": "degC"},
    {"type": "weight", "time": "bad", "value": 80},
]


class TestHealthConnect:
    def test_reads_records(self):
        data = health_import.read_connect_records(CONNECT_RECORDS)
        assert data.source == "health_connect"
        assert data.counts["blood_pressure"] == 1
        assert data.counts["blood_glucose"] == 1
        glucose = next(r for r in data.readings if "blood_glucose" in r.values)
        assert glucose.values["blood_glucose"] == pytest.approx(99.1, abs=0.1)
        day = next(r for r in data.readings if "weight" in r.values)
        assert day.values["weight"] == pytest.approx(178.6, abs=0.1)  # last of the day
        assert day.values["heart_rate"] == 61

    def test_save_twice_saves_once(self, client, user_token_headers, test_patient):
        body = {"patient_id": test_patient.id, "records": CONNECT_RECORDS}
        first = client.post("/api/v1/family/health-import/connect", headers=user_token_headers, json=body)
        assert first.status_code == 201, first.text
        assert first.json()["vitals_saved"] == 4  # bp, glucose, 30 Nov daily, 1 Dec daily
        assert first.json()["metrics"]["counts"] == {"resting_heart_rate": 1}
        again = client.post("/api/v1/family/health-import/connect", headers=user_token_headers, json=body)
        assert again.json()["saved"] == 0

        # a later sync on the same day adds no second weight for that day
        later = client.post(
            "/api/v1/family/health-import/connect",
            headers=user_token_headers,
            json={"patient_id": test_patient.id, "records": [
                {"type": "weight", "time": "2026-11-30T22:30:00", "value": 81.2, "unit": "kg"},
            ]},
        )
        assert later.json()["saved"] == 0

    def test_repeat_by_id_is_skipped(self, client, user_token_headers, test_patient):
        url = "/api/v1/family/health-import/connect"
        bp = {"type": "blood_pressure", "time": "2026-10-01T09:00:00", "systolic": 130,
              "diastolic": 85, "id": "bp-1", "version": 1000}
        first = client.post(url, headers=user_token_headers, json={"patient_id": test_patient.id, "records": [bp, bp]})
        assert first.json()["vitals_saved"] == 1
        assert first.json()["skipped"] == 1  # twice in one upload
        # same id, moved time, same version: skipped by id, not saved again
        again = client.post(url, headers=user_token_headers, json={
            "patient_id": test_patient.id, "records": [{**bp, "time": "2026-10-01T09:05:00"}]})
        assert again.json()["saved"] == 0

    def test_edited_record_replaces_its_row(self, client, user_token_headers, test_patient, db_session):
        from app.models.clinical import Vitals
        url = "/api/v1/family/health-import/connect"
        bp = {"type": "blood_pressure", "time": "2026-10-02T09:00:00", "systolic": 130,
              "diastolic": 85, "id": "bp-2", "version": 1000}
        client.post(url, headers=user_token_headers, json={"patient_id": test_patient.id, "records": [bp]})
        edited = {**bp, "systolic": 120, "version": 2000}
        r = client.post(url, headers=user_token_headers, json={"patient_id": test_patient.id, "records": [edited]})
        assert r.json()["vitals_saved"] == 1
        rows = db_session.query(Vitals).filter(
            Vitals.patient_id == test_patient.id, Vitals.systolic_bp.isnot(None)).all()
        assert [v.systolic_bp for v in rows if v.recorded_date.day == 2 and v.recorded_date.month == 10] == [120]

    def test_deleted_on_phone_is_removed(self, client, user_token_headers, test_patient, db_session):
        from app.family.metric_models import FamilyHealthConnectRecord, FamilyHealthMetric
        from app.models.clinical import Vitals
        url = "/api/v1/family/health-import/connect"
        records = [
            {"type": "blood_glucose", "time": "2026-10-03T08:00:00", "value": 6, "unit": "mmol/L", "id": "g-1", "version": 5},
            {"type": "sleep", "time": "2026-10-02T23:00:00", "end": "2026-10-03T07:00:00", "value": 450, "id": "s-1", "version": 5},
        ]
        client.post(url, headers=user_token_headers, json={"patient_id": test_patient.id, "records": records})
        assert db_session.query(FamilyHealthMetric).filter_by(patient_id=test_patient.id, kind="sleep").count() == 1
        r = client.post(url, headers=user_token_headers, json={
            "patient_id": test_patient.id, "records": [], "deleted": ["g-1", "s-1", "unknown"]})
        assert r.status_code == 201, r.text
        assert r.json()["deleted"] == 2
        db_session.expire_all()
        assert db_session.query(FamilyHealthMetric).filter_by(patient_id=test_patient.id, kind="sleep").count() == 0
        assert db_session.query(Vitals).filter(
            Vitals.patient_id == test_patient.id, Vitals.blood_glucose.isnot(None)).count() == 0
        assert db_session.query(FamilyHealthConnectRecord).filter_by(patient_id=test_patient.id).count() == 0

    def test_deletion_leaves_other_sources(self, client, user_token_headers, test_patient, db_session):
        from datetime import datetime
        from app.family.metric_models import FamilyHealthConnectRecord
        from app.models.clinical import Vitals
        when = datetime(2026, 10, 4, 8, 0)
        db_session.add(Vitals(patient_id=test_patient.id, recorded_date=when, blood_glucose=110, import_source="samsung"))
        db_session.add(FamilyHealthConnectRecord(patient_id=test_patient.id, record_id="g-2", kind="blood_glucose", recorded=when))
        db_session.commit()
        client.post("/api/v1/family/health-import/connect", headers=user_token_headers,
                    json={"patient_id": test_patient.id, "records": [], "deleted": ["g-2"]})
        db_session.expire_all()
        assert db_session.query(Vitals).filter(
            Vitals.patient_id == test_patient.id, Vitals.blood_glucose.isnot(None)).count() == 1

    def test_other_persons_record(self, client, admin_token_headers, test_patient):
        r = client.post(
            "/api/v1/family/health-import/connect",
            headers=admin_token_headers,
            json={"patient_id": test_patient.id, "records": CONNECT_RECORDS},
        )
        assert r.status_code in (403, 404)


# ---------- Beurer HealthManager Pro ----------

BEURER_CSV = (
    "\ufeffUser details\nGender Male\nFirst name Test\n\n\n"
    "Blood pressure\nDate;Time;Sys;Dia;Pulse;MAP;IHB;HSD\n"
    "25/12/2025;07:30;128;82;70;97.3;;\n"
    "03/01/2026;21:05;135;88;75;103.7;Yes;\n"
    "\nMAP = mean arterial pressure\n\n"
    "Whole day 00:00 - 23:59\n;Min;Max;Avg\nSys;128;135;131\n\n"
    "Weight\nDate;Time;Weight (kg);BMI\n"
    "26/12/2025;06:45;80.0;24.7\n"
)


class TestBeurer:
    def test_reads_blood_pressure_and_weight(self):
        data = health_import.read_files([("export.csv", BEURER_CSV.encode("utf-8"))])
        assert data.source == health_import.BEURER
        assert data.counts["blood_pressure"] == 2
        bp = [r for r in data.readings if "systolic_bp" in r.values]
        assert bp[0].recorded.isoformat() == "2025-12-25T07:30:00"
        assert bp[0].values == {"systolic_bp": 128, "diastolic_bp": 82, "heart_rate": 70}
        weight = [r for r in data.readings if "weight" in r.values][0]
        assert abs(weight.values["weight"] - 176.4) < 0.2
        assert weight.values["bmi"] == pytest.approx(24.7, abs=0.1)

    def test_summary_blocks_are_ignored(self):
        data = health_import.read_files([("export.csv", BEURER_CSV.encode("utf-8"))])
        assert len(data.readings) == 3

    def test_other_csv_is_not_beurer(self):
        assert not health_import.is_beurer_csv("a;b;c\n1;2;3\n")
