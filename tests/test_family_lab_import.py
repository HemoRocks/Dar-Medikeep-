"""FAMILY: bulk lab import, the generic report reader and the analysis.

All names, numbers and dates here are made up.
"""

import io
from datetime import date
from types import SimpleNamespace

import pytest
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.family import lab_analysis, lab_identity
from app.family.generic_lab_parser import GenericTableLabParser, clean_unit, find_date
from app.family.lab_names import canonical, parse_range, to_unit

GMC_STYLE = """\
  MR. No.   : 1000001                         Lab No.   : 99000011
  Name      : TEST PERSON ONE                 DOB/Age/Gender : 01-02-2000/24Y /Male
            BIOCHEMISTRY
  Lab Test Name                     Test Result  Units     Reference Range   Method
  HEPATIC FUNCTION PANEL
  Total Protein                     70.0         g/L       60-80             Colorimetric
                                                                  H
  Bilirubin, Total                  25.00        umol/L    3.4-20.5          Colorimetric-
                                                                             Diazo
  Aspartate Aminotransferase        20.00        U/L       <32               IFCC
  (AST/SGOT)
  Mean Corpuscular Hemoglobin       34.00        g/dL      31.5-34.5         Calculated
  Concentration (MCHC)
  Vitamin D 25 OH                   33.7         ng/mL     Severely Deficient: <14.9 CLIA
  Glucose                           Negative                 Negative           NA
  WBCs                              0-2          /HPF        0-5                Microscopy
  G6PD test to be done after 1 month of hemolytic crisis.
            Sample Type : Serum
  Collected on : 02-04-2024 09:13:00
  Page 1 of 2
\f  MR. No.   : 1000001                         Lab No.   : 99000011
  Lab Test Name                     Test Result  Units     Reference Range   Method
  Lipase                            26           U/L       12-53             Enzymatic
  Collected on : 05-04-2024 08:00:00
  Page 2 of 2
"""

NMC_STYLE = """\
  Name : Mr. TEST PERSON TWO      Member Id : X1          Validated : 10-10-2023 10:04
  Age/Sex : 51 Y / M              Visit No : V1           Reported : 10-10-2023 11:32
  Test Description                Result   Units      Reference Range
  Sampled:10-10-2023 09:45
  Total WBC Count                 8.4      x10^9/L    4.0 - 11.0
  Methodology: Flow cytometry**
  Absolute Neutrophil count       6280     /uL        1500 - 8500
  HDL Cholesterol                 51       mg/dL      Low level, Increased risk: <40
  Triglycerides                   226      mg/dL      Normal: < 150
  Haemoglobin A1c, HbA1c, Whole Blood  5.8   Percent   <5.7
  Page 1 of 2
"""

ONE_TEST = """\
  Collection Dt :09/4/2024:12:40:pm
  Test  Result  Units  Reference Range
  JAK2 (V617F/G1849T) Detection by PCR
  Collection Dt/ Tm: 04-Apr-2024 11:05 PM
  Result:-
  NEGATIVE
  Comments: A "Positive" result indicates a mutation.
"""


def _by_name(results):
    return {r.test_name: r for r in results}


class TestGenericReader:
    def test_gmc_style(self):
        results = _by_name(GenericTableLabParser().parse(GMC_STYLE))
        assert results["Total Protein"].value == 70.0
        assert results["Total Protein"].unit == "g/L"
        bili = results["Bilirubin, Total"]
        assert bili.flag == "High" and bili.reference_range == "3.4-20.5"
        assert "Aspartate Aminotransferase (AST/SGOT)" in results
        assert "Mean Corpuscular Hemoglobin Concentration (MCHC)" in results
        assert results["Vitamin D 25 OH"].value == 33.7
        assert results["Vitamin D 25 OH"].reference_range == ""  # risk tiers only
        assert results["Glucose"].qualitative_value == "Negative"
        assert results["WBCs"].qualitative_value == "0-2"
        assert not any("G6PD" in name for name in results)
        assert not any(name.startswith(("MR", "Name", "Page")) for name in results)

    def test_each_page_keeps_its_date(self):
        results = _by_name(GenericTableLabParser().parse(GMC_STYLE))
        assert results["Total Protein"].test_date == "2024-04-02"
        assert results["Lipase"].test_date == "2024-04-05"

    def test_nmc_style(self):
        results = _by_name(GenericTableLabParser().parse(NMC_STYLE))
        assert results["Total WBC Count"].unit == "x10E9/L"
        assert results["Total WBC Count"].reference_range == "4.0-11.0"
        assert results["Absolute Neutrophil count"].unit == "/uL"
        assert results["HDL Cholesterol"].reference_range == ""
        assert results["Triglycerides"].reference_range == "<150"
        assert results["Haemoglobin A1c, HbA1c, Whole Blood"].unit == "%"
        assert results["Total WBC Count"].test_date == "2023-10-10"

    def test_one_test_result_block(self):
        results = GenericTableLabParser().parse(ONE_TEST)
        assert [(r.test_name, r.qualitative_value) for r in results] == [
            ("JAK2 (V617F/G1849T) Detection by PCR", "Negative")
        ]

    def test_ocr_units(self):
        assert clean_unit("ygi24h") == "ug/24h"
        assert clean_unit("mU/ml") == "mU/mL"
        assert clean_unit("10^9/L") == "x10E9/L"

    def test_dates(self):
        assert find_date("Collection Dt :0 4/04/2026:12:40:pm") == "2026-04-04"
        assert find_date("Sampled:10-10-2023 09:45") == "2023-10-10"
        assert find_date("Report Date : 21/04/2026") == "2026-04-21"


