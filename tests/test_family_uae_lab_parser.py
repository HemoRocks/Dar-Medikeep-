"""FAMILY: UAE hospital lab report parser (synthetic report, no real data)."""

from app.family.uae_lab_parser import UaeHospitalLabParser
from app.services.lab_parsers import lab_parser_registry

HEADER = """\
       Department of Pathology and Laboratory Medicine
       Example Hospital LLC
       Tel +971 800 0000000
       info@example-hospital.com, www.example.ae
     Name     Test Person
     URN      12345678                Lab Order No. 99999
     DOB      01/01/1990              Doctor Example Doctor
     Mobile Number 971500000000       Performed Location Example Hospital LLC
"""

PAGE_1 = HEADER + """\
                                  BIOCHEMISTRY
     CRP (C-REACTIVE PROTEIN)
     Receiving Date 25/11/2026 23:09             AUTHORISED Date 26/11/2026 04:11
     AUTHORISED By  Example Person
     Specimen No: 99999-2; Collection Date: 25/11/2026 19:56; Specimen: Serum;
     Test                           Result Flag         Units Ref. Range Method
     CRP (C-REACTIVE PROTEIN)       <2.04               mg/L  0.00-5.00 Immunoturbidimetric
     QUANTITATIVE
     LIVER FUNCTION TEST
     Receiving Date 25/11/2026 23:09             AUTHORISED Date 26/11/2026 05:40
     AUTHORISED By  Example Person
     Test                           Result Flag         Units Ref. Range Method
     ALBUMIN                         4.82               g/dL  3.50-5.20 Dye
                                                                      Binding-
     Printed: 02/12/2026 21:21                                       Page: 1 of 3
"""

PAGE_2 = HEADER + """\
     LIVER FUNCTION TEST
     Receiving Date 25/11/2026 23:09             AUTHORISED Date 26/11/2026 05:40
     AUTHORISED By  Example Person
     Test                           Result Flag         Units Ref. Range Method
                                                                      Bromocresol
     BILIRUBIN TOTAL                 1.42 (High)       mg/dL  0.00-1.20 Diazo
                                                                      method
     ALT (ALANINE AMINOTRANSFERASE) 52.30 (High)         U/L 0.00-50.00 IFFC with
                                                                      P5P
     A/G RATIO*                      2.05               Ratio 1.10-2.50 Calculated
     Printed: 02/12/2026 21:21                                       Page: 2 of 3
"""

PAGE_3 = HEADER + """\
                                  HAEMOTOLOGY
     FBC- (FULL BLOOD COUNT)
     Receiving Date 25/11/2026 23:09             AUTHORISED Date 26/11/2026 00:36
     AUTHORISED By  Example Person
     Test                Result Flag      Units Ref. Range Method
     White Blood Cells    6.42           103/µL  4.00-10.00 Flowcytometry
     Hematocrit          39.10 (Low)       %    40.00-50.00 Calculated
     Mean Corpuscular    35.80 (High)     g/dL  31.50-34.50 Calculated
     Hemoglobin
     Concentration (MCHC)
     Neutrophils%        55.10             %    40.00-80.00 Fluorescence flow cytometry
     Nucleated Red Blood  0.00
     Cells (nRBC)*
     ANTI-MITOCHONDRIAL ANTIBODY  Please check for Attachment Report
     Printed: 02/12/2026 21:21                                       Page: 3 of 3
"""

REPORT = PAGE_1 + PAGE_2 + PAGE_3


def _by_name(results):
    return {r.test_name: r for r in results}


def test_detects_report():
    parser = UaeHospitalLabParser()
    assert parser.can_parse(REPORT)
    assert not parser.can_parse("Glucose 95 mg/dL 70-99")


def test_reads_only_real_tests():
    results = UaeHospitalLabParser().parse(REPORT)
    names = [r.test_name for r in results]
    assert names == [
        "CRP (C-Reactive Protein)",
        "Albumin",
        "Bilirubin Total",
        "ALT (Alanine Aminotransferase)",
        "A/G Ratio",
        "White Blood Cells",
        "Hematocrit",
        "Mean Corpuscular Hemoglobin Concentration (MCHC)",
        "Neutrophils %",
        "Nucleated Red Blood Cells (nRBC)",
    ]
    joined = " ".join(names).lower()
    for junk in ("urn", "dob", "mobile", "specimen", "receiving", "printed"):
        assert junk not in joined


def test_values_units_ranges_and_flags():
    results = _by_name(UaeHospitalLabParser().parse(REPORT))

    crp = results["CRP (C-Reactive Protein)"]
    assert crp.value is None
    assert crp.qualitative_value == "<2.04"
    assert crp.unit == "mg/L"
    assert crp.reference_range == "0.00-5.00"

    bili = results["Bilirubin Total"]
    assert (bili.value, bili.unit, bili.reference_range, bili.flag) == (
        1.42,
        "mg/dL",
        "0.00-1.20",
        "High",
    )
    assert results["Hematocrit"].flag == "Low"
    assert results["White Blood Cells"].unit == "x10E3/uL"
    assert results["Nucleated Red Blood Cells (nRBC)"].unit == ""
    assert all(r.test_date == "2026-11-25" for r in results.values())


def test_registry_routes_and_asks_for_tight_layout_text():
    asked = {}

    def provider(**kwargs):
        asked.update(kwargs)
        return REPORT

    results, lab = lab_parser_registry.parse(REPORT, layout_text_provider=provider)
    assert lab == "UAE Hospital Lab"
    assert asked == {"x_tolerance": 1.5}
    assert len(results) == 10
