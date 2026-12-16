from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.session import obter_db
from app.models.cliente import Cliente
from app.models.estoque import Moldura
from app.models.pedido import (
    ItemPedido,
    ItemPedidoMoldura,
    Pedido,
    PedidoAnexo,
    PedidoEvento,
    StatusGeral,
    StatusProducao,
)
from app.schemas.pedido import (
    AtualizarPrazosPedido,
    AtualizarStatusPedido,
    AtualizarTempoProducaoPedido,
    ConfirmarBaixaEstoque,
    ContadoresStatusGeral,
    CriarPagamentoPedido,
    CriarPedido,
    EstornarPagamentoPedido,
    MolduraResumoPedido,
    RespostaBaixaEstoque,
    RespostaEventoPedido,
    RespostaPagamentoPedido,
    RespostaParametrosPedido,
    RespostaPedido,
    RespostaPedidoListagem,
    RespostaPedidosPaginados,
    RespostaPrevisaoBaixa,
)
from app.services.anexos import remover_arquivos_fisicos
from app.services.autenticacao import obter_usuario_atual
from app.services.datas import adicionar_dias_uteis, obter_data_atual_loja
from app.services.gerador_pdf import gerar_binary_pdf
from app.services.pedido import (
    atualizar_pedido_rascunho,
    atualizar_prazos_pedido,
    atualizar_status_pedido,
    atualizar_tempo_producao_pedido,
    carregar_pedido_completo,
    criar_novo_pedido,
    estornar_pagamento_pedido,
    obter_previsao_baixa_estoque,
    opcoes_carregamento_pedido,
    opcoes_carregamento_pedido_resumo,
    realizar_baixa_estoque_assistida,
    registrar_pagamento_pedido,
    sincronizar_fila_automatica_pedidos,
)

router = APIRouter(prefix="/pedidos", tags=["pedidos"])


