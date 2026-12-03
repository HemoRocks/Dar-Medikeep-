"""FAMILY: locked clinic PDFs are opened with the birth date or a typed password."""

import io
from datetime import date

import pytest
from fastapi import UploadFile
from pypdf import PdfReader, PdfWriter
from starlette.datastructures import Headers

from app.core.http.error_handling import MedicalRecordsAPIException
from app.family.pdf_unlock import (
    PASSWORD_REQUIRED,
    PASSWORD_WRONG,
    birth_date_passwords,
    unlock_pdf_bytes,
    unlock_uploaded_pdf,
)

BIRTH = date(1985, 3, 7)


def _pdf(password=None, owner_only=False) -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    if owner_only:
        writer.encrypt(user_password="", owner_password="owner", algorithm="AES-128")
    elif password:
        writer.encrypt(user_password=password, algorithm="AES-128")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _upload(data: bytes, name="report.pdf") -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=name,
        headers=Headers({"content-type": "application/pdf"}),
    )


def test_birth_date_is_written_ddmmyyyy():
    assert birth_date_passwords(BIRTH) == ["07031985"]
    assert birth_date_passwords(None) == []


def test_unlocked_pdf_is_returned_as_is():
    data = _pdf()
    assert unlock_pdf_bytes(data, ["07031985"]) is data


def test_pdf_locked_only_for_editing_is_kept_as_is():
    data = _pdf(owner_only=True)
    assert unlock_pdf_bytes(data, []) is data


def test_birth_date_opens_the_pdf_and_the_copy_has_no_password():
    unlocked = unlock_pdf_bytes(_pdf("07031985"), ["07031985"])
    reader = PdfReader(io.BytesIO(unlocked))
    assert not reader.is_encrypted
    assert len(reader.pages) == 1


def test_wrong_passwords_give_none():
    assert unlock_pdf_bytes(_pdf("secret"), ["07031985"]) is None


@pytest.mark.asyncio
async def test_upload_unlocked_with_birth_date():
    file = await unlock_uploaded_pdf(_upload(_pdf("07031985")), birth_date=BIRTH)
    data = await file.read()
    assert not PdfReader(io.BytesIO(data)).is_encrypted
    assert file.filename == "report.pdf"
    assert file.content_type == "application/pdf"


@pytest.mark.asyncio
async def test_upload_asks_for_password_when_birth_date_fails():
    with pytest.raises(MedicalRecordsAPIException) as exc:
        await unlock_uploaded_pdf(_upload(_pdf("secret")), birth_date=BIRTH)
    assert exc.value.error_code == PASSWORD_REQUIRED
    assert exc.value.http_status_code == 422


@pytest.mark.asyncio
async def test_typed_password_opens_it_and_a_wrong_one_says_so():
    file = await unlock_uploaded_pdf(
        _upload(_pdf("secret")), birth_date=BIRTH, typed_password="secret"
    )
    assert not PdfReader(io.BytesIO(await file.read())).is_encrypted

    with pytest.raises(MedicalRecordsAPIException) as exc:
        await unlock_uploaded_pdf(
            _upload(_pdf("secret")), birth_date=BIRTH, typed_password="nope"
        )
    assert exc.value.error_code == PASSWORD_WRONG


@pytest.mark.asyncio
async def test_other_files_pass_through():
    upload = _upload(b"hello", name="note.txt")
    assert await unlock_uploaded_pdf(upload, birth_date=BIRTH) is upload
