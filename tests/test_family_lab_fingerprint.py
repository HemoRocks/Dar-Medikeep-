"""A report with the same test name as both a number and a word must not
crash fingerprinting (it made the lab PDF import fail with "could not be
read")."""
from app.family import lab_import


def test_fingerprint_mixed_numeric_and_text_values():
    rows = [
        {"test_name": "Culture", "value": 1.5},
        {"test_name": "Culture", "value": None, "qualitative_value": "Negative"},
    ]
    a = lab_import.fingerprint("2025-09-02", rows)
    b = lab_import.fingerprint("2025-09-02", list(reversed(rows)))
    assert a == b
