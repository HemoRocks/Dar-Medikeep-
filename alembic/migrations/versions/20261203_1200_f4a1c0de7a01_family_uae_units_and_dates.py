"""FAMILY: switch existing users to metric units and day/month/year dates

The family edition is used in the UAE. Users created before the regional
defaults (app/family/regional_defaults.py) still have upstream's imperial
units and US dates; move them over. Nobody in the family chose imperial on
purpose, so this is safe to do once.

Revision ID: f4a1c0de7a01
Revises: c4d81f6a2e95
Create Date: 2026-12-03 12:00:00
"""

from alembic import op

revision = "f4a1c0de7a01"
down_revision = "c4d81f6a2e95"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        "UPDATE user_preferences SET unit_system = 'metric' "
        "WHERE unit_system = 'imperial'"
    )
    op.execute(
        "UPDATE user_preferences SET date_format = 'dmy' WHERE date_format = 'mdy'"
    )


def downgrade():
    # Data-only change; there is no record of who had which setting before.
    pass
