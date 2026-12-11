"""FAMILY: health data that does not fit the Vitals table.

Sleep, steps, distance, active calories, exercise, heart rate variability,
resting heart rate, body fat, VO2 max, water and food, as Health Connect
gives them. See app/family/health_metrics.py for what each kind holds.
"""

from sqlalchemy import (
    JSON,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)

from app.models.base import Base, get_utc_now


class FamilyHealthMetric(Base):
    """One reading, one day's total, or one session (a night's sleep, a walk)."""

    __tablename__ = "family_health_metrics"
    __table_args__ = (
        UniqueConstraint(
            "patient_id", "kind", "start_time", name="uq_family_health_metrics_reading"
        ),
        Index("ix_family_health_metrics_patient_kind_day", "patient_id", "kind", "day"),
    )

    id = Column(Integer, primary_key=True)
    patient_id = Column(
        Integer,
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # steps, distance, active_calories, hydration, nutrition, hrv,
    # resting_heart_rate, body_fat, vo2_max, sleep, exercise
    kind = Column(String(40), nullable=False)
    # the day it counts for (a night's sleep counts for the morning it ends)
    day = Column(Date, nullable=False)
    # local wall time, like Vitals.recorded_date; a day's total starts at 00:00
    start_time = Column(DateTime, nullable=False)
    end_time = Column(DateTime, nullable=True)
    value = Column(Float, nullable=False)
    unit = Column(String(20), nullable=False)
    # sleep stages, exercise type, food breakdown
    details = Column(JSON, nullable=True)
    source = Column(String(40), nullable=False, default="health_connect")
    device = Column(String(200), nullable=True)
    created_at = Column(DateTime, default=get_utc_now, nullable=False)
    updated_at = Column(DateTime, default=get_utc_now, onupdate=get_utc_now, nullable=False)


class FamilyHealthConnectRecord(Base):
    """A Health Connect record already imported for a person.

    Health Connect gives each record an id and a last-changed time. Keeping
    them lets a repeated upload be skipped by id, an edited record replace
    the row it made, and a record deleted on the phone be removed here.
    `recorded` is the local time the row was saved under.
    """

    __tablename__ = "family_health_connect_records"
    __table_args__ = (
        UniqueConstraint(
            "patient_id", "record_id", name="uq_family_health_connect_records_record"
        ),
    )

    id = Column(Integer, primary_key=True)
    patient_id = Column(
        Integer,
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    record_id = Column(String(64), nullable=False)
    kind = Column(String(40), nullable=False)
    recorded = Column(DateTime, nullable=False)
    # Health Connect's lastModifiedTime in epoch milliseconds
    version = Column(String(40), nullable=True)
    created_at = Column(DateTime, default=get_utc_now, nullable=False)