class TestNamesAndUnits:
    @pytest.mark.parametrize(
        "name,unit,expected",
        [
            ("Total WBC Count", "x10E9/L", "White Blood Cell Count"),
            ("Bilirubin, Total", "umol/L", "Total Bilirubin"),
            ("Bilirubin Total", "mg/dL", "Total Bilirubin"),
            ("SGOT (AST), Serum", "IU/L", "Aspartate Aminotransferase"),
            ("Neutrophils %", "%", "Neutrophils"),
            ("Absolute Neutrophil count", "/uL", "Neutrophils (Absolute)"),
            ("Neutrophil", "x10E9/L", "Neutrophils (Absolute)"),
            ("Haemoglobin", "g/dL", "Hemoglobin"),
            # added in shared/data/family_test_library.json
            ("Bilirubin Indirect (BI)", "mg/dL", "Indirect Bilirubin"),
            ("Anti-TG (Antithyroglobulin Antibodies)", "IU/mL", "Anti-Thyroglobulin Antibodies"),
            ("ZINC (Serum)", "ug/dL", "Zinc"),
            ("Glucose Random", "mg/dL", "Glucose"),
        ],
    )
    def test_canonical(self, name, unit, expected):
        assert canonical(name, unit)[0] == expected

    @pytest.mark.parametrize(
        "name,expected",
        [
            ("Ketone", "Ketones in Urine"),
            ("Bilirubin", "Bilirubin in Urine"),
            ("Colour", "Urine Color"),
            ("Appearance", "Urine Appearance"),
            ("Leucocyte esterase", "Leukocyte Esterase in Urine"),
            ("Crystals", "Crystals in Urine"),
        ],
    )
    def test_urine_lines(self, name, expected):
        assert canonical(name, "", urine=True)[0] == expected

    def test_note_lines_are_not_results(self):
        from app.family.lab_reader import looks_like_note
        from app.services.lab_parsers.base_parser import LabTestResult

        def r(name, unit=None):
            return LabTestResult(test_name=name, value=1.0, unit=unit)

        assert looks_like_note(r("Deficiency:"))
        assert looks_like_note(r("1. There is a circadian variation", "am"))
        assert looks_like_note(r("More then", "yrs"))
        assert not looks_like_note(r("Vitamin B12", "pg/mL"))

    def test_conversions(self):
        assert to_unit(1.0, "mg/dL", "umol/L", "Total Bilirubin") == pytest.approx(17.1)
        assert to_unit(7.4, "g/dL", "g/L") == pytest.approx(74.0)
        assert to_unit(6280, "/uL", "x10E9/L") == pytest.approx(6.28)
        assert to_unit(5, "mg/dL", "mmol/L", "Unknown thing") is None

    def test_ranges(self):
        assert parse_range("3.5-5.2") == (3.5, 5.2)
        assert parse_range("<5") == (None, 5.0)
        assert parse_range(">=60") == (60.0, None)


class TestIdentity:
    son = SimpleNamespace(id=1, first_name="Adam", last_name="Testing", birth_date=date(2003, 8, 18))
    dad = SimpleNamespace(id=2, first_name="Omar", last_name="Testing", birth_date=date(1972, 1, 1))

    def test_by_date_of_birth(self):
        ident = lab_identity.read_identity(
            "Name : ADAM TESTING   DOB/Age/Gender : 18-08-2003/22Y /Male", "2026-04-02"
        )
        assert lab_identity.match(ident, self.son) == "match"
        assert lab_identity.match(ident, self.dad) == "mismatch"

    def test_by_age_and_first_name(self):
        ident = lab_identity.read_identity(
            "Name  : Mr. OMAR SAMI TESTING   Member Id : X\nAge/Sex : 51 Y / M", "2023-10-10"
        )
        assert lab_identity.best(ident, [self.son, self.dad]) == 2


