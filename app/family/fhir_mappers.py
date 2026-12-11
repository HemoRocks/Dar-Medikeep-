"""FAMILY: more FHIR resource types for the health record import.

Upstream maps Condition, AllergyIntolerance and medications. Patient portals
(and tools such as Fasten Health or Mere Medical that export FHIR bundles)
also carry lab results and vaccines, so these two mappers add:

- Observation with category "laboratory" -> one lab_results row per result
  (value, unit, reference range, high/low flag, LOINC code).
- Immunization -> one immunizations row.

Other Observations (vital signs, social history, surveys) stay listed as not
supported (accepts() says no), since Vitals needs several Observations folded
into one reading.

Registered from ResourceMapperRegistry._register_defaults (FAMILY line).
"""

from typing import Any, List, Optional, Tuple, Union

from app.models.clinical import Immunization
from app.models.labs import LabResult
from app.schemas.immunization import ImmunizationCreate
from app.schemas.lab_result import LabResultCreate
from app.services.importers.mappers import _fhir as f
from app.services.importers.mappers.base_mapper import (
    BaseResourceMapper,
    MappedRecord,
    Skipped,
)

LOINC = "http://loinc.org"
CVX = "http://hl7.org/fhir/sid/cvx"
OBS_CATEGORY = "http://terminology.hl7.org/CodeSystem/observation-category"
INTERPRETATION = "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation"

NOT_LAB = (
    "Observations other than lab results (vital signs, surveys, social "
    "history) are not imported yet"
)

# FHIR Observation.status -> lab_results.status
LAB_STATUS = {
    "registered": "ordered",
    "preliminary": "in-progress",
    "final": "completed",
    "amended": "completed",
    "corrected": "completed",
    "cancelled": "cancelled",
}
# v3 ObservationInterpretation -> lab_results.labs_result
INTERPRETATION_RESULT = {
    "N": "normal",
    "A": "abnormal",
    "AA": "critical",
    "H": "high",
    "HH": "critical",
    "HU": "critical",
    "L": "low",
    "LL": "critical",
    "LU": "critical",
    "IND": "inconclusive",
}

MAX_NAME = 200
MAX_CODE = 50
MAX_UNIT = 50
MAX_RANGE_TEXT = 200
MAX_NOTES = 5000
MAX_SHORT = 50
MAX_LONG = 200

LAB_HASH_FIELDS = ("test_name", "test_code", "completed_date", "value", "unit")
IMM_HASH_FIELDS = ("vaccine_name", "date_administered", "dose_number", "lot_number")


def _categories(resource: dict) -> List[str]:
    """Lower-cased category codes of an Observation."""
    codes = []
    for concept in f.objects(resource.get("category")):
        code = f.code_for(concept, OBS_CATEGORY) or f.first_code(concept)
        if code:
            codes.append(code.lower())
    return codes


class LabObservationMapper(BaseResourceMapper):
    """Observation (laboratory) -> lab_results row."""

    RESOURCE_TYPE = "Observation"
    RECORD_TYPE = "lab_result"
    MODEL = LabResult
    CREATE_SCHEMA = LabResultCreate
    PATIENT_REFERENCE_FIELD = "subject"

    def accepts(self, resource: dict) -> bool:
        """Only lab results; the import lists other Observations as not supported."""
        return "laboratory" in _categories(resource)

    def map(self, resource: dict, bundle: dict) -> Union[MappedRecord, Skipped, None]:
        """Map one lab Observation; Skipped for other categories, None for errors."""
        status = (f.text(resource.get("status")) and resource["status"].lower()) or ""
        if status == "entered-in-error":
            return None
        if not self.accepts(resource):
            return Skipped(NOT_LAB)
        warnings: list = []
        name = f.name_for(resource.get("code"), warnings, "test name")
        if not name or len(name.strip()) < 2:
            return None
        code = f.whole_code(resource.get("code"), (LOINC,), MAX_CODE, warnings, "code")
        when = f.past_date(
            f.parse_date(f.period(resource, "effective")[0] or resource.get("issued")),
            warnings,
            "result date",
        )
        value, unit, value_text = self._value(resource, warnings)
        low, high, range_text = self._range(resource, warnings)
        notes = [n for n in (value_text, f.notes_text(resource)) if n]
        data = {
            "test_name": f.fit(name, MAX_NAME, warnings, "test name"),
            "test_code": code.upper() if code else None,
            "test_category": "blood work" if code or value is not None else "other",
            "status": LAB_STATUS.get(status, "completed"),
            "labs_result": self._interpretation(resource, value, low, high),
            "completed_date": when,
            "value": value,
            "unit": unit,
            "ref_range_min": low,
            "ref_range_max": high,
            "ref_range_text": range_text,
            "notes": f.fit("\n".join(notes) or None, MAX_NOTES, warnings, "notes"),
        }
        return MappedRecord(
            record_type=self.RECORD_TYPE,
            external_id=f.resource_id(resource),
            data=data,
            hash_parts=self.hash_parts_for_data(data),
            label=f"Observation/{f.resource_id(resource) or '?'}",
            warnings=warnings,
        )

    def hash_parts_for_row(self, row: Any) -> Tuple[Any, ...]:
        return tuple(getattr(row, name) for name in LAB_HASH_FIELDS)

    @staticmethod
    def _value(
        resource: dict, warnings: List[str]
    ) -> Tuple[Optional[float], Optional[str], Optional[str]]:
        """(number, unit, text) from valueQuantity, else a text or coded value."""
        quantity = f.obj(resource.get("valueQuantity"))
        if quantity:
            number = f.to_float(quantity.get("value"))
            unit = f.text(quantity.get("unit")) and quantity["unit"].strip()
            unit = unit or f.code_text(quantity.get("code"))
            comparator = f.text(quantity.get("comparator"))
            text = None
            if comparator and number is not None:
                text = f"Result: {quantity['comparator']}{f.number_text(quantity['value'])}"
            return number, f.fit(unit, MAX_UNIT, warnings, "unit"), text
        if f.text(resource.get("valueString")):
            return None, None, f"Result: {resource['valueString'].strip()}"
        concept = resource.get("valueCodeableConcept")
        if concept and f.display_for(concept):
            return None, None, f"Result: {f.display_for(concept)}"
        return None, None, None

    @staticmethod
    def _range(
        resource: dict, warnings: List[str]
    ) -> Tuple[Optional[float], Optional[float], Optional[str]]:
        """(low, high, text) of the first referenceRange."""
        ranges = f.objects(resource.get("referenceRange"))
        if not ranges:
            return None, None, None
        first = ranges[0]
        low = f.to_float(f.obj(first.get("low")).get("value"))
        high = f.to_float(f.obj(first.get("high")).get("value"))
        text = f.fit(f.text(first.get("text")) and first["text"], MAX_RANGE_TEXT, warnings, "range")
        return low, high, text

    @staticmethod
    def _interpretation(
        resource: dict,
        value: Optional[float],
        low: Optional[float],
        high: Optional[float],
    ) -> Optional[str]:
        """The file's flag, else high/low/normal from the range."""
        for concept in f.objects(resource.get("interpretation")):
            code = f.code_for(concept, INTERPRETATION) or f.first_code(concept)
            if code and code.upper() in INTERPRETATION_RESULT:
                return INTERPRETATION_RESULT[code.upper()]
        if value is None or (low is None and high is None):
            return None
        if high is not None and value > high:
            return "high"
        if low is not None and value < low:
            return "low"
        return "normal"


