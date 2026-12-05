"""FAMILY: readings from Apple Health and Samsung Health exports.

Neither app has a web API: their data stays on the phone. Both can export it
as a file, and that file is what this reads:

- Apple Health: Health app > profile picture > Export All Health Data gives
  export.zip with apple_health_export/export.xml inside.
- Samsung Health: Settings > Download personal data gives a folder of CSV
  files (com.samsung.health.weight.<time>.csv and so on); zip the folder, or
  pick the CSV files themselves.

What is kept, as rows for the Vitals page (stored in the units the Vitals
table uses: lbs, inches, Fahrenheit, mg/dL):

- one row per blood pressure reading, and one per blood glucose reading;
- one row per day for the rest: weight, height, BMI, resting heart rate,
  oxygen saturation, breathing rate and body temperature.

Watches record heart rate every few minutes; a day's resting heart rate (or,
without one, the median of that day's readings) is what a doctor asks for.
"""

from __future__ import annotations

import csv
import io
import os
import re
import statistics
import zipfile
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Dict, Iterable, List, Optional, Tuple
from xml.etree.ElementTree import iterparse

APPLE = "apple_health"
SAMSUNG = "samsung_health"
HEALTH_CONNECT = "health_connect"
BEURER = "beurer_health_manager"

SOURCE_NAMES = {
    APPLE: "Apple Health",
    SAMSUNG: "Samsung Health",
    HEALTH_CONNECT: "Health Connect",
    BEURER: "Beurer HealthManager Pro",
}

KINDS = (
    "blood_pressure",
    "blood_glucose",
    "weight",
    "height",
    "bmi",
    "heart_rate",
    "oxygen_saturation",
    "respiratory_rate",
    "temperature",
)


@dataclass
class Reading:
    recorded: datetime
    values: Dict[str, float] = field(default_factory=dict)
    device: Optional[str] = None


@dataclass
class HealthData:
    source: Optional[str] = None
    readings: List[Reading] = field(default_factory=list)
    counts: Dict[str, int] = field(default_factory=dict)
    files_read: int = 0

    @property
    def first(self) -> Optional[datetime]:
        return min((r.recorded for r in self.readings), default=None)

    @property
    def last(self) -> Optional[datetime]:
        return max((r.recorded for r in self.readings), default=None)


class NotAHealthExport(ValueError):
    pass


# ---------- Units ----------


def _kg_to_lb(kg: float) -> float:
    return kg * 2.2046226218


def _to_lb(value: float, unit: str) -> Optional[float]:
    unit = (unit or "kg").lower()
    if unit in ("kg",):
        return _kg_to_lb(value)
    if unit in ("lb", "lbs"):
        return value
    if unit == "g":
        return _kg_to_lb(value / 1000)
    if unit == "st":
        return value * 14
    return None


def _to_in(value: float, unit: str) -> Optional[float]:
    unit = (unit or "cm").lower()
    return {
        "cm": value / 2.54,
        "m": value * 100 / 2.54,
        "in": value,
        "ft": value * 12,
        "mm": value / 25.4,
    }.get(unit)


def _to_f(value: float, unit: str) -> Optional[float]:
    unit = (unit or "degC").lower()
    if unit in ("degc", "c", "°c"):
        return value * 9 / 5 + 32
    if unit in ("degf", "f", "°f"):
        return value
    return None


def _glucose_mg_dl(value: float, unit: str) -> Optional[float]:
    unit = (unit or "").lower()
    if unit.startswith("mmol"):
        return value * 18.016
    if unit.startswith("mg"):
        return value
    # no unit: a value under 35 is mmol/L
    return value * 18.016 if value < 35 else value


def _round(kind: str, value: float):
    if kind in ("blood_pressure", "heart_rate", "respiratory_rate"):
        return int(round(value))
    return round(value, 1)


