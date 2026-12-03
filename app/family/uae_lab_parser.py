"""FAMILY: read lab reports from UAE hospital lab systems (Medcare and alike).

These reports print one table per test panel with the columns
"Test  Result  Flag  Units  Ref. Range  Method", and repeat the hospital,
patient and panel header on every page. The generic reader took those header
lines (URN, DOB, mobile number, specimen number, dates) for tests, read each
page's copy again, and lost units and ranges.

This parser reads the layout-preserved text, so it knows which column a line
starts in:

- header and footer lines are skipped, and each test is kept once;
- a name that wraps onto the next line ("Mean Corpuscular" / "Volume (MCV)")
  is joined, while words that wrap in the Method column are ignored;
- "<2.04" style results keep their unit and range;
- results that only say "see attached report" are left out.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import List, Optional

from app.services.lab_parsers.base_parser import BaseLabParser, LabTestResult

# Column header of every results table.
_TABLE_HEADER = re.compile(
    r"^\s*Test\s+Result\s+Flag\s+Units\s+Ref\.?\s*Range", re.IGNORECASE
)

# Lines that belong to the page frame or the panel header, never a test.
_FRAME_LINE = re.compile(
    r"^\s*(?:"
    r"Department of Pathology|Tel\s*\+?\d|.*@.*\.(?:com|ae)\b|"
    r"URN\b|DOB\b|Mobile\s*Number|"
    r"Receiving\s*Date|AUTHORISED|Specimen\s*No|Collection\s*Date|"
    r"Printed\s*:|Page\s*:?\s*\d|PDF\s*Attachments|.*\.pdf\s*$"
    r")",
    re.IGNORECASE,
)

_PAGE_END = re.compile(r"^\s*Printed\s*:", re.IGNORECASE)

_NUMBER = r"\d+(?:\.\d+)?"
_RANGE = re.compile(
    rf"^(?:{_NUMBER}\s*-\s*{_NUMBER}|[<>]=?\s*{_NUMBER}|{_NUMBER}\s*-\s*)$"
)

# "<name>  <value> [(High)]  <rest>". Two spaces before the value are usual,
# but long names can run into it with one.
_RESULT = re.compile(
    rf"^(?P<name>\S.*?)\s+(?P<value>[<>]=?\s?{_NUMBER}|{_NUMBER})"
    r"(?:\s*\((?P<flag>[A-Za-z ]+)\))?"
    r"(?:\s+(?P<rest>.*))?$"
)

_QUALITATIVE = re.compile(
    r"^(?P<name>\S.*?)\s{2,}(?P<value>Negative|Positive|Non[- ]?Reactive|"
    r"Reactive|Not\s+Detected|Detected|Absent|Present|Nil|Trace)\b",
    re.IGNORECASE,
)

_COLLECTION_DATE = re.compile(
    r"Collection\s*Date\s*:?\s*(\d{1,2}/\d{1,2}/\d{4})", re.IGNORECASE
)

# Superscripts are lost in the PDF text: "103/µL" is 10^3 per microlitre.
_UNIT_FIXES = [
    (re.compile(r"^10\s?3\s*/\s*[µμu]L$", re.IGNORECASE), "x10E3/uL"),
    (re.compile(r"^10\s?6\s*/\s*[µμu]L$", re.IGNORECASE), "x10E6/uL"),
    (re.compile(r"^10\s?9\s*/\s*L$", re.IGNORECASE), "x10E9/L"),
    (re.compile(r"^10\s?12\s*/\s*L$", re.IGNORECASE), "x10E12/L"),
]

_KEEP_UPPER = re.compile(r"^[A-Z0-9/\-]{1,4}$")


def _clean_unit(unit: str) -> str:
    unit = unit.strip()
    for pattern, replacement in _UNIT_FIXES:
        if pattern.match(unit):
            return replacement
    return unit.replace("µ", "μ")  # micro sign to Greek mu


def _nice_name(name: str) -> str:
    """'ALT (ALANINE AMINOTRANSFERASE)*' -> 'ALT (Alanine Aminotransferase)'."""
    name = name.strip().rstrip("*").strip()
    name = re.sub(r"\s*%$", " %", name)
    name = " ".join(name.split())
    letters = [c for c in name if c.isalpha()]
    if not letters or not all(c.isupper() for c in letters):
        return name

    def word(token: str) -> str:
        core = token.strip("()")
        if _KEEP_UPPER.match(core):
            return token
        return "-".join(part.capitalize() for part in token.split("-"))

    out = []
    for token in name.split(" "):
        if token.startswith("(") and len(token) > 1:
            out.append("(" + word(token[1:]))
        else:
            out.append(word(token))
    return " ".join(out)


class UaeHospitalLabParser(BaseLabParser):
    """Medcare-style "Test Result Flag Units Ref. Range Method" reports."""

    LAB_NAME = "UAE Hospital Lab"
    prefers_layout_text = True
    # Tighter than pdfplumber's default so "TOTAL PROTEIN" is not read as
    # "TOTALPROTEIN" (the words in these PDFs sit close together).
    layout_x_tolerance = 1.5

    def can_parse(self, text: str) -> bool:
        return bool(
            re.search(r"Test\s*Result\s*Flag\s*Units\s*Ref\.?\s*Range", text)
            and re.search(r"AUTHORI[SZ]ED", text)
        )

    def parse(self, text: str) -> List[LabTestResult]:
        test_date = self._collection_date(text)
        results: List[LabTestResult] = []

        in_table = False
        name_col = 0
        method_col: Optional[int] = None
        columns = False
        last: Optional[LabTestResult] = None
        pending: List[str] = []  # possible wrapped name lines

        def commit_pending() -> None:
            nonlocal pending
            if last is not None and pending:
                last.test_name = _nice_name(last.test_name + " " + " ".join(pending))
            pending = []

        for raw in text.splitlines():
            if not raw.strip():
                continue
            indent = len(raw) - len(raw.lstrip())
            line = raw.strip()

            if _TABLE_HEADER.match(raw):
                commit_pending()
                in_table = True
                name_col = indent
                method_col = raw.find("Method")
                method_col = method_col if method_col > 0 else None
                # Plain text (no columns) cannot tell name and method
                # wrapping apart, so only join wrapped names in layout text.
                columns = "  " in raw.strip()
                last = None
                continue

            if _PAGE_END.match(raw) or re.match(r"^\s*Receiving\s*Date", raw, re.I):
                # A panel title just above "Receiving Date" is not a name part.
                if _PAGE_END.match(raw):
                    commit_pending()
                pending = []
                last = None
                if _PAGE_END.match(raw):
                    in_table = False
                continue

            if _FRAME_LINE.match(raw):
                continue

            if not in_table:
                # Results that stand alone after the specimen line, such as
                # "ANA  Negative".
                qual = _QUALITATIVE.match(line)
                if qual:
                    results.append(
                        LabTestResult(
                            test_name=_nice_name(qual.group("name")),
                            value=None,
                            qualitative_value=qual.group("value").capitalize(),
                            confidence=0.9,
                            test_date=test_date,
                        )
                    )
                continue

            # Words wrapped inside the Method column.
            if method_col is not None and indent >= method_col - 2:
                continue

            match = _RESULT.match(line)
            if match and indent <= name_col + 2:
                commit_pending()
                last = self._result_from(match, test_date)
                if last is not None:
                    results.append(last)
                continue

            qual = _QUALITATIVE.match(line)
            if qual and indent <= name_col + 2:
                commit_pending()
                last = LabTestResult(
                    test_name=_nice_name(qual.group("name")),
                    value=None,
                    qualitative_value=qual.group("value").capitalize(),
                    confidence=0.9,
                    test_date=test_date,
                )
                results.append(last)
                continue

            # A name that wrapped onto this line, while the name above is
            # still open (a finished name ends with its "(ABBR)").
            if (
                columns
                and last is not None
                and indent <= name_col + 2
                and not re.search(r"\d", line)
                and not last.test_name.rstrip("*").endswith(")")
            ):
                pending.append(line)
                if line.rstrip("*").endswith(")"):
                    commit_pending()
                continue

        commit_pending()
        return self.deduplicate(results)

    def _result_from(self, match, test_date) -> Optional[LabTestResult]:
        name = _nice_name(match.group("name"))
        if not name or not re.search(r"[A-Za-z]", name):
            return None
        raw_value = match.group("value").replace(" ", "")
        flag = (match.group("flag") or "").strip().capitalize()

        unit = ""
        reference = ""
        tokens = (match.group("rest") or "").split()
        # Units come before the range; the method follows the range.
        i = 0
        if tokens and not _RANGE.match(tokens[0]) and (
            not re.match(r"^\d", tokens[0]) or "/" in tokens[0]
        ):
            unit = _clean_unit(tokens[0])
            i = 1
        if i < len(tokens):
            candidate = tokens[i]
            # "0.00 - 5.00" split into three tokens
            if i + 2 < len(tokens) and tokens[i + 1] == "-":
                candidate = tokens[i] + "-" + tokens[i + 2]
            if _RANGE.match(candidate):
                reference = candidate.replace(" ", "")

        if raw_value[0] in "<>":
            return LabTestResult(
                test_name=name,
                value=None,
                unit=unit,
                reference_range=reference,
                flag=flag,
                confidence=0.95,
                test_date=test_date,
                qualitative_value=raw_value,
            )
        return LabTestResult(
            test_name=name,
            value=float(raw_value),
            unit=unit,
            reference_range=reference,
            flag=flag,
            confidence=0.95,
            test_date=test_date,
        )

    @staticmethod
    def _collection_date(text: str) -> Optional[str]:
        match = _COLLECTION_DATE.search(text)
        if not match:
            return None
        try:
            return datetime.strptime(match.group(1), "%d/%m/%Y").strftime("%Y-%m-%d")
        except ValueError:
            return None
