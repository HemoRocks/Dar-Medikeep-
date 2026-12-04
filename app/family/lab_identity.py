"""FAMILY: whose report is this?

A family imports many reports at once, and a father's and a son's reports
can sit in the same folder with similar names. The report's own header says
who it is for (name, date of birth, or age on the report date); this module
compares that with the family members the user can see.

match():  "match" | "mismatch" | "unknown" for one patient.
best():   the family member the report most likely belongs to.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date
from typing import Dict, Iterable, Optional

from app.family.generic_lab_parser import parse_date

_NAME = re.compile(
    r"(?:Patient\s*Name|Patient|Name)\s*[:\-]?\s*"
    r"(?:(?:Mr|Mrs|Ms|Miss|Mst|Master|Baby|Dr)\.?\s+)?"
    r"(?P<name>[A-Za-z][A-Za-z' .\-]{2,60}?)"
    r"(?=\s{2,}|\s+(?:DOB|Age|Member|MR|Gender|Sex|Lab|Reg|Registered|Visit|Sample|ID)\b|\s*$)",
    re.IGNORECASE | re.MULTILINE,
)
_DOB = re.compile(
    r"(?:DOB|Date\s*of\s*Birth|Birth\s*Date)[^\d]{0,30}"
    r"(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}|\d{4}-\d{1,2}-\d{1,2})",
    re.IGNORECASE,
)
_AGE = re.compile(r"Age\s*(?:/\s*(?:Sex|Gender))?\s*:?\s*(\d)\s?(\d)?\s*(?:Y|Yrs?|Years?|/)", re.IGNORECASE)

_SKIP_TOKENS = {"mr", "mrs", "ms", "mst", "miss", "master", "baby", "dr", "al", "el", "bin", "bint", "abu"}


def _tokens(name: str) -> set:
    name = unicodedata.normalize("NFKD", name or "").lower()
    out = set()
    for token in re.findall(r"[a-z]+", name):
        if token in _SKIP_TOKENS or len(token) < 2:
            continue
        # Muhammad / Mohammed / Mohamed spell the same name
        token = re.sub(r"^m[uo]h+am+[ae]d$", "muhammad", token)
        out.add(token)
    return out


def read_identity(text: str, report_date: Optional[str]) -> Dict:
    """What the report header says about the person."""
    head = "\n".join(text.splitlines()[:60])
    name = None
    for match in _NAME.finditer(head):
        candidate = match.group("name").strip(" .-")
        if len(_tokens(candidate)) >= 1 and not re.match(r"^(?:of|no)\b", candidate, re.I):
            name = candidate
            break
    dob = None
    m = _DOB.search(head)
    if m:
        dob = parse_date(m.group(1))
    age = None
    m = _AGE.search(head)
    if m:
        age = int(m.group(1) + (m.group(2) or ""))
    return {"name": name, "birth_date": dob, "age": age, "report_date": report_date}


def _age_on(birth: date, day: date) -> int:
    return day.year - birth.year - ((day.month, day.day) < (birth.month, birth.day))


def match(identity: Dict, patient) -> str:
    """'match', 'mismatch' or 'unknown' for one patient record."""
    birth = getattr(patient, "birth_date", None)
    if identity.get("birth_date") and birth:
        return "match" if identity["birth_date"] == birth.isoformat() else "mismatch"

    if identity.get("age") is not None and birth and identity.get("report_date"):
        try:
            on = date.fromisoformat(identity["report_date"])
            if abs(_age_on(birth, on) - identity["age"]) > 1:
                return "mismatch"
        except ValueError:
            pass

    report_tokens = _tokens(identity.get("name") or "")
    if not report_tokens:
        return "unknown"
    first = _tokens(getattr(patient, "first_name", "") or "")
    last = _tokens(getattr(patient, "last_name", "") or "")
    if first and not (first & report_tokens):
        return "mismatch"
    if first & report_tokens or last & report_tokens:
        return "match"
    return "unknown"


def best(identity: Dict, patients: Iterable) -> Optional[int]:
    """The id of the one family member that matches, if exactly one does."""
    hits = [p.id for p in patients if match(identity, p) == "match"]
    return hits[0] if len(hits) == 1 else None