@router.post("/", response_model=RespostaPedido, status_code=status.HTTP_201_CREATED)
async def criar_pedido(
    obj_in: CriarPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Cria um novo orçamento/pedido multi-item calculando valores sugeridos e totais no backend.
    """
    return await criar_novo_pedido(obj_in, db)


def _aplicar_filtros_pedidos(
    stmt,
    cliente_id: int | None = None,
    status_geral: StatusGeral | None = None,
    status_producao: StatusProducao | None = None,
    q: str | None = None,
):
    """
    Aplica filtros comuns de cliente, status e busca textual em consultas de pedidos.
    """
    if cliente_id is not None:
        stmt = stmt.where(Pedido.cliente_id == cliente_id)
    if status_geral is not None:
        stmt = stmt.where(Pedido.status_geral == status_geral)
    if status_producao is not None:
        stmt = stmt.where(Pedido.status_producao == status_producao)
    if q and q.strip():
        termo = f"%{q.strip().lower()}%"
        stmt = stmt.join(Pedido.cliente).where(
            or_(
                func.lower(Pedido.numero_pedido).like(termo),
                func.lower(Cliente.nome).like(termo),
                func.lower(Cliente.sobrenome).like(termo),
                func.lower(Cliente.nome + " " + Cliente.sobrenome).like(termo),
            )
        )
    return stmt


@router.get("/parametros", response_model=RespostaParametrosPedido)
async def obter_parametros_pedido(
    _=Depends(obter_usuario_atual),
):
    """
    Retorna os parâmetros operacionais padrão de validade e data atual da loja.
    """
    hoje_loja = obter_data_atual_loja()
    validade_dias_uteis = settings.validade_orcamento_dias_uteis
    return RespostaParametrosPedido(
        validade_orcamento_dias_uteis=validade_dias_uteis,
        data_hoje_loja=hoje_loja,
        validade_padrao_sugerida=adicionar_dias_uteis(hoje_loja, validade_dias_uteis),
    )


@router.get("/paginado", response_model=RespostaPedidosPaginados)
async def listar_pedidos_paginado(
    cliente_id: int | None = Query(default=None),
    status_geral: StatusGeral | None = Query(default=None),
    status_producao: StatusProducao | None = Query(default=None),
    q: str | None = Query(default=None, description="Busca por número do pedido ou nome do cliente"),
    limit: int = Query(default=20, ge=0, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Lista pedidos de forma paginada com DTO leve, ordenação determinística e contadores por status_geral.
    Quando limit=0, retorna apenas os contadores em uma única query GROUP BY sem buscar itens.
    """
    stmt_contadores = _aplicar_filtros_pedidos(
        select(Pedido.status_geral, func.count(Pedido.id)).group_by(Pedido.status_geral),
        cliente_id=cliente_id,
        status_geral=None,
        status_producao=status_producao,
        q=q,
    )
    linhas_contadores = (await db.execute(stmt_contadores)).all()

    mapa_contadores: dict[str, int] = {status_item.value: 0 for status_item in StatusGeral}
    for status_item, quantidade in linhas_contadores:
        chave = status_item.value if isinstance(status_item, StatusGeral) else str(status_item)
        if chave in mapa_contadores:
            mapa_contadores[chave] = int(quantidade)

    total_todos = sum(mapa_contadores.values())
    contadores = ContadoresStatusGeral(todos=total_todos, **mapa_contadores)
    total_filtrado = total_todos if status_geral is None else mapa_contadores[status_geral.value]

    if limit == 0:
        itens = []
        tem_mais = offset < total_filtrado
    else:
        if status_geral == StatusGeral.confirmado:
            await sincronizar_fila_automatica_pedidos(db)
        subq_capa = (
            select(PedidoAnexo.id)
            .where(PedidoAnexo.pedido_id == Pedido.id, PedidoAnexo.eh_capa.is_(True))
            .limit(1)
            .scalar_subquery()
        )
        stmt_itens = _aplicar_filtros_pedidos(
            select(Pedido, subq_capa.label("capa_anexo_id")).options(
                *opcoes_carregamento_pedido_resumo()
            ),
            cliente_id=cliente_id,
            status_geral=status_geral,
            status_producao=status_producao,
            q=q,
        )
        stmt_itens = stmt_itens.order_by(Pedido.criado_em.desc(), Pedido.id.desc()).limit(limit).offset(offset)
        linhas = (await db.execute(stmt_itens)).unique().all()
        mapa_molduras: dict[int, list[MolduraResumoPedido]] = {}
        pedido_ids = [pedido.id for pedido, _ in linhas]
        if pedido_ids:
            stmt_molduras = (
                select(
                    ItemPedido.pedido_id,
                    Moldura.id,
                    Moldura.codigo,
                    Moldura.caminho_miniatura,
                )
                .select_from(ItemPedidoMoldura)
                .join(ItemPedido, ItemPedidoMoldura.item_pedido_id == ItemPedido.id)
                .join(Moldura, ItemPedidoMoldura.moldura_id == Moldura.id)
                .where(ItemPedido.pedido_id.in_(pedido_ids))
                .order_by(
                    ItemPedido.pedido_id.asc(),
                    ItemPedido.id.asc(),
                    ItemPedidoMoldura.ordem.asc(),
                )
            )
            vistas: set[tuple[int, int]] = set()
            for ped_id, mold_id, codigo, caminho_min in (await db.execute(stmt_molduras)).all():
                chave = (ped_id, mold_id)
                if chave in vistas:
                    continue
                vistas.add(chave)
                mapa_molduras.setdefault(ped_id, []).append(
                    MolduraResumoPedido(
                        moldura_id=mold_id,
                        codigo=codigo,
                        url_miniatura=f"/estoque/molduras/{mold_id}/miniatura" if caminho_min else None,
                    )
                )

        itens = [
            RespostaPedidoListagem.model_validate(pedido).model_copy(
                update={
                    "capa_anexo_id": capa_id,
                    "molduras_resumo": mapa_molduras.get(pedido.id, []),
                }
            )
            for pedido, capa_id in linhas
        ]
        tem_mais = (offset + len(itens)) < total_filtrado

    return RespostaPedidosPaginados(
        itens=itens,
        total=total_filtrado,
        limit=limit,
        offset=offset,
        tem_mais=tem_mais,
        contadores_geral=contadores,
    )


@router.get("/", response_model=list[RespostaPedido])
async def listar_pedidos(
    cliente_id: int | None = Query(default=None),
    status_geral: StatusGeral | None = Query(default=None),
    status_producao: StatusProducao | None = Query(default=None),
    q: str | None = Query(default=None, description="Busca por número do pedido ou nome do cliente"),
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Lista pedidos com filtros server-side por cliente, status e busca textual.
    """
    if status_geral in (None, StatusGeral.confirmado):
        await sincronizar_fila_automatica_pedidos(db)
    stmt = _aplicar_filtros_pedidos(
        select(Pedido).options(*opcoes_carregamento_pedido()),
        cliente_id=cliente_id,
        status_geral=status_geral,
        status_producao=status_producao,
        q=q,
    )
    stmt = stmt.order_by(Pedido.criado_em.desc(), Pedido.id.desc())
    resultado = await db.execute(stmt)
    return resultado.scalars().unique().all()


@router.get("/{pedido_id}", response_model=RespostaPedido)
async def obter_pedido(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Retorna os detalhes completos de um pedido específico.
    """
    return await carregar_pedido_completo(pedido_id, db)


@router.put("/{pedido_id}", response_model=RespostaPedido)
async def atualizar_pedido(
    pedido_id: int,
    obj_in: CriarPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Atualiza um pedido enquanto estiver no estado 'rascunho'.
    """
    return await atualizar_pedido_rascunho(pedido_id, obj_in, db)


@router.patch("/{pedido_id}/tempo-producao", response_model=RespostaPedido)
async def atualizar_tempo_producao(
    pedido_id: int,
    obj_in: AtualizarTempoProducaoPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Ajusta o tempo estimado de produção em dias úteis (rascunho ou confirmado) e reavalia entrada automática em Na Fila.
    """
    return await atualizar_tempo_producao_pedido(pedido_id, obj_in, db)


@router.patch("/{pedido_id}/prazos", response_model=RespostaPedido)
async def atualizar_prazos(
    pedido_id: int,
    obj_in: AtualizarPrazosPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Ajusta prazo de entrega (data fixa ou dias úteis), validade (rascunho) e tempo estimado pós-criação.
    """
    return await atualizar_prazos_pedido(pedido_id, obj_in, db)


@router.delete("/{pedido_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deletar_pedido(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Exclui pedidos em 'rascunho' ou 'cancelado' sem pagamentos ativos não estornados.
    """
    pedido = await carregar_pedido_completo(pedido_id, db)

    if pedido.status_geral not in (StatusGeral.rascunho, StatusGeral.cancelado):
        raise HTTPException(
            status_code=400,
            detail="Apenas pedidos em rascunho ou cancelado podem ser excluídos",
        )

    pagamentos_ativos = any(not p.estornado for p in pedido.pagamentos)
    if pagamentos_ativos:
        raise HTTPException(
            status_code=400,
            detail="Estorne os pagamentos ativos antes de excluir o pedido",
        )

    caminhos_anexos = [
        caminho
        for anexo in pedido.anexos
        for caminho in (anexo.caminho_arquivo, anexo.caminho_miniatura)
        if caminho
    ]
    await db.delete(pedido)
    await db.commit()
    remover_arquivos_fisicos(caminhos_anexos)


@router.patch("/{pedido_id}/status", response_model=RespostaPedido)
async def atualizar_status(
    pedido_id: int,
    obj_in: AtualizarStatusPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Executa transição de status nos eixos geral ou produção.
    """
    return await atualizar_status_pedido(
        pedido_id=pedido_id,
        eixo=obj_in.eixo,
        novo_status=obj_in.novo_status,
        observacao=obj_in.observacao or "",
        db=db,
    )


@router.get("/{pedido_id}/pagamentos", response_model=list[RespostaPagamentoPedido])
async def listar_pagamentos(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Lista todos os lançamentos de pagamento (inclusive estornados) de um pedido.
    """
    pedido = await carregar_pedido_completo(pedido_id, db)
    return pedido.pagamentos


@router.post("/{pedido_id}/pagamentos", response_model=RespostaPedido, status_code=status.HTTP_201_CREATED)
async def criar_pagamento(
    pedido_id: int,
    obj_in: CriarPagamentoPedido,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Registra um pagamento parcial ou integral no pedido.
    """
    return await registrar_pagamento_pedido(pedido_id, obj_in, db)


@router.post("/{pedido_id}/pagamentos/{pag_id}/estornar", response_model=RespostaPedido)
async def estornar_pagamento(
    pedido_id: int,
    pag_id: int,
    obj_in: EstornarPagamentoPedido | None = None,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Estorna um pagamento específico mantendo o registro histórico e recalculando o saldo.
    """
    motivo = obj_in.motivo if obj_in else None
    return await estornar_pagamento_pedido(pedido_id, pag_id, motivo, db)


@router.get("/{pedido_id}/eventos", response_model=list[RespostaEventoPedido])
async def listar_eventos(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Retorna a linha do tempo cronológica de eventos do pedido.
    """
    resultado = await db.execute(
        select(PedidoEvento)
        .where(PedidoEvento.pedido_id == pedido_id)
        .order_by(PedidoEvento.criado_em.asc(), PedidoEvento.id.asc())
    )
    return resultado.scalars().all()


@router.get("/{pedido_id}/previsao-baixa", response_model=RespostaPrevisaoBaixa)
async def prever_baixa_estoque(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Retorna a previsão de barras e m² reais a debitar antes de iniciar a produção.
    """
    return await obter_previsao_baixa_estoque(pedido_id, db)


@router.post("/{pedido_id}/baixa-estoque", response_model=RespostaBaixaEstoque)
async def baixar_estoque_pedido(
    pedido_id: int,
    obj_in: ConfirmarBaixaEstoque | None = None,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Confirma a Baixa Assistida de estoque (não-bloqueante) e avança o pedido para em_producao.
    """
    pedido, materiais, alertas = await realizar_baixa_estoque_assistida(pedido_id, obj_in, db)
    return RespostaBaixaEstoque(
        pedido=pedido,
        materiais_baixados=materiais,
        alertas_ruptura=alertas,
    )


@router.get("/{pedido_id}/pdf")
async def baixar_pdf_pedido(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Gera e retorna o documento PDF Único A4 (Orçamento, Ordem de Serviço ou Cancelado).
    """
    pedido = await carregar_pedido_completo(pedido_id, db)
    pdf_bytes = gerar_binary_pdf(pedido)

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=pedido_{pedido.numero_pedido}.pdf"},
    )
