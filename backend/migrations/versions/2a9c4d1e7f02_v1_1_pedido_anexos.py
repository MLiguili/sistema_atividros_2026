"""v1_1_pedido_anexos

Revision ID: 2a9c4d1e7f02
Revises: 0b7a9f3950c1
Create Date: 2026-12-15 16:45:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "2a9c4d1e7f02"
down_revision: str | Sequence[str] | None = "0b7a9f3950c1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Cria tabela pedido_anexos e índice parcial de capa única."""
    op.create_table(
        "pedido_anexos",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pedido_id", sa.Integer(), nullable=False),
        sa.Column("tipo", sa.Enum("imagem", "video", name="tipoanexo"), nullable=False),
        sa.Column("nome_original", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=100), nullable=False),
        sa.Column("tamanho_bytes", sa.Integer(), nullable=False),
        sa.Column("caminho_arquivo", sa.String(length=500), nullable=False),
        sa.Column("caminho_miniatura", sa.String(length=500), nullable=True),
        sa.Column("largura", sa.Integer(), nullable=True),
        sa.Column("altura", sa.Integer(), nullable=True),
        sa.Column("eh_capa", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("tamanho_bytes > 0", name="ck_pedido_anexos_tamanho_pos"),
        sa.CheckConstraint("tipo != 'video' OR NOT eh_capa", name="ck_pedido_anexos_video_sem_capa"),
        sa.ForeignKeyConstraint(["pedido_id"], ["pedidos.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("caminho_arquivo"),
        sa.UniqueConstraint("caminho_miniatura"),
    )
    with op.batch_alter_table("pedido_anexos", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_pedido_anexos_criado_em"), ["criado_em"], unique=False)
        batch_op.create_index(batch_op.f("ix_pedido_anexos_pedido_id"), ["pedido_id"], unique=False)

    op.create_index(
        "uq_pedido_anexos_capa_unica",
        "pedido_anexos",
        ["pedido_id"],
        unique=True,
        sqlite_where=sa.text("eh_capa = 1"),
        postgresql_where=sa.text("eh_capa = true"),
    )


def downgrade() -> None:
    """Remove tabela pedido_anexos e índice parcial de capa única."""
    op.drop_index("uq_pedido_anexos_capa_unica", table_name="pedido_anexos")
    with op.batch_alter_table("pedido_anexos", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_pedido_anexos_pedido_id"))
        batch_op.drop_index(batch_op.f("ix_pedido_anexos_criado_em"))

    op.drop_table("pedido_anexos")
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        sa.Enum(name="tipoanexo").drop(bind, checkfirst=True)
