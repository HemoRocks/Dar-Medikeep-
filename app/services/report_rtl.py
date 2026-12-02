"""Right-to-left (Arabic) support for PDF reports and trend charts.

ReportLab and matplotlib draw characters one by one, left to right, in the
order they are stored. Arabic needs two extra steps before drawing:

1. Shaping: each letter takes its joined form (initial, medial, final or
   isolated). ``arabic_reshaper`` swaps letters for their presentation forms,
   which any font with Arabic Presentation Forms-B glyphs can draw.
2. Reordering: the Unicode bidi algorithm turns logical order (the order the
   text is typed) into visual order (left to right on the page), keeping runs
   of Latin letters and numbers readable. ``python-bidi`` does this.

Paragraphs must be wrapped into lines in logical order, then each line is
reordered on its own; otherwise the first line of a long note would show the
end of the text. ``RTLParagraph`` does exactly that.

The direction is set per report with ``rtl_context`` and read through a
ContextVar, so concurrent reports in other languages are not affected.
"""

import re
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator, List, Tuple

from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.platypus import Paragraph, Table, TableStyle

from app.core.logging.config import get_logger

logger = get_logger(__name__, "app")

try:
    import arabic_reshaper

    # The pure-Python algorithm mirrors brackets in RTL runs; the faster
    # bidi.get_display (Rust) in python-bidi 0.6 does not.
    from bidi.algorithm import get_display

    _reshaper = arabic_reshaper.ArabicReshaper(
        configuration={"delete_harakat": False, "support_ligatures": True}
    )
    _RTL_LIBS_AVAILABLE = True
except ImportError:  # pragma: no cover - only when the optional libs are missing
    _reshaper = None
    get_display = None
    _RTL_LIBS_AVAILABLE = False

# Languages whose reports are laid out right to left.
RTL_LANGUAGES = frozenset({"ar"})

# Hebrew, Arabic, Syriac, Thaana, NKo and the Arabic presentation forms.
_RTL_CHARS = re.compile(r"[֐-ࣿיִ-﷿ﹰ-﻿]")

_rtl_active: ContextVar[bool] = ContextVar("report_rtl_active", default=False)


def is_rtl_language(language: str) -> bool:
    return language in RTL_LANGUAGES


def rtl_active() -> bool:
    return _rtl_active.get()


@contextmanager
def rtl_context(language: str) -> Iterator[bool]:
    """Turn RTL handling on for the current report when the language needs it."""
    enabled = is_rtl_language(language) and _RTL_LIBS_AVAILABLE
    if is_rtl_language(language) and not _RTL_LIBS_AVAILABLE:
        logger.warning(
            "arabic-reshaper / python-bidi are not installed; "
            "Arabic text in PDF reports will not be joined or reordered."
        )
    token = _rtl_active.set(enabled)
    try:
        yield enabled
    finally:
        _rtl_active.reset(token)


def shape(text: str) -> str:
    """Join Arabic letters (logical order kept). No-op outside RTL reports."""
    if not text or not rtl_active():
        return text
    return _reshaper.reshape(text)


def has_rtl(text: str) -> bool:
    return bool(text) and _RTL_CHARS.search(text) is not None


def visual(text: str) -> str:
    """Shape and reorder one line of plain text for left-to-right drawing.

    Text without any right-to-left letters (a blood type such as "O+", a
    number, a brand name) is left alone, so it reads as typed.
    """
    if not text or not rtl_active() or not has_rtl(text):
        return text
    return get_display(_reshaper.reshape(text), base_dir="R")


def _visual_line_words(words: List[str]) -> List[str]:
    """Reorder an already shaped line given as a list of words."""
    line = " ".join(words)
    if not has_rtl(line):
        return words
    return get_display(line, base_dir="R").split(" ")


def _visual_fragment(text: str) -> str:
    """Reorder one styled run inside a right-to-left line.

    Runs are laid out right to left, so spaces that separated this run from
    the previous one move to its other side.
    """
    if has_rtl(text):
        return get_display(text, base_dir="R")
    core = text.strip(" ")
    if not core:
        return text
    leading = len(text) - len(text.lstrip(" "))
    trailing = len(text) - len(text.rstrip(" "))
    return " " * trailing + core + " " * leading