class ImmunizationMapper(BaseResourceMapper):
    """Immunization -> immunizations row."""

    RESOURCE_TYPE = "Immunization"
    RECORD_TYPE = "immunization"
    MODEL = Immunization
    CREATE_SCHEMA = ImmunizationCreate
    PATIENT_REFERENCE_FIELD = "patient"

    def map(self, resource: dict, bundle: dict) -> Union[MappedRecord, Skipped, None]:
        """Map one given vaccine; None for not-done, errors, or no name or date."""
        status = (f.text(resource.get("status")) and resource["status"].lower()) or ""
        if status in ("not-done", "entered-in-error"):
            return None
        warnings: list = []
        name = f.name_for(resource.get("vaccineCode"), warnings, "vaccine name")
        given = f.past_date(
            f.parse_date(resource.get("occurrenceDateTime")), warnings, "date given"
        )
        if not name or len(name.strip()) < 2 or given is None:
            return None
        dose = None
        for protocol in f.objects(resource.get("protocolApplied")):
            number = f.to_float(
                protocol.get("doseNumberPositiveInt", protocol.get("doseNumberString"))
            )
            if number is not None and number >= 1 and number == int(number):
                dose = int(number)
                break
        manufacturer = f.obj(resource.get("manufacturer")).get("display")
        location = f.obj(resource.get("location")).get("display")
        data = {
            "vaccine_name": f.fit(name, MAX_LONG, warnings, "vaccine name"),
            "date_administered": given,
            "dose_number": dose,
            "lot_number": f.fit(resource.get("lotNumber"), MAX_SHORT, warnings, "lot"),
            "manufacturer": f.fit(manufacturer, MAX_LONG, warnings, "manufacturer"),
            "site": f.fit(f.display_for(resource.get("site")), 100, warnings, "site"),
            "route": f.fit(f.display_for(resource.get("route")), MAX_SHORT, warnings, "route"),
            "expiration_date": f.parse_date(resource.get("expirationDate")),
            "location": f.fit(location, MAX_LONG, warnings, "location"),
            "notes": f.fit(f.notes_text(resource), MAX_NOTES, warnings, "notes"),
        }
        return MappedRecord(
            record_type=self.RECORD_TYPE,
            external_id=f.resource_id(resource),
            data=data,
            hash_parts=self.hash_parts_for_data(data),
            label=f"Immunization/{f.resource_id(resource) or '?'}",
            warnings=warnings,
            source_codes={"cvx": c}
            if (c := f.code_for(resource.get("vaccineCode"), CVX))
            else {},
        )

    def hash_parts_for_row(self, row: Any) -> Tuple[Any, ...]:
        return tuple(getattr(row, name) for name in IMM_HASH_FIELDS)


def register_family_mappers(registry) -> None:
    """Add the family mappers to a ResourceMapperRegistry."""
    registry.register(LabObservationMapper())
    registry.register(ImmunizationMapper())
