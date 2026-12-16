"""v1_3_pedido_tempo_fila

Revision ID: 4c8e2f0b5d11
Revises: 3b7d1e9a4c10
Create Date: 2026-12-16 01:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "4c8e2f0b5d11"
down_revision: str | Sequence[str] | None = "3b7d1e9a4c10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Adiciona colunas de tempo estimado de produção e flags da fila automática em pedidos."""
    with op.batch_alter_table("pedidos", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "tempo_estimado_producao_dias",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("3"),
            )
        )
        batch_op.add_column(
            sa.Column(
                "movido_automaticamente_fila",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "fila_automatica_suprimida",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.create_check_constraint(
            "ck_pedidos_tempo_producao_range",
            "tempo_estimado_producao_dias >= 0 AND tempo_estimado_producao_dias <= 365",
        )


def downgrade() -> None:
    """Remove colunas e constraint de tempo estimado e fila automática da tabela pedidos."""
    with op.batch_alter_table("pedidos", schema=None) as batch_op:
        batch_op.drop_constraint("ck_pedidos_tempo_producao_range", type_="check")
        batch_op.drop_column("fila_automatica_suprimida")
        batch_op.drop_column("movido_automaticamente_fila")
        batch_op.drop_column("tempo_estimado_producao_dias")
