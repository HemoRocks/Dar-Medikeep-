"""Gzip for API JSON and the web app's JS/CSS/HTML.

The server runs uvicorn directly (no reverse proxy on the NAS), so nothing
compressed responses before. JSON and JS shrink 70-90%, which matters on
mobile data and slow Wi-Fi. Files that are already compressed (images,
PDFs, archives, DICOM, fonts) are skipped so the NAS CPU is not wasted.
"""

from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

EXCLUDED = DEFAULT_EXCLUDED_CONTENT_TYPES + (
    "application/pdf",
    "application/dicom",
    "application/octet-stream",
    "application/x-7z-compressed",
    "application/wasm-gz",
    "image/*",
)
MINIMUM_SIZE = 1024  # smaller bodies gain nothing


def add_compression(app) -> None:
    app.add_middleware(
        GZipMiddleware,
        minimum_size=MINIMUM_SIZE,
        compresslevel=6,
        exclude_content_types=EXCLUDED,
    )