# Readings outside these are typing mistakes or sensor glitches.
_SANE = {
    "systolic_bp": (50, 260),
    "diastolic_bp": (30, 180),
    "heart_rate": (25, 250),
    "blood_glucose": (20, 800),
    "weight": (2, 900),
    "height": (12, 100),
    "bmi": (8, 90),
    "oxygen_saturation": (50, 100),
    "respiratory_rate": (4, 60),
    "temperature": (90, 110),
}


def _sane(column: str, value: Optional[float]) -> bool:
    if value is None:
        return False
    low, high = _SANE[column]
    return low <= value <= high


# ---------- Turning raw records into rows ----------


class _Collector:
    """Gathers raw records, then builds the rows."""

    def __init__(self):
        self.bp: Dict[datetime, Dict[str, float]] = defaultdict(dict)
        self.bp_device: Dict[datetime, str] = {}
        self.glucose: List[Tuple[datetime, float, Optional[str]]] = []
        # per day: column -> list of (time, value)
        self.daily: Dict[str, Dict[str, List[Tuple[datetime, float]]]] = defaultdict(
            lambda: defaultdict(list)
        )
        self.resting_days: set = set()

    def bp_part(self, when: datetime, column: str, value: float, device=None):
        if _sane(column, value):
            self.bp[when][column] = value
            if device:
                self.bp_device[when] = device

    def add_glucose(self, when: datetime, mg_dl: Optional[float], device=None):
        if _sane("blood_glucose", mg_dl):
            self.glucose.append((when, mg_dl, device))

    def add_daily(self, when: datetime, column: str, value: Optional[float], resting=False):
        if not _sane(column, value):
            return
        day = when.date().isoformat()
        if column == "heart_rate":
            key = "resting_heart_rate" if resting else "heart_rate"
            if resting:
                self.resting_days.add(day)
            self.daily[day][key].append((when, value))
            return
        self.daily[day][column].append((when, value))

    def build(self) -> Tuple[List[Reading], Dict[str, int]]:
        readings: List[Reading] = []
        counts: Dict[str, int] = defaultdict(int)

        for when, parts in self.bp.items():
            if "systolic_bp" in parts and "diastolic_bp" in parts:
                values = {
                    "systolic_bp": int(round(parts["systolic_bp"])),
                    "diastolic_bp": int(round(parts["diastolic_bp"])),
                }
                if _sane("heart_rate", parts.get("heart_rate")):
                    values["heart_rate"] = int(round(parts["heart_rate"]))
                readings.append(Reading(when, values, self.bp_device.get(when)))
                counts["blood_pressure"] += 1

        seen = set()
        for when, mg_dl, device in self.glucose:
            if when in seen:
                continue
            seen.add(when)
            readings.append(Reading(when, {"blood_glucose": round(mg_dl, 1)}, device))
            counts["blood_glucose"] += 1

        for day, columns in self.daily.items():
            values: Dict[str, float] = {}
            last_time: Optional[datetime] = None
            for column, items in columns.items():
                items.sort()
                if column == "heart_rate" and day in self.resting_days:
                    continue
                if column in ("weight", "height", "bmi", "temperature"):
                    value = items[-1][1]
                elif column in ("heart_rate", "resting_heart_rate"):
                    value = statistics.median(v for _, v in items)
                else:
                    value = statistics.mean(v for _, v in items)
                out = "heart_rate" if column == "resting_heart_rate" else column
                values[out] = _round(out, value)
                counts[out] += 1
                if last_time is None or items[-1][0] > last_time:
                    last_time = items[-1][0]
            if values and last_time:
                readings.append(Reading(last_time, values))

        readings.sort(key=lambda r: r.recorded)
        return readings, dict(counts)


# ---------- Apple Health ----------

_APPLE_DATE = re.compile(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})")

