"""add_rewards_rider_stage_and_crate_slots

Revision ID: 1281e3e26414
Revises: f868b256180a
Create Date: 2026-12-20 22:15:44.378647

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '1281e3e26414'
down_revision: Union[str, None] = 'f868b256180a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    crate_type_enum = sa.Enum('PURE_VEG_JAIN', 'NON_VEG_HALAL', name='crate_type_enum')
    pickup_status_enum = sa.Enum('LOADED', 'COLLECTED', name='pickup_status_enum')
    bind = op.get_bind()
    crate_type_enum.create(bind, checkfirst=True)
    pickup_status_enum.create(bind, checkfirst=True)

    op.add_column('city_run_batches', sa.Column('rider_stage', sa.Integer(), server_default='0', nullable=False))
    op.add_column('pickup_tokens', sa.Column('crate_type', crate_type_enum, server_default='NON_VEG_HALAL', nullable=False))
    op.add_column('pickup_tokens', sa.Column('slot_number', sa.Integer(), server_default='1', nullable=False))
    op.add_column('pickup_tokens', sa.Column('status', pickup_status_enum, server_default='LOADED', nullable=False))
    op.add_column('pod_orders', sa.Column('student_rewards_applied', sa.Boolean(), server_default=sa.text('false'), nullable=False))

    # Backfill existing seeded rows accurately
    op.execute(
        """
        UPDATE pickup_tokens
        SET crate_type = CASE
            WHEN LOWER(crate_label) LIKE '%pure veg%' OR LOWER(crate_label) LIKE '%jain%'
            THEN 'PURE_VEG_JAIN'::crate_type_enum
            ELSE 'NON_VEG_HALAL'::crate_type_enum
        END,
        status = CASE
            WHEN collected_at IS NOT NULL THEN 'COLLECTED'::pickup_status_enum
            ELSE 'LOADED'::pickup_status_enum
        END
        """
    )
    op.execute("UPDATE pickup_tokens SET slot_number = 4 WHERE token_code = '#PU-TAG-08'")
    op.execute("UPDATE city_run_batches SET rider_stage = 2 WHERE status = 'DISPATCHED'")

    op.alter_column('city_run_batches', 'rider_stage', server_default=None)
    op.alter_column('pickup_tokens', 'crate_type', server_default=None)
    op.alter_column('pickup_tokens', 'slot_number', server_default=None)
    op.alter_column('pickup_tokens', 'status', server_default=None)
    op.alter_column('pod_orders', 'student_rewards_applied', server_default=None)


def downgrade() -> None:
    op.drop_column('pod_orders', 'student_rewards_applied')
    op.drop_column('pickup_tokens', 'status')
    op.drop_column('pickup_tokens', 'slot_number')
    op.drop_column('pickup_tokens', 'crate_type')
    op.drop_column('city_run_batches', 'rider_stage')
    bind = op.get_bind()
    sa.Enum('LOADED', 'COLLECTED', name='pickup_status_enum').drop(bind, checkfirst=True)
    sa.Enum('PURE_VEG_JAIN', 'NON_VEG_HALAL', name='crate_type_enum').drop(bind, checkfirst=True)
