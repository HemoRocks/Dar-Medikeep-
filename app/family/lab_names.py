"""FAMILY: one name and one unit per test, whatever the lab called it.

Labs name the same test differently ("Total WBC Count", "White Blood Cell
Count (WBC)", "WBC") and use different units for it (x10^9/L or /uL,
umol/L or mg/dL). Trends across labs need both to line up:

- canonical(): the test library's name (shared/data/test_library.json, via the
  upstream canonical matcher), trying the name, its bracketed short forms,
  British spellings and a few UAE lab names; a count ("x10^9/L") goes to the
  "(Absolute)" test, a share ("%") to the plain one.
- to_unit(): converts a value between units the same test is reported in.
"""

from __future__ import annotations

import re
from typing import Iterable, List, Optional, Tuple

from app.core.constants import LAB_TEST_COMPONENT_CATEGORIES

# Names UAE labs use that the test library does not list.
_ALIASES = {
    "total wbc count": "WBC",
    "wbc count": "WBC",
    "white blood cell count": "WBC",
    "total leucocyte count": "WBC",
    "tlc": "WBC",
    "total rbc count": "RBC",
    "rbc count": "RBC",
    "red blood cell count": "RBC",
    "platelet count": "PLT",
    "platelets count": "PLT",
    "pcv": "Hematocrit",
    "packed cell volume": "Hematocrit",
    "total protien": "Total Protein",
    "sgot": "AST",
    "sgpt": "ALT",
    "glucose fasting blood": "Fasting Glucose",
    "fasting blood glucose": "Fasting Glucose",
    "fasting blood sugar": "Fasting Glucose",
    "fbs": "Fasting Glucose",
    "glucose random": "Glucose",
    "random blood glucose": "Glucose",
    "random blood sugar": "Glucose",
    "rbs": "Glucose",
    "thyroid stimulating hormone": "TSH",
    "vitamin d 25 oh": "Vitamin D",
    "25 oh vitamin d": "Vitamin D",
    "c-reactive protein": "CRP",
    "crp": "CRP",
    "total cholesterol / hdl cholesterol ratio": "Cholesterol/HDL Ratio",
    "lactate dehydrogenase": "LDH",
}

_COUNT_UNITS = re.compile(
    r"(?:x?10(?:\^|E)?(?:3|9)|K)\s*/\s*(?:uL|μL|µL|L)$|^/\s*(?:uL|μL|µL)$|cells",
    re.IGNORECASE,
)

_SPECIMEN_SUFFIX = re.compile(
    r",\s*(?:serum|plasma|whole\s+blood|edta\s+whole\s+blood|blood|urine|"
    r"fasting\s+blood|random\s+blood)\s*$",
    re.IGNORECASE,
)


def _matcher():
    from app.services.canonical_test_matching import canonical_test_matching

    return canonical_test_matching


def _british_to_us(name: str) -> str:
    out = re.sub(r"haem", "hem", name, flags=re.IGNORECASE)
    out = re.sub(r"aemia", "emia", out, flags=re.IGNORECASE)
    out = re.sub(r"leucocyte", "leukocyte", out, flags=re.IGNORECASE)
    out = re.sub(r"colour", "color", out, flags=re.IGNORECASE)
    return out


def _candidates(name: str) -> Iterable[str]:
    base = " ".join(name.replace("*", " ").split()).strip(" .:-")
    yield base
    # "Neutrophils %" / "Neutrophils #": the unit decides plain or absolute
    base = re.sub(r"\s*[%#]$", "", base).strip()
    yield base
    # "Bilirubin Total" / "Bilirubin Indirect (BI)" -> "Total Bilirubin"
    m = re.match(r"^(?P<what>.+?)\s+(?P<kind>Total|Direct|Indirect|Free)\b(?P<rest>.*)$", base, re.IGNORECASE)
    if m:
        yield f"{m.group('kind')} {m.group('what')}".strip()
    no_specimen = _SPECIMEN_SUFFIX.sub("", base).strip()
    yield no_specimen
    us = _british_to_us(no_specimen)
    yield us
    inside = re.findall(r"\(([^)]*)\)", us)
    outside = re.sub(r"\s*\([^)]*\)", "", us).strip()
    yield outside
    for part in inside:
        for piece in re.split(r"[/,]", part):
            yield piece.strip()
    # "Bilirubin, Total" -> "Total Bilirubin"
    if "," in outside:
        head, tail = [p.strip() for p in outside.split(",", 1)]
        yield f"{tail} {head}"
        yield head
    # plural/singular ("Neutrophil" / "Neutrophils.")
    for value in (outside, us):
        yield value[:-1] if value.endswith("s") else value + "s"
    # "Absolute Neutrophil count" -> "Absolute Neutrophils"
    stripped = re.sub(r"\s+count$", "", outside, flags=re.IGNORECASE)
    yield stripped
    yield stripped + "s"


def _urine_candidates(name: str) -> Iterable[str]:
    # A urine report lists "Ketone", "Nitrite", "Colour" under a Urine heading;
    # the library calls them "Ketones in Urine", "Urine Color".
    for candidate in _candidates(name):
        if candidate:
            yield f"{candidate} in Urine"
            yield f"Urine {candidate}"


