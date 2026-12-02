"""Right-to-left (Arabic) layout in PDF reports."""

import pytest
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.platypus import TableStyle

from app.services.custom_report_pdf_generator import CustomReportPDFGenerator
from app.services.report_rtl import (
    RTLParagraph,
    RTLTable,
    has_rtl,
    mirror_style_commands,
    rtl_active,
    rtl_context,
    visual,
)

WORD = "مرحبا"  # "hello", logical order


def _is_presentation_form(ch: str) -> bool:
    return 0xFE70 <= ord(ch) <= 0xFEFF or 0xFB50 <= ord(ch) <= 0xFDFF


class TestContext:
    def test_only_rtl_languages_turn_it_on(self):
        with rtl_context("en"):
            assert not rtl_active()
        with rtl_context("ar"):
            assert rtl_active()
        assert not rtl_active()

    def test_visual_is_a_no_op_outside_rtl(self):
        assert visual(WORD) == WORD


class TestVisual:
    def test_arabic_is_joined_and_reversed(self):
        with rtl_context("ar"):
            out = visual(WORD)
        assert all(_is_presentation_form(ch) for ch in out)
        # The first letter typed (meem) is drawn last, on the right
        assert out[-1] in "ﻣﻡ"

    def test_text_without_arabic_is_left_alone(self):
        with rtl_context("ar"):
            assert visual("O+") == "O+"
            assert visual("Metformin 500 mg") == "Metformin 500 mg"

    def test_brackets_are_mirrored_in_arabic_runs(self):
        with rtl_context("ar"):
            out = visual(f"({WORD})")
        assert out[0] == "(" and out[-1] == ")"

    def test_has_rtl(self):
        assert has_rtl(WORD)
        assert not has_rtl("abc 123")


class TestParagraph:
    def test_left_aligned_styles_become_right_aligned(self):
        style = getSampleStyleSheet()["Normal"]
        assert style.alignment == TA_LEFT
        with rtl_context("ar"):
            para = RTLParagraph(WORD, style)
        assert para.style.alignment == TA_RIGHT
        assert style.alignment == TA_LEFT  # shared style untouched

    def test_long_text_keeps_reading_order_across_lines(self):
        """The first line holds the start of the text, not its end."""
        words = [f"{WORD}{i}" for i in range(40)]
        style = getSampleStyleSheet()["Normal"]
        with rtl_context("ar"):
            para = RTLParagraph(" ".join(words), style)
            para.wrap(150, 10000)
        first_line = para.blPara.lines[0][1]
        last_line = para.blPara.lines[-1][1]
        assert any(w.startswith("0") or w.endswith("0") for w in first_line)
        assert any("39" in w or "93" in w for w in last_line)

    def test_paragraph_is_unchanged_for_ltr(self):
        style = getSampleStyleSheet()["Normal"]
        para = RTLParagraph("hello world", style)
        para.wrap(200, 100)
        assert para.blPara.lines[0][1] == ["hello", "world"]
        assert para.style.alignment == TA_LEFT


class TestTable:
    def test_columns_are_mirrored(self):
        with rtl_context("ar"):
            table = RTLTable([["a", "b", "c"]], colWidths=[10, 20, 30])
        assert table._cellvalues[0] == ["c", "b", "a"]
        assert table._colWidths == [30, 20, 10]

    def test_ltr_table_is_unchanged(self):
        table = RTLTable([["a", "b"]], colWidths=[10, 20])
        assert table._cellvalues[0] == ["a", "b"]

    def test_style_commands_are_mirrored(self):
        cmds = [
            ("BACKGROUND", (0, 0), (0, -1), "grey"),
            ("ALIGN", (0, 0), (-1, -1), "LEFT"),
            ("FONTNAME", (1, 0), (2, 0), "Helvetica"),
        ]
        assert mirror_style_commands(cmds, 3) == [
            ("BACKGROUND", (2, 0), (2, -1), "grey"),
            ("ALIGN", (0, 0), (2, -1), "RIGHT"),
            ("FONTNAME", (0, 0), (1, 0), "Helvetica"),
        ]

    def test_set_style_mirrors_only_rtl_tables(self):
        with rtl_context("ar"):
            table = RTLTable([["a", "b"]])
            table.setStyle(TableStyle([("ALIGN", (0, 0), (0, 0), "LEFT")]))
        # Column 0 of the logical table is drawn as column 1, aligned right
        assert table._cellStyles[0][1].alignment == "RIGHT"
        assert table._cellStyles[0][0].alignment != "RIGHT"


@pytest.mark.asyncio
async def test_arabic_report_builds(tmp_path):
    data = {
        "report_title": "Custom Medical Report",
        "generation_date": "2026-01-01T10:00:00",
        "language": "ar",
        "patient": {"first_name": "أحمد", "last_name": "محمد", "blood_type": "O+"},
        "include_patient_info": True,
        "data": {
            "medications": [
                {
                    "id": 1,
                    "medication_name": "Metformin",
                    "dosage": "500 ملغ",
                    "status": "active",
                    "notes": " ".join([WORD] * 60),
                }
            ]
        },
    }
    pdf = await CustomReportPDFGenerator().generate_pdf(data)
    assert pdf.startswith(b"%PDF")
    assert not rtl_active()
