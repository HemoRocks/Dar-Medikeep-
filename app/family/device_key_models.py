"""FAMILY: fingerprint sign-in keys of the Dar Android app (app/family/device_keys.py)."""

from sqlalchemy import Column, DateTime, ForeignKey, Integer, LargeBinary, String

from app.models.base import Base, get_utc_now


class FamilyDeviceKey(Base):
    """A key kept in one phone's secure hardware, usable only after a fingerprint."""

    __tablename__ = "family_device_keys"

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    key_id = Column(String(64), nullable=False, unique=True, index=True)
    # the public half, X.509 SubjectPublicKeyInfo (DER), EC P-256
    public_key = Column(LargeBinary, nullable=False)
    name = Column(String(100), nullable=False)
    created_at = Column(DateTime, default=get_utc_now, nullable=False)
    last_used_at = Column(DateTime, nullable=True)