def canonical(
    name: str, unit: str = "", urine: bool = False
) -> Tuple[Optional[str], Optional[str]]:
    """(canonical test name, category) or (None, None).

    urine: the result reads like a urine dipstick or microscopy line (a word
    result, or a /HPF count), so "X in Urine" is tried when X alone is not
    found."""
    try:
        matcher = _matcher()
    except Exception:
        return None, None
    found = None
    candidates = list(_candidates(name))
    if urine:
        # "Bilirubin: Negative" on a urine report is not blood bilirubin
        candidates = list(_urine_candidates(name)) + candidates
    for candidate in candidates:
        if not candidate:
            continue
        key = candidate.lower()
        alias = _ALIASES.get(key)
        found = matcher.find_canonical_match(alias or candidate)
        if found:
            break
    if not found:
        return None, None

    # A count goes to the "(Absolute)" test, a percentage to the plain one.
    is_count = bool(unit and _COUNT_UNITS.search(unit.strip()))
    if is_count and "(Absolute)" not in found:
        absolute = matcher.find_canonical_match(f"{found} (Absolute)")
        info = matcher.get_test_info(found) or {}
        if absolute or (info.get("default_unit") or "").strip() == "%":
            found = absolute or found
    elif unit.strip() == "%" and found.endswith("(Absolute)"):
        plain = matcher.find_canonical_match(found.replace(" (Absolute)", ""))
        found = plain or found

    info = matcher.get_test_info(found) or {}
    category = (info.get("category") or "").lower() or None
    if category not in LAB_TEST_COMPONENT_CATEGORIES:
        category = None
    return found, category


# ---------- Units ----------

_UNIT_SYNONYMS = [
    (re.compile(r"^(?:x?10\s?(?:\^|E)?\s?9\s*/\s*L|x?10\s?(?:\^|E)?\s?3\s*/\s*[uμµ]L|K\s*/\s*[uμµ]L|thou\s*/\s*[uμµ]L)$", re.I), "x10E9/L"),
    (re.compile(r"^(?:x?10\s?(?:\^|E)?\s?12\s*/\s*L|x?10\s?(?:\^|E)?\s?6\s*/\s*[uμµ]L|M\s*/\s*[uμµ]L|mill\s*/\s*[uμµ]L)$", re.I), "x10E12/L"),
    (re.compile(r"^/\s*[uμµ]L$|^cells\s*/\s*[uμµ]L$", re.I), "/uL"),
    (re.compile(r"^(?:mg\s*/\s*dl)$", re.I), "mg/dL"),
    (re.compile(r"^(?:g\s*/\s*dl)$", re.I), "g/dL"),
    (re.compile(r"^(?:g\s*/\s*l)$", re.I), "g/L"),
    (re.compile(r"^(?:[uμµ]mol\s*/\s*l)$", re.I), "umol/L"),
    (re.compile(r"^(?:mmol\s*/\s*l)$", re.I), "mmol/L"),
    (re.compile(r"^(?:i?u\s*/\s*l)$", re.I), "U/L"),
    (re.compile(r"^(?:ng\s*/\s*ml)$", re.I), "ng/mL"),
    (re.compile(r"^(?:percent|%)$", re.I), "%"),
    (re.compile(r"^(?:fl)$", re.I), "fL"),
]


def norm_unit(unit: Optional[str]) -> str:
    unit = (unit or "").strip()
    for pattern, target in _UNIT_SYNONYMS:
        if pattern.match(unit):
            return target
    return unit


# Multipliers from the first unit to the second, per test where it differs.
_TEST_FACTORS = {
    "bilirubin": {("mg/dL", "umol/L"): 17.1},
    "creatinine": {("mg/dL", "umol/L"): 88.4},
    "glucose": {("mg/dL", "mmol/L"): 1 / 18.016},
    "cholesterol": {("mg/dL", "mmol/L"): 1 / 38.67},
    "ldl": {("mg/dL", "mmol/L"): 1 / 38.67},
    "hdl": {("mg/dL", "mmol/L"): 1 / 38.67},
    "triglyceride": {("mg/dL", "mmol/L"): 1 / 88.57},
    "urea": {("mg/dL", "mmol/L"): 1 / 6.006},
    "uric acid": {("mg/dL", "umol/L"): 59.48},
    "calcium": {("mg/dL", "mmol/L"): 1 / 4.008},
}
_GENERIC_FACTORS = {
    ("g/dL", "g/L"): 10.0,
    ("/uL", "x10E9/L"): 0.001,
    ("mg/dL", "mg/L"): 10.0,
}


def to_unit(value: float, unit: str, target: str, test: str = "") -> Optional[float]:
    """`value` in `unit` converted to `target`, or None when unknown."""
    a, b = norm_unit(unit), norm_unit(target)
    if a == b:
        return value
    tables: List[dict] = [_GENERIC_FACTORS]
    lower = test.lower()
    for key, table in _TEST_FACTORS.items():
        if key in lower:
            tables.insert(0, table)
    for table in tables:
        if (a, b) in table:
            return value * table[(a, b)]
        if (b, a) in table:
            return value / table[(b, a)]
    return None


def parse_range(text: str) -> Tuple[Optional[float], Optional[float]]:
    """'3.5-5.2' -> (3.5, 5.2); '<5' -> (None, 5); '>=60' -> (60, None)."""
    text = (text or "").replace(" ", "").replace("–", "-")
    m = re.match(r"^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$", text)
    if m:
        return float(m.group(1)), float(m.group(2))
    m = re.match(r"^(<=?|≤)(\d+(?:\.\d+)?)$", text)
    if m:
        return None, float(m.group(2))
    m = re.match(r"^(>=?|≥)(\d+(?:\.\d+)?)$", text)
    if m:
        return float(m.group(2)), None
    return None, None