_APPLE_TYPES = {
    "HKQuantityTypeIdentifierBloodPressureSystolic": "systolic_bp",
    "HKQuantityTypeIdentifierBloodPressureDiastolic": "diastolic_bp",
    "HKQuantityTypeIdentifierBloodGlucose": "blood_glucose",
    "HKQuantityTypeIdentifierBodyMass": "weight",
    "HKQuantityTypeIdentifierHeight": "height",
    "HKQuantityTypeIdentifierBodyMassIndex": "bmi",
    "HKQuantityTypeIdentifierRestingHeartRate": "resting_heart_rate",
    "HKQuantityTypeIdentifierHeartRate": "heart_rate",
    "HKQuantityTypeIdentifierOxygenSaturation": "oxygen_saturation",
    "HKQuantityTypeIdentifierRespiratoryRate": "respiratory_rate",
    "HKQuantityTypeIdentifierBodyTemperature": "temperature",
}


def _apple_time(text: str) -> Optional[datetime]:
    # "2024-03-05 08:12:34 +0400": the phone's own clock time is what we keep
    m = _APPLE_DATE.match(text or "")
    if not m:
        return None
    return datetime.strptime(m.group(1), "%Y-%m-%d %H:%M:%S")


def read_apple_xml(stream, collector: _Collector) -> int:
    """Reads export.xml record by record (it can be hundreds of MB)."""
    records = 0
    root = None
    depth = 0
    for event, elem in iterparse(stream, events=("start", "end")):
        if event == "start":
            if root is None:
                root = elem
            depth += 1
            continue
        depth -= 1
        if depth == 1 and root is not None:
            # a finished top-level element: drop it so memory stays flat
            root.clear()
        if elem.tag != "Record":
            continue
        column = _APPLE_TYPES.get(elem.get("type", ""))
        if column:
            when = _apple_time(elem.get("startDate"))
            try:
                value = float(elem.get("value"))
            except (TypeError, ValueError):
                value = None
            if when and value is not None:
                records += 1
                unit = elem.get("unit") or ""
                device = elem.get("sourceName")
                if column in ("systolic_bp", "diastolic_bp"):
                    collector.bp_part(when, column, value, device)
                elif column == "blood_glucose":
                    collector.add_glucose(when, _glucose_mg_dl(value, unit), device)
                elif column == "weight":
                    collector.add_daily(when, "weight", _to_lb(value, unit))
                elif column == "height":
                    collector.add_daily(when, "height", _to_in(value, unit))
                elif column == "temperature":
                    collector.add_daily(when, "temperature", _to_f(value, unit))
                elif column == "oxygen_saturation":
                    collector.add_daily(when, column, value * 100 if value <= 1 else value)
                elif column == "resting_heart_rate":
                    collector.add_daily(when, "heart_rate", value, resting=True)
                else:
                    collector.add_daily(when, column, value)
        elem.clear()
    return records


# ---------- Samsung Health ----------

_SAMSUNG_KINDS = [
    ("blood_pressure", "blood_pressure"),
    ("blood_glucose", "blood_glucose"),
    ("oxygen_saturation", "oxygen_saturation"),
    ("body_temperature", "temperature"),
    ("heart_rate", "heart_rate"),
    (".weight.", "weight"),
    (".height.", "height"),
]

_OFFSET = re.compile(r"UTC([+-])(\d{2}):?(\d{2})")


def samsung_kind(filename: str) -> Optional[str]:
    name = os.path.basename(filename).lower()
    if not name.startswith("com.samsung") or not name.endswith(".csv"):
        return None
    for needle, kind in _SAMSUNG_KINDS:
        if needle in name:
            # skip per-minute "binning" and other helper tables
            if re.search(r"(binning|raw|_data\.)", name):
                return None
            return kind
    return None


