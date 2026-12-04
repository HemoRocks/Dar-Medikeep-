"""FAMILY: read one lab report PDF into test results, page by page.

Used by the bulk import (app/family/lab_import.py) and, as a fallback, by the
single-report import (pdf_text_extraction_service, marked FAMILY).

- Each page is read as layout text, so each page keeps its own date.
- Pages whose results are a picture (text header, results pasted in as an
  image, as GMC Clinics' referral reports do) and fully scanned pages are read
  with OCR, when Tesseract is installed (it is in the Docker image).
- Medcare-style reports go to their own parser; everything else to the
  generic table parser.
"""

from __future__ import annotations

import io
import re
from typing import Dict, List, Optional

import pdfplumber

from app.core.logging.config import get_logger
from app.family.generic_lab_parser import (
    GenericTableLabParser,
    find_date,
    find_lab_name,
)
from app.family.uae_lab_parser import UaeHospitalLabParser
from app.services.lab_parsers.base_parser import LabTestResult

logger = get_logger(__name__, "app")

OCR_DPI = 300
OCR_TABLE_START = "Test  Result  Units  Reference Range"


def _ocr_available() -> bool:
    try:
        from app.services.pdf_text_extraction_service import pdf_extraction_service

        return bool(pdf_extraction_service.ocr_available)
    except Exception:
        return False


def _picture_regions(page) -> List[tuple]:
    """Images in the page body big enough to hold results (not logos at the
    top or signatures and stamps at the bottom)."""
    regions = []
    height, width = float(page.height), float(page.width)
    for image in page.images:
        top, bottom = float(image["top"]), float(image["bottom"])
        x0, x1 = float(image["x0"]), float(image["x1"])
        area = (x1 - x0) * (bottom - top)
        if top < height * 0.18 or bottom > height * 0.92:
            continue
        if area < width * height * 0.015 or (x1 - x0) < width * 0.4:
            continue
        regions.append((x0, top, x1, bottom))
    return regions


def _ocr_image(image) -> str:
    import pytesseract

    from app.services.pdf_text_extraction_service import pdf_extraction_service

    gray = image.convert("L")
    return pytesseract.image_to_string(
        gray, lang=pdf_extraction_service.ocr_lang, config="--psm 6"
    )


def _ocr_page(pdf_bytes: bytes, page_number: int, crop=None, page=None) -> str:
    """OCR one page (1-based), or just the given region of it."""
    from pdf2image import convert_from_bytes

    from app.services.pdf_text_extraction_service import get_poppler_path

    poppler = get_poppler_path()
    images = convert_from_bytes(
        pdf_bytes,
        dpi=OCR_DPI,
        first_page=page_number,
        last_page=page_number,
        poppler_path=str(poppler) if poppler else None,
    )
    if not images:
        return ""
    image = images[0]
    if crop and page is not None:
        scale = OCR_DPI / 72.0
        x0, top, x1, bottom = crop
        pad = 6
        image = image.crop(
            (
                max(0, int((x0 - pad) * scale)),
                max(0, int((top - pad) * scale)),
                min(image.width, int((x1 + pad) * scale)),
                min(image.height, int((bottom + pad) * scale)),
            )
        )
    return _ocr_image(image)


def _page_has_rows(text: str) -> bool:
    parser = GenericTableLabParser()
    if UaeHospitalLabParser().can_parse(text):
        return bool(UaeHospitalLabParser().parse(text))
    return parser.can_parse(text) and bool(parser.parse(text))


def _text_lines(page) -> int:
    text = page.extract_text() or ""
    return len([line for line in text.splitlines() if line.strip()])


