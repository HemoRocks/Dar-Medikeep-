"""FAMILY: the phone's share sheet posts files to /share-target.

The service worker (frontend/public/service-worker.js) normally answers that
request itself. When it is not running yet (the very first share after
installing), the request reaches the server: send the person to the import
page instead of an error, where they can pick the file again.
"""

from fastapi import APIRouter
from fastapi.responses import RedirectResponse

router = APIRouter()


@router.post("/share-target", include_in_schema=False)
def share_target_fallback():
    return RedirectResponse("/lab-results/import", status_code=303)
