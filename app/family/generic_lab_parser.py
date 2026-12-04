"""FAMILY: read lab reports from labs that have no parser of their own.

Most lab reports in the UAE (GMC Clinics, NMC, referral labs) print one row
per test: name, result, an optional flag, units and a reference range, often
followed by a method column. This parser reads that shape from the
layout-preserved text, whatever the lab:

- it starts once it has seen a column header ("Test / Analysis / Lab Test
  Name / Test Description ... Result ... Units ... Range");
- patient, doctor and page frame lines ("Name :", "MR No :", "Page 1 of 2",
  "Methodology: ...") are never read as tests;
- a flag printed on its own line above the row ("H") is kept;
- a name that wraps onto the next line ("Mean Corpuscular Hemoglobin" /
  "Concentration (MCHC)") is joined, while words that wrap in the method
  column are ignored;
- tiered ranges ("Normal: < 150 / Borderline: 150-199") keep the normal tier;
  ranges that only describe risk ("Increased risk: <40") are not used;
- the collection date is read for each page ("\\f" separates pages), so a
  file that holds reports from different days keeps them apart.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import List, Optional, Tuple

from app.services.lab_parsers.base_parser import BaseLabParser, LabTestResult

_NUMBER = r"\d+(?:\.\d+)?"

# Column header of a results table.
_TABLE_HEADER = re.compile(
    r"^\s*(?:Lab\s+)?(?:Test(?:\s+(?:Name|Description))?|Analysis|Investigation|"
    r"Parameter|Examination|Description)\b.*\bResults?\b.*\bUnits?\b",
    re.IGNORECASE,
)

# Frame lines: patient and doctor details, page furniture, signatures.
_FRAME = re.compile(
    r"^\s*(?:"
    r"Page\s*:?\s*\d+(?:\s*of\s*\d+)?|"
    r"Methodology|Method\s*:|Sample\s*Type|Specimen|Sampled|Perf\.?\s*Center|"
    r"Printed|Reprinted|Collected\s*on|Received\s*on|Authenticated|Validated|"
    r"Authori[sz]ed|Signed|Reported|Report\s*Date|Registered|"
    r"\*+\s*End\s+of\s+Report|Note\b|Results?\s+reported|Interpretation|"
    r"Comments?\s*:|Remarks?\s*:|Clinical\s+(?:notes|information)|"
    r"Laboratory\s+(?:Technologist|Report)|Specialist|Consultant|Dr\.\s|DHA-|"
    r"P\.?\s*O\.?\s*Box|Phone|Tel\b|Fax|E-?mail|Website|www\.|https?://"
    r")",
    re.IGNORECASE,
)

_FLAG_ONLY = re.compile(
    r"^\s*(H|L|HH|LL|High|Low|Critical|Abnormal|\*)\s*$", re.IGNORECASE
)

# The part of a row after the name: "<value>  [flag]  <rest>"
_TAIL = re.compile(
    rf"(?P<value>(?:[<>]=?|>/=|</=)\s?{_NUMBER}|\d+-\d+|{_NUMBER})"
    r"(?=\s|$)"
    r"(?:\s+(?P<flag>H|L|HH|LL|High|Low|Critical|Abnormal|A|\*)(?=\s|$))?"
    r"(?P<rest>.*)$"
)
_NAME = re.compile(r"^(?:\d+[-\s]?)?[A-Za-z(\[][^:]*$")


class _Row:
    """One way of splitting a line into name / value / flag / rest."""

    def __init__(self, name, tail):
        self.name = name
        self._tail = tail

    def group(self, key):
        return self.name if key == "name" else self._tail.group(key)


def _row_readings(line: str):
    """Every split of `line` into a test name and a result."""
    for gap in re.finditer(r"\s+", line):
        name = line[: gap.start()]
        if not _NAME.match(name):
            continue
        tail = _TAIL.match(line, gap.end())
        if tail:
            yield _Row(name, tail)


class _RowMatcher:
    @staticmethod
    def match(line):
        return next(_row_readings(line), None)


_ROW = _RowMatcher()

_QUALITATIVE = re.compile(
    r"^(?P<name>[A-Za-z(][^:]*?)\s{2,}(?P<value>Negative|Positive|"
    r"Non[- ]?Reactive|Reactive|Not\s+Detected|Detected|Absent|Present|Nil|"
    r"Trace|Normal|Clear|Turbid|Cloudy|Hazy|(?:Pale\s+|Dark\s+)?Yellow|Amber|Straw)\b(?P<rest>.*)$",
    re.IGNORECASE,
)

_RESULT_LABEL = re.compile(
    r"^Results?\s*:?\s*-?\s*(?P<value>[A-Za-z][A-Za-z ]*)?$", re.IGNORECASE
)
_QUAL_WORD = re.compile(
    r"^(?:Negative|Positive|Non[- ]?Reactive|Reactive|Not\s+Detected|Detected|"
    r"Absent|Present)(?![A-Za-z])",
    re.IGNORECASE,
)

_UNIT = re.compile(r"^(?:%|[A-Za-zµμ/^*.\-0-9]*[A-Za-zµμ%][A-Za-zµμ/^*.\-0-9%]*)$")

_RANGE_AT_START = re.compile(
    rf"^\s*(?:(?P<lo>{_NUMBER})\s*[-–]\s*(?P<hi>{_NUMBER})"
    rf"|(?P<op>[<>]=?|>/=|</=|≤|≥|Up\s*to)\s*(?P<lim>{_NUMBER}))",
    re.IGNORECASE,
)

_NORMAL_TIER = re.compile(
    r"\b(?:normal|desirable|optimal|reference|adults?|sufficient)\b", re.IGNORECASE
)

_DATE_LABELS_PRIMARY = (
    r"Collection\s*(?:Dt|Date|Time)(?:\s*/\s*Tm)?|Collected\s*(?:on|Date)?|Sampled|"
    r"Sample\s*(?:Collected|Date|Collection\s*Date)|Specimen\s*Collected|"
    r"Date\s*Collected|Draw\s*Date"
)
_DATE_LABELS_FALLBACK = (
    r"Registered\s*(?:Dt|Date|on)|Received\s*(?:Dt|Date|on)|Lab\s*Received\s*Dt|"
    r"Validated|Reported|Report\s*(?:Dt|Date)|Enco\.?\s*Date|Visit\s*Date"
)
_DATE_VALUE = (
    r"(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}|\d{4}-\d{1,2}-\d{1,2}|"
    r"\d{1,2}[\s\-/][A-Za-z]{3,9}[\s\-/]\d{4})"
)

_SKIP_NAMES = re.compile(
    r"^(?:age|sex|page|lab|ref|no|id|mrn?|visit|bed|ward|room|tel|fax|mobile|"
    r"phone|po|box|dob|eid|passport|member)\b",
    re.IGNORECASE,
)

_LAB_NAMES = [
    (re.compile(r"GMC\s*Clinics", re.IGNORECASE), "GMC Clinics"),
    (re.compile(r"\bNMC\b", re.IGNORECASE), "NMC"),
    (re.compile(r"Medcare", re.IGNORECASE), "Medcare"),
    (re.compile(r"Mediclinic", re.IGNORECASE), "Mediclinic"),
    (re.compile(r"Aster", re.IGNORECASE), "Aster"),
    (re.compile(r"Unilabs", re.IGNORECASE), "Unilabs"),
    (re.compile(r"Pure\s*Lab", re.IGNORECASE), "PureLab"),
    (re.compile(r"Al\s*Borg", re.IGNORECASE), "Al Borg"),
    (re.compile(r"Thumbay", re.IGNORECASE), "Thumbay"),
    (re.compile(r"Prime\s*(?:Hospital|Medical)", re.IGNORECASE), "Prime"),
    (re.compile(r"King'?s\s*College", re.IGNORECASE), "King's College Hospital"),
    (re.compile(r"Cleveland\s*Clinic", re.IGNORECASE), "Cleveland Clinic"),
]


def parse_date(raw: str) -> Optional[str]:
    """Day-first date text -> YYYY-MM-DD."""
    raw = re.sub(r"\s+", " ", raw.strip())
    for fmt in (
        "%d/%m/%Y",
        "%d-%m-%Y",
        "%d.%m.%Y",
        "%Y-%m-%d",
        "%d-%b-%Y",
        "%d %b %Y",
        "%d/%b/%Y",
        "%d-%B-%Y",
        "%d %B %Y",
    ):
        try:
            return datetime.strptime(raw, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _close_digit_gaps(text: str) -> str:
    # Layout text sometimes splits a number after a colon: ":0 4/04/2026".
    return re.sub(r":\s*(\d) (\d)", r":\1\2", text)


def find_date(text: str) -> Optional[str]:
    """The collection date of a page or report, else the report date."""
    text = _close_digit_gaps(text)
    for labels in (_DATE_LABELS_PRIMARY, _DATE_LABELS_FALLBACK):
        for match in re.finditer(
            rf"(?:{labels})\s*[:\-]?\s*{_DATE_VALUE}", text, re.IGNORECASE
        ):
            parsed = parse_date(match.group(1))
            if parsed:
                return parsed
    return None


def find_lab_name(text: str) -> Optional[str]:
    for pattern, name in _LAB_NAMES:
        if pattern.search(text):
            return name
    return None


def clean_unit(unit: str) -> str:
    unit = unit.strip().rstrip(",;")
    if unit.lower() == "percent":
        return "%"
    fixes = [
        (r"^x?10\s?\^?\s?3\s*/\s*[µμu]L$", "x10E3/uL"),
        (r"^x?10\s?\^?\s?6\s*/\s*[µμu]L$", "x10E6/uL"),
        (r"^x?10\s?\^?\s?9\s*/\s*L$", "x10E9/L"),
        (r"^x?10\s?\^?\s?12\s*/\s*L$", "x10E12/L"),
        (r"^/\s*[µμu]L$", "/uL"),
    ]
    for pattern, replacement in fixes:
        if re.match(pattern, unit, re.IGNORECASE):
            return replacement
    # OCR reads μ as y or u, and / as i or l: "ygi24h" is μg/24h.
    unit = re.sub(r"^[yuμµ]g[/il1]24\s?h(?:rs?)?$", "ug/24h", unit, flags=re.IGNORECASE)
    unit = re.sub(r"/(l|ml|dl)$", lambda m: "/" + m.group(1)[:-1] + "L", unit)
    return unit.replace("µ", "μ")


def nice_name(name: str) -> str:
    name = " ".join(name.replace("\t", " ").split())
    name = name.strip(" .*:-").strip()
    name = re.sub(r"\(\s+", "(", name)
    name = re.sub(r"\s+\)", ")", name)
    name = re.sub(r"(?<=\w)\(", " (", name)
    letters = [c for c in name if c.isalpha()]
    if letters and all(c.isupper() for c in letters) and len(letters) > 5:
        words = []
        for token in name.split(" "):
            core = token.strip("()[],")
            if re.match(r"^[A-Z0-9/\-]{1,4}$", core):
                words.append(token)
            else:
                words.append(token.capitalize() if not token.startswith("(")
                             else "(" + token[1:].capitalize())
        name = " ".join(words)
    return name


_KNOWN_UNITS = {
    "fl", "pg", "ratio", "index", "iu", "u", "g", "mg", "ng", "ug", "μg", "sec",
    "s", "secs", "seconds", "mm", "cells", "copies", "titer", "inr", "mmhg",
}


def real_unit(unit: str) -> bool:
    """'mg/dL', '%', 'x10E9/L', 'fL' look like units; 'OH', 'month' do not."""
    if not unit:
        return False
    if re.search(r"[/%^\d]", unit):
        return True
    return unit.lower() in _KNOWN_UNITS


def split_range(text: str) -> Tuple[str, str]:
    """The reference range at the start of `text`, and what follows it."""
    text = text.strip()
    # Tiered ranges: keep the normal tier, drop risk-only descriptions.
    label = re.match(r"^(?P<label>[A-Za-z][A-Za-z ,()/]*?)\s*:\s*(?P<after>.*)$", text)
    if label:
        if not _NORMAL_TIER.search(label.group("label")):
            return "", text
        text = label.group("after")
    match = _RANGE_AT_START.match(text)
    if not match:
        return "", text
    if match.group("lo") is not None:
        rng = f"{match.group('lo')}-{match.group('hi')}"
    else:
        op = match.group("op").replace(" ", "").lower()
        op = {"uptoo": "<=", "upto": "<=", ">/=": ">=", "</=": "<=", "≤": "<=", "≥": ">="}.get(op, op)
        rng = f"{op}{match.group('lim')}"
    return rng, text[match.end():]


class GenericTableLabParser(BaseLabParser):
    """Any report laid out as name / result / units / range rows."""

    LAB_NAME = "Lab report"
    prefers_layout_text = True
    layout_x_tolerance = 1.5

    def can_parse(self, text: str) -> bool:
        return any(_TABLE_HEADER.match(line) for line in text.splitlines())

    def parse(self, text: str) -> List[LabTestResult]:
        document_date = find_date(text)
        results: List[LabTestResult] = []
        seen_header = False
        for page in text.split("\f"):
            page_date = find_date(page) or document_date
            seen_header = self._parse_page(page, page_date, results, seen_header)
        return self.deduplicate(results)

    def deduplicate(self, results: List[LabTestResult]) -> List[LabTestResult]:
        seen = set()
        out = []
        for r in results:
            key = (r.test_name.lower(), r.value, r.qualitative_value, r.test_date)
            if key in seen:
                continue
            seen.add(key)
            out.append(r)
        return out

    def _parse_page(self, page, test_date, results, seen_header) -> bool:
        pending_flag = ""
        last: Optional[LabTestResult] = None
        last_indent = 0
        last_ok = False  # the previous meaningful line was `last`'s row
        heading: Optional[str] = None  # last text-only line, for "Result:-"
        awaiting = False
        for raw in page.splitlines():
            if not raw.strip():
                continue
            indent = len(raw) - len(raw.lstrip())
            line = raw.strip()

            if _TABLE_HEADER.match(line):
                seen_header = True
                last, last_ok, pending_flag = None, False, ""
                continue
            if not seen_header:
                continue
            if _FLAG_ONLY.match(line):
                pending_flag = line.strip()
                continue

            # One-test reports: "<test>" / "Result:-" / "NEGATIVE"
            block = _RESULT_LABEL.match(line)
            if block:
                answer = (block.group("value") or "").strip()
                if answer and heading and _QUAL_WORD.match(answer):
                    results.append(self._qualitative(heading, answer, test_date))
                    heading = None
                else:
                    awaiting = True
                continue
            if awaiting:
                awaiting = False
                if heading and _QUAL_WORD.match(line):
                    results.append(self._qualitative(heading, line, test_date))
                    heading = None
                    continue

            if _FRAME.match(line) or re.search(r"\S\s*:\s*\S", line) and not _ROW.match(line):
                last_ok = False
                continue

            row = self._row(line, test_date, pending_flag)
            if row:
                results.append(row)
                pending_flag = ""
                last, last_indent, last_ok = row, indent, True
                continue

            if not re.search(r"\d{6,}|[.!?]$", line) and len(line) <= 70:
                heading = nice_name(line)
            # Words that wrap in the method column (far right): ignore.
            if last_ok and indent > last_indent + 12:
                continue
            # A wrapped test name, just below the row it belongs to.
            if (
                last_ok
                and last is not None
                and indent <= last_indent + 3
                and not re.search(r"\d", line)
                and len(line) <= 40
                and (not line.isupper() or line.startswith("("))
                and not last.test_name.endswith(")")
            ):
                last.test_name = nice_name(f"{last.test_name} {line}")
                last_ok = False
                continue
            last_ok = False
        return seen_header

    def _row(self, line, test_date, pending_flag) -> Optional[LabTestResult]:
        match = self._best_row(line)
        if match:
            name = nice_name(match.group("name"))
            if not self._good_name(name):
                return None
            unit, reference = self._unit_and_range(match.group("rest"))
            if not reference and not real_unit(unit):
                # "Page 2 of 3", "repeat after 1 month": a sentence, not a test.
                return None
            flag = (match.group("flag") or pending_flag or "").strip()
            flag = {"H": "High", "HH": "High", "L": "Low", "LL": "Low", "A": "Abnormal", "*": "Abnormal"}.get(flag.upper(), flag.capitalize())
            raw_value = match.group("value").replace(" ", "")
            if re.match(r"^\d+-\d+$", raw_value):
                # urine microscopy counts: "0-2 /HPF"
                if not re.match(r"^/\s*[HL]PF$", unit, re.IGNORECASE):
                    return None
                return LabTestResult(
                    test_name=name, value=None, qualitative_value=raw_value,
                    unit=unit, reference_range=reference, flag="",
                    confidence=0.85, test_date=test_date,
                )
            common = dict(
                test_name=name,
                unit=unit,
                reference_range=reference,
                flag=flag,
                confidence=0.9,
                test_date=test_date,
            )
            if raw_value[0] in "<>":
                raw_value = raw_value.replace(">/=", ">=").replace("</=", "<=")
                return LabTestResult(value=None, qualitative_value=raw_value, **common)
            return LabTestResult(value=float(raw_value), **common)

        match = _QUALITATIVE.match(line)
        if match:
            name = nice_name(match.group("name"))
            if not self._good_name(name):
                return None
            reference, _ = split_range(match.group("rest"))
            return LabTestResult(
                test_name=name,
                value=None,
                qualitative_value=match.group("value").title(),
                reference_range=reference,
                flag=pending_flag.capitalize() if pending_flag else "",
                confidence=0.85,
                test_date=test_date,
            )
        return None

    @staticmethod
    def _qualitative(name: str, value: str, test_date) -> LabTestResult:
        return LabTestResult(
            test_name=name,
            value=None,
            qualitative_value=value.strip().title(),
            confidence=0.8,
            test_date=test_date,
        )

    def _unit_and_range(self, rest: str) -> Tuple[str, str]:
        rest = rest.strip()
        tokens = rest.split()
        unit = ""
        if tokens and _UNIT.match(tokens[0]) and not _RANGE_AT_START.match(tokens[0]):
            unit = clean_unit(tokens[0])
            rest = rest[len(tokens[0]):]
        reference, _ = split_range(rest)
        return unit, reference

    def _best_row(self, line):
        """A number can belong to the name ("Vitamin D 25 OH  33.7 ng/mL"):
        keep the reading with a range, else the one with a real unit, else
        the first."""
        readings = list(_row_readings(line))
        if not readings:
            return None
        for row in readings:
            if self._unit_and_range(row.group("rest"))[1]:
                return row
        for row in readings:
            if real_unit(self._unit_and_range(row.group("rest"))[0]):
                return row
        return readings[0]

    @staticmethod
    def _good_name(name: str) -> bool:
        if len(name) < 2 or len(name) > 80:
            return False
        if not re.search(r"[A-Za-z]{2}", name):
            return False
        return not _SKIP_NAMES.match(name)