class RTLParagraph(Paragraph):
    """Paragraph that lays out Arabic right to left when RTL is active.

    Outside an RTL report it behaves exactly like ReportLab's Paragraph.
    """

    def __init__(self, text: Any, style=None, *args, **kwargs):
        self._rtl = rtl_active()
        if self._rtl:
            if isinstance(text, str):
                text = shape(text)
            if style is not None and style.alignment == TA_LEFT:
                style = style.clone(style.name + "-rtl", alignment=TA_RIGHT)
        super().__init__(text, style, *args, **kwargs)

    def breakLines(self, width):
        bl = super().breakLines(width)
        if getattr(self, "_rtl", False):
            _reorder_lines(bl)
        return bl


def _reorder_lines(bl) -> None:
    """Turn wrapped lines from logical into visual order, in place."""
    if bl.kind == 0:
        bl.lines = [
            (extra, _visual_line_words(list(words))) for extra, words in bl.lines
        ]
        return
    for line in bl.lines:
        words = getattr(line, "words", None)
        if not words:
            continue
        if not any(has_rtl(getattr(frag, "text", "") or "") for frag in words):
            continue
        for frag in words:
            text = getattr(frag, "text", None)
            if text:
                frag.text = _visual_fragment(text)
        line.words = list(reversed(words))


_ALIGN_SWAP = {"LEFT": "RIGHT", "RIGHT": "LEFT"}


def mirror_rows(data: List[List[Any]]) -> List[List[Any]]:
    """Reverse each table row so the first column sits on the right."""
    return [list(reversed(row)) if isinstance(row, (list, tuple)) else row for row in data]


def mirror_style_commands(commands, ncols: int) -> List[Tuple]:
    """Mirror TableStyle column coordinates and swap LEFT/RIGHT alignment."""

    def flip(col: int) -> int:
        absolute = col if col >= 0 else ncols + col
        return ncols - 1 - absolute

    mirrored = []
    for cmd in commands:
        cmd = tuple(cmd)
        if len(cmd) >= 3 and isinstance(cmd[1], tuple) and isinstance(cmd[2], tuple):
            name, (sc, sr), (ec, er), *rest = cmd
            new_sc, new_ec = flip(ec), flip(sc)
            if name == "ALIGN" and rest:
                rest = [_ALIGN_SWAP.get(str(rest[0]).upper(), rest[0]), *rest[1:]]
            mirrored.append((name, (new_sc, sr), (new_ec, er), *rest))
        else:
            mirrored.append(cmd)
    return mirrored


class RTLTable(Table):
    """Table that mirrors its columns and shapes plain string cells when RTL.

    Only data passed in by our own code is mirrored. ReportLab builds split
    halves with ``normalizedData=1`` from already mirrored data, and applies
    their styles without going through setStyle.
    """

    def __init__(self, data, *args, **kwargs):
        self._rtl_mirrored = False
        if not kwargs.get("normalizedData") and rtl_active():
            data = mirror_rows(
                [
                    [visual(cell) if isinstance(cell, str) else cell for cell in row]
                    for row in data
                ]
            )
            if kwargs.get("colWidths"):
                kwargs["colWidths"] = list(reversed(kwargs["colWidths"]))
            style = kwargs.pop("style", None)
            self._rtl_mirrored = True
            super().__init__(data, *args, **kwargs)
            if style is not None:
                self.setStyle(style)
            return
        super().__init__(data, *args, **kwargs)

    def setStyle(self, tblstyle):
        if getattr(self, "_rtl_mirrored", False):
            commands = (
                tblstyle.getCommands()
                if isinstance(tblstyle, TableStyle)
                else list(tblstyle)
            )
            tblstyle = TableStyle(mirror_style_commands(commands, self._ncols))
        super().setStyle(tblstyle)


__all__ = [
    "RTL_LANGUAGES",
    "RTLParagraph",
    "RTLTable",
    "has_rtl",
    "is_rtl_language",
    "mirror_rows",
    "mirror_style_commands",
    "rtl_active",
    "rtl_context",
    "shape",
    "visual",
]
