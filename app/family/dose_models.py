"""FAMILY: dose log and missed-dose (caregiver) alert settings.

See app/family/doses.py for the API and app/family/missed_doses.py for the
per-minute checker that tells caregivers about doses nobody marked.
"""

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)

from app.models.base import Base, get_utc_now


class FamilyDoseLog(Base):
    """One scheduled dose that someone marked taken or skipped."""

    __tablename__ = "family_dose_logs"
    __table_args__ = (
        UniqueConstraint(
            "medication_id",
            "scheduled_date",
            "scheduled_time",
            name="uq_family_dose_logs_slot",
        ),
    )

    id = Column(Integer, primary_key=True)
    medication_id = Column(
        Integer, ForeignKey("medications.id", ondelete="CASCADE"), nullable=False
    )
    patient_id = Column(
        Integer,
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # facility-local date and "HH:MM" of the reminder slot
    scheduled_date = Column(Date, nullable=False)
    scheduled_time = Column(String(5), nullable=False)
    status = Column(String(10), nullable=False)  # taken, skipped
    recorded_by_user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    recorded_at = Column(DateTime, default=get_utc_now, nullable=False)


class FamilyCaregiverAlert(Base):
    """Tell this user when this person's dose goes unmarked for grace_minutes."""

    __tablename__ = "family_caregiver_alerts"
    __table_args__ = (
        UniqueConstraint("patient_id", "user_id", name="uq_family_caregiver_alerts"),
    )

    id = Column(Integer, primary_key=True)
    patient_id = Column(
        Integer,
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    grace_minutes = Column(Integer, nullable=False, default=60)
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=get_utc_now, nullable=False)
    updated_at = Column(DateTime, default=get_utc_now, onupdate=get_utc_now, nullable=False)