def _samsung_time(row: Dict[str, str]) -> Optional[datetime]:
    text = row.get("start_time") or row.get("create_time") or row.get("update_time")
    if not text:
        return None
    try:
        when = datetime.strptime(text[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    m = _OFFSET.search(row.get("time_offset") or "")
    if m:
        delta = timedelta(hours=int(m.group(2)), minutes=int(m.group(3)))
        when = when + delta if m.group(1) == "+" else when - delta
    return when


def _num(row: Dict[str, str], *names) -> Optional[float]:
    for name in names:
        text = (row.get(name) or "").strip()
        if text:
            try:
                return float(text)
            except ValueError:
                continue
    return None


def read_samsung_csv(text: str, kind: str, collector: _Collector) -> int:
    lines = text.splitlines()
    # line 1 names the table ("com.samsung.health.weight,6302012,3")
    if lines and lines[0].startswith("com.samsung") and len(lines) > 1:
        lines = lines[1:]
    reader = csv.reader(lines)
    try:
        header = next(reader)
    except StopIteration:
        return 0
    # "com.samsung.health.heart_rate.start_time" -> "start_time"
    names = [h.strip().rsplit(".", 1)[-1] for h in header]
    device = "Samsung Health"
    records = 0
    for raw in reader:
        row = dict(zip(names, raw))
        when = _samsung_time(row)
        if not when:
            continue
        records += 1
        if kind == "blood_pressure":
            collector.bp_part(when, "systolic_bp", _num(row, "systolic"), device)
            collector.bp_part(when, "diastolic_bp", _num(row, "diastolic"), device)
            pulse = _num(row, "pulse")
            if pulse is not None:
                collector.bp_part(when, "heart_rate", pulse, device)
        elif kind == "blood_glucose":
            value = _num(row, "glucose")
            if value is not None:
                # Samsung keeps glucose in mmol/L
                collector.add_glucose(when, _glucose_mg_dl(value, "mmol/L"), device)
        elif kind == "weight":
            weight = _num(row, "weight")
            if weight is not None:
                collector.add_daily(when, "weight", _kg_to_lb(weight))
            height = _num(row, "height")
            if height:
                collector.add_daily(when, "height", _to_in(height, "cm"))
        elif kind == "height":
            height = _num(row, "height")
            if height:
                collector.add_daily(when, "height", _to_in(height, "cm"))
        elif kind == "heart_rate":
            collector.add_daily(when, "heart_rate", _num(row, "heart_rate"))
        elif kind == "oxygen_saturation":
            collector.add_daily(when, "oxygen_saturation", _num(row, "spo2", "oxygen_saturation"))
        elif kind == "temperature":
            collector.add_daily(when, "temperature", _to_f(_num(row, "temperature") or 0, "degC"))
    return records


# ---------- Any file ----------


def _decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-16", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def read_files(items: Iterable[Tuple[str, object]]) -> HealthData:
    """items: (file name, path or bytes). Zips are opened and searched."""
    collector = _Collector()
    data = HealthData()

    def take(name: str, opener):
        lower = name.lower()
        if lower.endswith("export.xml") or (lower.endswith(".xml") and "cda" not in lower):
            with opener() as stream:
                head = stream.read(4096)
            if b"HealthData" not in head and b"HKQuantity" not in head:
                return
            with opener() as stream:
                read_apple_xml(stream, collector)
            data.source = data.source or APPLE
            data.files_read += 1
            return
        if lower.endswith(".csv"):
            with opener() as stream:
                text = _decode(stream.read())
            if is_beurer_csv(text):
                read_beurer_csv(text, collector)
                data.source = data.source or BEURER
                data.files_read += 1
                return
        kind = samsung_kind(name)
        if kind:
            with opener() as stream:
                read_samsung_csv(_decode(stream.read()), kind, collector)
            data.source = data.source or SAMSUNG
            data.files_read += 1

    for name, content in items:
        def open_outer(content=content):
            if isinstance(content, (bytes, bytearray)):
                return io.BytesIO(content)
            return open(content, "rb")

        with open_outer() as probe:
            is_zip = zipfile.is_zipfile(probe)
        if is_zip:
            with open_outer() as handle, zipfile.ZipFile(handle) as archive:
                for info in archive.infolist():
                    if info.is_dir():
                        continue
                    take(info.filename, lambda info=info, archive=archive: archive.open(info))
        else:
            take(name, open_outer)

    if not data.files_read:
        raise NotAHealthExport(
            "No Apple Health, Samsung Health or Beurer data found in the file."
        )
    data.readings, data.counts = collector.build()
    return data


# ---------- Beurer HealthManager Pro (CSV export) ----------

# The export is ";"-separated and made of blocks: "User details", then one
# block per measurement ("Blood pressure", "Weight", "Blood glucose", ...),
# each a title line, a header line starting "Date;Time;..." and rows, ended
# by a blank line. Summary blocks ("Whole day", "Morning", ...) have no Date
# column and are skipped. Dates are DD/MM/YYYY (MM/DD/YYYY is recognised
# when a day above 12 shows it).

_BEURER_DATE = re.compile(r"^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$")
_UNIT_IN_HEADER = re.compile(r"\(([^)]+)\)|\[([^\]]+)\]")


def is_beurer_csv(text: str) -> bool:
    head = text.lstrip("\ufeff")[:4000]
    return bool(
        re.search(r"^Date;Time;", head, re.M | re.I)
        and ("User details" in head or "HealthManager" in head or re.search(r"^Date;Time;Sys;Dia", head, re.M | re.I))
    )


def _beurer_blocks(text: str):
    lines = [line.strip() for line in text.lstrip("\ufeff").splitlines()]
    i = 0
    while i < len(lines):
        if lines[i].lower().startswith("date;time;"):
            title = lines[i - 1] if i and ";" not in lines[i - 1] else ""
            header = [h.strip() for h in lines[i].split(";")]
            rows = []
            i += 1
            while i < len(lines) and lines[i] and ";" in lines[i]:
                rows.append([c.strip() for c in lines[i].split(";")])
                i += 1
            yield title, header, rows
        i += 1


def _beurer_day_first(blocks) -> bool:
    for _, _, rows in blocks:
        for row in rows:
            m = _BEURER_DATE.match(row[0]) if row else None
            if not m or len(m.group(1)) == 4:
                continue
            a, b = int(m.group(1)), int(m.group(2))
            if a > 12:
                return True
            if b > 12:
                return False
    return True


def _beurer_time(date: str, clock: str, day_first: bool) -> Optional[datetime]:
    m = _BEURER_DATE.match(date)
    if not m:
        return None
    a, b, c = m.groups()
    if len(a) == 4:
        year, month, day = int(a), int(b), int(c)
    elif day_first:
        day, month, year = int(a), int(b), int(c)
    else:
        month, day, year = int(a), int(b), int(c)
    if year < 100:
        year += 2000
    hour, minute = 0, 0
    t = re.match(r"^(\d{1,2}):(\d{2})", clock or "")
    if t:
        hour, minute = int(t.group(1)), int(t.group(2))
    try:
        return datetime(year, month, day, hour, minute)
    except ValueError:
        return None


def _beurer_num(text: str) -> Optional[float]:
    m = re.search(r"-?\d+(?:[.,]\d+)?", text or "")
    return float(m.group(0).replace(",", ".")) if m else None


def _beurer_unit(header: str, cell: str) -> str:
    m = _UNIT_IN_HEADER.search(header)
    if m:
        return (m.group(1) or m.group(2)).strip()
    m = re.search(r"[A-Za-z/%°]+$", cell or "")
    return m.group(0) if m else ""


def read_beurer_csv(text: str, collector: _Collector) -> int:
    blocks = list(_beurer_blocks(text))
    day_first = _beurer_day_first(blocks)
    taken = 0
    for title, header, rows in blocks:
        names = [h.lower() for h in header]
        title_l = title.lower()

        def col(*keys):
            for key in keys:
                for idx, name in enumerate(names):
                    if name == key or name.startswith(key + " ") or name.startswith(key + "("):
                        return idx
            return None

        sys_i, dia_i, pulse_i = col("sys", "systolic"), col("dia", "diastolic"), col("pulse")
        weight_i, bmi_i = col("weight"), col("bmi")
        glucose_i = col("glucose", "blood glucose", "blood sugar")
        if glucose_i is None and "glucose" in title_l:
            glucose_i = col("value")
        temp_i = col("temperature", "temp")
        spo2_i = col("spo2", "oxygen", "oxygen saturation")

        for row in rows:
            when = _beurer_time(row[0], row[1] if len(row) > 1 else "", day_first)
            if not when:
                continue
            get = lambda i: _beurer_num(row[i]) if i is not None and i < len(row) else None
            sys_v, dia_v = get(sys_i), get(dia_i)
            if sys_v is not None and dia_v is not None:
                collector.bp_part(when, "systolic_bp", sys_v, "Beurer")
                collector.bp_part(when, "diastolic_bp", dia_v, "Beurer")
                if get(pulse_i) is not None:
                    collector.bp_part(when, "heart_rate", get(pulse_i), "Beurer")
                taken += 1
                continue
            if get(pulse_i) is not None:
                collector.add_daily(when, "heart_rate", get(pulse_i))
                taken += 1
            if get(weight_i) is not None:
                unit = _beurer_unit(header[weight_i], row[weight_i])
                collector.add_daily(when, "weight", _to_lb(get(weight_i), unit or "kg"))
                taken += 1
            if get(bmi_i) is not None:
                collector.add_daily(when, "bmi", get(bmi_i))
            if get(glucose_i) is not None:
                unit = _beurer_unit(header[glucose_i], row[glucose_i]) or title
                collector.add_glucose(when, _glucose_mg_dl(get(glucose_i), unit), "Beurer")
                taken += 1
            if get(temp_i) is not None:
                unit = _beurer_unit(header[temp_i], row[temp_i])
                value = get(temp_i)
                collector.add_daily(when, "temperature", _to_f(value, unit or ("degF" if value > 50 else "degC")))
                taken += 1
            if get(spo2_i) is not None:
                collector.add_daily(when, "oxygen_saturation", get(spo2_i))
                taken += 1
    return taken


# ---------- Android Health Connect (the Dar phone app) ----------

# What the phone app sends: one dict per Health Connect record, times already
# in the phone's local time (no zone), units as Health Connect gives them.
#   {"type": "weight", "time": "2026-12-04T07:50:00", "value": 78.4, "unit": "kg"}
#   {"type": "blood_pressure", "time": ..., "systolic": 128, "diastolic": 82}
#   {"type": "heart_rate", "time": ..., "value": 64, "resting": true}
# Samsung Health writes into Health Connect, so this is how its readings reach
# Dar without an export file.


def _connect_time(text) -> Optional[datetime]:
    try:
        when = datetime.fromisoformat(str(text).replace("Z", ""))
    except (TypeError, ValueError):
        return None
    return when.replace(tzinfo=None, microsecond=0)


def _float(value) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def read_connect_records(records: Iterable[Dict]) -> HealthData:
    collector = _Collector()
    for record in records:
        when = _connect_time(record.get("time"))
        if when is None:
            continue
        kind = record.get("type")
        device = (record.get("device") or None)
        value = _float(record.get("value"))
        unit = record.get("unit") or ""
        if kind == "blood_pressure":
            systolic, diastolic = _float(record.get("systolic")), _float(record.get("diastolic"))
            if systolic is not None and diastolic is not None:
                collector.bp_part(when, "systolic_bp", systolic, device)
                collector.bp_part(when, "diastolic_bp", diastolic, device)
        elif kind == "blood_glucose" and value is not None:
            collector.add_glucose(when, _glucose_mg_dl(value, unit or "mmol/L"), device)
        elif kind == "weight" and value is not None:
            collector.add_daily(when, "weight", _to_lb(value, unit or "kg"))
        elif kind == "height" and value is not None:
            collector.add_daily(when, "height", _to_in(value, unit or "m"))
        elif kind == "heart_rate" and value is not None:
            collector.add_daily(when, "heart_rate", value, resting=bool(record.get("resting")))
        elif kind == "oxygen_saturation" and value is not None:
            collector.add_daily(when, "oxygen_saturation", value)
        elif kind == "respiratory_rate" and value is not None:
            collector.add_daily(when, "respiratory_rate", value)
        elif kind == "temperature" and value is not None:
            collector.add_daily(when, "temperature", _to_f(value, unit or "degC"))
    data = HealthData(source=HEALTH_CONNECT)
    data.readings, data.counts = collector.build()
    data.files_read = 1
    return data
