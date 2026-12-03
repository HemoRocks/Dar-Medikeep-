"""FAMILY: open password-protected clinic PDFs on upload.

UAE clinics usually lock emailed reports with the patient's birth date
written as DDMMYYYY. When a locked PDF is uploaded we try that first; if it
does not open, the upload is refused with PDF_PASSWORD_REQUIRED (or
PDF_PASSWORD_WRONG when the person already typed one) and the app asks for
the password, then sends the file again with it.

The unlocked copy is what gets stored, so the file opens in the app, in
reports and in Paperless without anyone needing the password again. The
password itself is never stored or logged.
"""

from __future__ import annotations

import io
from datetime import date
from typing import Iterable, Optional

from fastapi import UploadFile
from starlette.datastructures import Headers

from app.core.http.error_handling import MedicalRecordsAPIException
from app.core.logging.config import get_logger

logger = get_logger(__name__, "app")

PASSWORD_REQUIRED = "PDF_PASSWORD_REQUIRED"
PASSWORD_WRONG = "PDF_PASSWORD_WRONG"


def birth_date_passwords(birth_date: Optional[date]) -> list[str]:
    """Passwords clinics derive from a birth date, most common first."""
    if not birth_date:
        return []
    return [birth_date.strftime("%d%m%Y")]


def _is_pdf(file: UploadFile, head: bytes) -> bool:
    name = (file.filename or "").lower()
    return head.startswith(b"%PDF") or name.endswith(".pdf")


def unlock_pdf_bytes(data: bytes, passwords: Iterable[str]) -> Optional[bytes]:
    """Return the PDF without its password, the original bytes when it is not
    locked, or None when none of the passwords open it."""
    from pypdf import PdfReader, PdfWriter

    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception:
        return data  # Not a PDF we can read: let the normal upload handle it
    if not reader.is_encrypted:
        return data

    # Locked only against editing or printing: it already opens for everyone,
    # so keep the clinic's original file untouched.
    try:
        if reader.decrypt(""):
            return data
    except Exception:
        pass

    for password in passwords:
        if not password:
            continue
        try:
            if not reader.decrypt(password):
                continue
        except Exception:
            continue
        writer = PdfWriter(clone_from=reader)
        out = io.BytesIO()
        writer.write(out)
        return out.getvalue()
    return None


def _password_error(typed_password: Optional[str]) -> MedicalRecordsAPIException:
    logger.info(
        "Locked PDF needs a password",
        extra={"family_pdf_password_typed": bool(typed_password)},
    )
    return MedicalRecordsAPIException(
        error_code=PASSWORD_WRONG if typed_password else PASSWORD_REQUIRED,
        http_status_code=422,
        message=(
            "That password did not open the PDF."
            if typed_password
            else "This PDF is locked with a password."
        ),
    )


def unlock_pdf_for_patient(
    db, data: bytes, patient_id: int, typed_password: Optional[str] = None
) -> bytes:
    """Unlocked PDF bytes for a patient's file (used by the lab report reader)."""
    from app.models.patient import Patient

    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    passwords = [typed_password] if typed_password else []
    passwords += birth_date_passwords(patient.birth_date if patient else None)
    unlocked = unlock_pdf_bytes(data, passwords)
    if unlocked is None:
        raise _password_error(typed_password)
    return unlocked


async def unlock_uploaded_pdf(
    file: UploadFile,
    *,
    birth_date: Optional[date],
    typed_password: Optional[str] = None,
) -> UploadFile:
    """Return an UploadFile the rest of the upload code can use unchanged."""
    data = await file.read()
    await file.seek(0)
    if not _is_pdf(file, data[:8]):
        return file

    passwords = [typed_password] if typed_password else []
    passwords += birth_date_passwords(birth_date)
    unlocked = unlock_pdf_bytes(data, passwords)

    if unlocked is None:
        raise _password_error(typed_password)

    if unlocked is data:
        return file

    logger.info("Unlocked a password-protected PDF before saving it")
    return UploadFile(
        file=io.BytesIO(unlocked),
        size=len(unlocked),
        filename=file.filename,
        headers=Headers({"content-type": file.content_type or "application/pdf"}),
    )
