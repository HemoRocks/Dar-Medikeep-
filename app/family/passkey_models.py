"""FAMILY: passkeys (WebAuthn credentials) that sign a user in."""

from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
)

from app.models.base import Base, get_utc_now


class FamilyPasskey(Base):
    """One passkey of a user, such as the one saved on a phone or laptop."""

    __tablename__ = "family_passkeys"
    __table_args__ = (
        UniqueConstraint("credential_id", name="uq_family_passkeys_credential_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    credential_id = Column(LargeBinary, nullable=False)
    public_key = Column(LargeBinary, nullable=False)
    sign_count = Column(BigInteger, nullable=False, default=0, server_default="0")
    # Comma-separated hints such as "internal,hybrid"
    transports = Column(String(200), nullable=True)
    name = Column(String(100), nullable=False)

    created_at = Column(DateTime, default=get_utc_now, nullable=False)
    last_used_at = Column(DateTime, nullable=True)