class TestAnalysis:
    def test_trend_across_units_and_labs(self):
        points = [
            {"key": "Total Bilirubin", "date": "2024-01-01", "value": 1.0, "unit": "mg/dL", "ref_min": 0.2, "ref_max": 1.2},
            {"key": "Total Bilirubin", "date": "2024-06-01", "value": 25.0, "unit": "umol/L", "ref_min": 3.4, "ref_max": 20.5},
        ]
        [trend] = lab_analysis.trends(points)
        assert trend["unit"] == "umol/L"
        assert trend["points"][0]["value"] == pytest.approx(17.1)
        assert trend["direction"] == "up"
        assert trend["note"] == "newly_out_of_range"

    def test_back_in_range_and_overview(self):
        points = [
            {"key": "Hemoglobin", "date": "2024-01-01", "value": 11.0, "unit": "g/dL", "ref_min": 13, "ref_max": 17},
            {"key": "Hemoglobin", "date": "2024-03-01", "value": 14.0, "unit": "g/dL", "ref_min": 13, "ref_max": 17},
            {"key": "LDL", "date": "2024-03-01", "value": 180.0, "unit": "mg/dL", "ref_max": 100},
        ]
        trends = lab_analysis.trends(points)
        ov = lab_analysis.overview(trends)
        assert ov["back_in_range"] == ["Hemoglobin"]
        assert ov["out_of_range_now"] == ["LDL"]
        assert ov["tracked_over_time"] == ["Hemoglobin"]

    def test_report_summary(self):
        summary = lab_analysis.report_summary(
            [
                {"name": "A", "value": 5, "ref_min": 1, "ref_max": 4},
                {"name": "B", "value": 2, "ref_min": 1, "ref_max": 4},
                {"name": "C", "text": "positive"},
            ]
        )
        assert summary["out_of_range_count"] == 2
        assert [f["status"] for f in summary["out_of_range"]] == ["high", "abnormal"]


def _pdf(lines_per_page):
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for lines in lines_per_page:
        y = 800
        for line in lines:
            c.setFont("Courier", 9)
            c.drawString(30, y, line)
            y -= 14
        c.showPage()
    c.save()
    return buf.getvalue()


SAMPLE_PAGE = [
    "Name : ADAM TESTING            DOB/Age/Gender : 18-08-2003/22Y /Male",
    "Lab Test Name          Test Result   Units    Reference Range",
    "Hemoglobin             15.4          g/dL     12-15",
    "Platelet Count         238           10^9/L   150-450",
    "Collected on : 02-04-2024 09:13:00",
]


class TestEndpoints:
    @pytest.fixture
    def patient(self, db_session, test_patient):
        test_patient.first_name = "Adam"
        test_patient.last_name = "Testing"
        test_patient.birth_date = date(2003, 8, 18)
        db_session.commit()
        return test_patient

    def _read(self, client, headers, patient_id, data):
        return client.post(
            "/api/v1/family/lab-import/read",
            headers=headers,
            files={"file": ("report.pdf", data, "application/pdf")},
            data={"patient_id": str(patient_id)},
        )

    def test_read_save_insights(self, client, user_token_headers, patient):
        r = self._read(client, user_token_headers, patient.id, _pdf([SAMPLE_PAGE]))
        assert r.status_code == 200, r.text
        [report] = r.json()["reports"]
        assert report["date"] == "2024-04-02"
        assert report["person"] == "match"
        assert report["duplicate_of"] is None
        names = {c["canonical_test_name"] for c in report["components"]}
        assert {"Hemoglobin", "Platelet Count"} <= names
        assert report["summary"]["out_of_range_count"] == 1

        s = client.post(
            "/api/v1/family/lab-import/save",
            headers=user_token_headers,
            json={
                "patient_id": patient.id,
                "test_name": report["title"],
                "completed_date": report["date"],
                "components": report["components"],
            },
        )
        assert s.status_code == 201, s.text
        assert s.json()["saved"] == 2

        again = self._read(client, user_token_headers, patient.id, _pdf([SAMPLE_PAGE]))
        assert again.json()["reports"][0]["duplicate_of"]["lab_result_id"] == s.json()["lab_result_id"]

        ins = client.get(
            f"/api/v1/family/lab-import/insights/{patient.id}", headers=user_token_headers
        ).json()
        assert ins["overview"]["out_of_range_now"] == ["Hemoglobin"]
        assert ins["reports"][0]["summary"]["out_of_range_count"] == 1

    def test_someone_elses_report_is_flagged(self, client, user_token_headers, patient):
        page = ["Name : OMAR TESTING    Age/Sex : 51 Y / M"] + SAMPLE_PAGE[1:]
        r = self._read(client, user_token_headers, patient.id, _pdf([page]))
        assert r.json()["reports"][0]["person"] == "mismatch"

    def test_not_a_pdf(self, client, user_token_headers, patient):
        r = self._read(client, user_token_headers, patient.id, b"hello")
        assert r.status_code == 400

    def test_other_users_patient_refused(self, client, admin_token_headers, patient):
        r = self._read(client, admin_token_headers, patient.id, _pdf([SAMPLE_PAGE]))
        assert r.status_code in (403, 404)