def read_pages(pdf_bytes: bytes, use_ocr: Optional[bool] = None) -> Dict:
    """Layout text for each page, with OCR text added where results are a
    picture or the page is a scan."""
    if use_ocr is None:
        use_ocr = _ocr_available()
    pages: List[str] = []
    ocr_pages = 0
    needs_ocr = 0
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for number, page in enumerate(pdf.pages, start=1):
            try:
                text = page.extract_text(layout=True, x_tolerance=1.5) or ""
            except Exception:
                text = page.extract_text() or ""
            regions = _picture_regions(page)
            scanned = _text_lines(page) < 3 and bool(page.images)
            if regions and not scanned and _page_has_rows(text):
                regions = []  # the results are already text (a stamp or chart)
            if regions or scanned:
                needs_ocr += 1
                if use_ocr:
                    try:
                        if scanned:
                            text = _ocr_page(pdf_bytes, number)
                        else:
                            x0 = min(r[0] for r in regions)
                            top = min(r[1] for r in regions)
                            x1 = max(r[2] for r in regions)
                            bottom = max(r[3] for r in regions)
                            # The picture's own column header often reads
                            # badly, so start the table explicitly.
                            ocr = _ocr_page(
                                pdf_bytes, number, (x0, top, x1, bottom), page
                            )
                            text = f"{text}\n{OCR_TABLE_START}\n{ocr}"
                        ocr_pages += 1
                    except Exception as e:  # never fail the whole file
                        logger.warning(
                            "OCR of a lab report page failed",
                            extra={"page_number": number, "error": str(e)[:200]},
                        )
            pages.append(text)
    return {"pages": pages, "ocr_pages": ocr_pages, "needs_ocr": needs_ocr}


# Lines of a report's notes that look like a result row ("Note:- levels
# peak around 8 a.m.", "Deficiency: <20").
_NOT_A_UNIT = {"yrs", "years", "am", "a.m.", "pm", "p.m.", "-", "hrs"}
_NOT_A_NAME = re.compile(r"^(?:\d+[.)]\s|note\b|optimal\b|others?$|more\s+th[ae]n\b)", re.IGNORECASE)


def looks_like_note(result: LabTestResult) -> bool:
    name = (result.test_name or "").strip(" *")
    if not name or ":" in name or _NOT_A_NAME.match(name):
        return True
    if len(name.split()) > 8:
        return True
    return (result.unit or "").strip().lower() in _NOT_A_UNIT


def parse_pages(pages: List[str]) -> Dict:
    joined = "\n".join(pages)
    medcare = UaeHospitalLabParser()
    if medcare.can_parse(joined):
        results = medcare.parse(joined)
        lab = "Medcare"
    else:
        generic = GenericTableLabParser()
        results = generic.parse("\f".join(pages)) if generic.can_parse(joined) else []
        lab = find_lab_name(joined)
    results = [r for r in results if not looks_like_note(r)]
    return {
        "results": results,
        "lab_name": lab or find_lab_name(joined),
        "report_date": find_date(joined),
    }


def read_report(pdf_bytes: bytes, use_ocr: Optional[bool] = None) -> Dict:
    """{results: [LabTestResult], lab_name, report_date, ocr_pages,
    needs_ocr}"""
    read = read_pages(pdf_bytes, use_ocr=use_ocr)
    parsed = parse_pages(read["pages"])
    parsed["ocr_pages"] = read["ocr_pages"]
    parsed["needs_ocr"] = read["needs_ocr"]
    parsed["page_count"] = len(read["pages"])
    parsed["first_page"] = read["pages"][0] if read["pages"] else ""
    return parsed


def results_as_text(results: List[LabTestResult]) -> str:
    """The "Name: value unit (range) [flag]" lines the upstream review screen
    reads (same shape as pdf_text_extraction_service builds)."""
    lines = []
    for r in results:
        if r.value is None and r.qualitative_value and not r.qualitative_value.startswith(("<", ">")):
            lines.append(f"{r.test_name}: {r.qualitative_value}")
            continue
        value = r.qualitative_value if r.value is None else f"{r.value:g}"
        parts = [f"{r.test_name}:", value]
        if r.unit:
            parts.append(r.unit)
        if r.reference_range:
            parts.append(f"({r.reference_range})")
        if r.flag:
            parts.append(f"[{r.flag}]")
        lines.append(" ".join(parts))
    return "\n".join(lines)


__all__ = ["read_report", "read_pages", "parse_pages", "results_as_text"]
