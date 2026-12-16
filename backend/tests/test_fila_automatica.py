from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cliente import Cliente
from app.models.pedido import Pedido, PedidoEvento, StatusGeral
from app.services import pedido as pedido_service
from app.services.datas import adicionar_dias_uteis, obter_data_atual_loja, subtrair_dias_uteis


def test_subtrair_dias_uteis_bordas():
    """
    Valida subtração de dias úteis (seg–sex), salto de fim de semana, zero dias e erro em valor negativo (#46).
    """
    assert subtrair_dias_uteis(date(2026, 12, 21), 3) == date(2026, 12, 16)
    assert subtrair_dias_uteis(date(2026, 12, 21), 1) == date(2026, 12, 18)
    assert subtrair_dias_uteis(date(2026, 12, 20), 1) == date(2026, 12, 18)
    assert subtrair_dias_uteis(date(2026, 12, 21), 0) == date(2026, 12, 21)

    with pytest.raises(ValueError, match="negativa"):
        subtrair_dias_uteis(date(2026, 12, 21), -1)


async def _criar_pedido_servico(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    prazo_entrega: date | None = None,
    tempo_estimado_producao_dias: int | None = None,
) -> dict:
    """
    Cria cliente e pedido simples para testes de tempo estimado e promoção automática da fila.
    """
    cliente = Cliente(nome="Camila", sobrenome="Fila", telefone="11966660001")
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    payload: dict = {
        "cliente_id": cliente.id,
        "prazo_entrega": prazo_entrega.isoformat() if prazo_entrega else None,
        "itens": [
            {
                "tipo_item": "servico_livre",
                "descricao": "Espelho bisotado",
                "quantidade": 1,
                "preco_unitario": "200.00",
            }
        ],
    }
    if tempo_estimado_producao_dias is not None:
        payload["tempo_estimado_producao_dias"] = tempo_estimado_producao_dias

    resp = await client.post("/pedidos/", headers=cabecalho_autorizacao, json=payload)
    assert resp.status_code == 201
    return resp.json()


@pytest.mark.asyncio
async def test_tempo_padrao_edicao_e_bloqueio_status_congelado(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
):
    """
    Garante padrão de 3 dias úteis, cálculo de data_entrada_fila_prevista e PATCH /tempo-producao (#46).
    """
    prazo_longo = adicionar_dias_uteis(obter_data_atual_loja(), 10)
    criado = await _criar_pedido_servico(client, cabecalho_autorizacao, db_session, prazo_entrega=prazo_longo)

    assert criado["tempo_estimado_producao_dias"] == 3
    assert criado["movido_automaticamente_fila"] is False
    assert criado["data_entrada_fila_prevista"] == subtrair_dias_uteis(prazo_longo, 3).isoformat()

    # Confirma pedido (ainda fora da janela -> fica em pendente)
    resp_conf = await client.patch(
        f"/pedidos/{criado['id']}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "geral", "novo_status": "confirmado"},
    )
    assert resp_conf.status_code == 200
    assert resp_conf.json()["status_producao"] == "pendente"

    # Ajusta tempo para 5 dias (ainda < 10 dias -> permanece pendente e registra evento)
    resp_patch = await client.patch(
        f"/pedidos/{criado['id']}/tempo-producao",
        headers=cabecalho_autorizacao,
        json={"tempo_estimado_producao_dias": 5},
    )
    assert resp_patch.status_code == 200
    assert resp_patch.json()["tempo_estimado_producao_dias"] == 5
    assert resp_patch.json()["status_producao"] == "pendente"
    assert any("de 3 para 5" in (ev.get("observacao") or "") for ev in resp_patch.json()["eventos"])

    # Status congelado (entregue/cancelado) bloqueia alteração com 400
    reg = (await db_session.execute(select(Pedido).where(Pedido.id == criado["id"]))).scalar_one()
    reg.status_geral = StatusGeral.entregue
    await db_session.commit()

    resp_400 = await client.patch(
        f"/pedidos/{criado['id']}/tempo-producao",
        headers=cabecalho_autorizacao,
        json={"tempo_estimado_producao_dias": 2},
    )
    assert resp_400.status_code == 400


@pytest.mark.asyncio
async def test_promocao_automatica_idempotente_antilooop_e_limpeza_baixa(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    """
    Valida promoção automática no GET Kanban, idempotência (1 evento), trava anti-loop em devolução manual,
    reavaliação ao editar tempo e limpeza de movido_automaticamente_fila na Baixa Assistida (ADR-015).
    """
    hoje_real = obter_data_atual_loja()
    prazo = adicionar_dias_uteis(hoje_real, 6)
    criado = await _criar_pedido_servico(
        client,
        cabecalho_autorizacao,
        db_session,
        prazo_entrega=prazo,
        tempo_estimado_producao_dias=2,
    )
    pedido_id = criado["id"]

    # Confirma na data atual -> falta 6 dias > 2 dias, fica em pendente
    resp_conf = await client.patch(
        f"/pedidos/{pedido_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "geral", "novo_status": "confirmado"},
    )
    assert resp_conf.status_code == 200
    assert resp_conf.json()["status_producao"] == "pendente"

    # Avança relógio da loja para exatamente a data prevista de entrada na fila (prazo - 2 dias úteis)
    data_gatilho = subtrair_dias_uteis(prazo, 2)
    monkeypatch.setattr(pedido_service, "obter_data_atual_loja", lambda: data_gatilho)

    # 1ª consulta Kanban promove automaticamente para na_fila
    resp_kanban_1 = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"status_geral": "confirmado", "limit": 200},
    )
    assert resp_kanban_1.status_code == 200
    item_1 = next(p for p in resp_kanban_1.json()["itens"] if p["id"] == pedido_id)
    assert item_1["status_producao"] == "na_fila"
    assert item_1["movido_automaticamente_fila"] is True

    # 2ª e 3ª consultas são idempotentes (nenhum evento duplicado)
    await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"status_geral": "confirmado", "limit": 200},
    )
    await client.get("/pedidos/", headers=cabecalho_autorizacao, params={"status_geral": "confirmado"})

    eventos_auto = (
        await db_session.execute(
            select(PedidoEvento).where(
                PedidoEvento.pedido_id == pedido_id,
                PedidoEvento.status_novo == "na_fila",
            )
        )
    ).scalars().all()
    assert len(eventos_auto) == 1

    # Orçamento estrito de queries no Kanban sem promoções pendentes (<= 5 queries)
    bind = db_session.get_bind()
    engine_sincrono = getattr(bind, "sync_engine", bind)
    queries: list[str] = []

    def registrar_query(conn, cursor, statement, parameters, context, executemany):
        if "FROM usuarios" not in statement:
            queries.append(statement)

    event.listen(engine_sincrono, "before_cursor_execute", registrar_query)
    try:
        resp_perf = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"status_geral": "confirmado", "limit": 200},
        )
        assert resp_perf.status_code == 200
        assert len(queries) <= 5
    finally:
        event.remove(engine_sincrono, "before_cursor_execute", registrar_query)

    # Anti-loop: devolver manualmente de na_fila -> pendente suprime auto-promoção
    resp_devolver = await client.patch(
        f"/pedidos/{pedido_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "producao", "novo_status": "pendente", "observacao": "Aguardando cliente aprovar cor"},
    )
    assert resp_devolver.status_code == 200
    assert resp_devolver.json()["status_producao"] == "pendente"
    assert resp_devolver.json()["movido_automaticamente_fila"] is False

    resp_kanban_apos_devolucao = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"status_geral": "confirmado", "limit": 200},
    )
    item_sem_loop = next(p for p in resp_kanban_apos_devolucao.json()["itens"] if p["id"] == pedido_id)
    assert item_sem_loop["status_producao"] == "pendente"
    assert item_sem_loop["movido_automaticamente_fila"] is False

    # Ajustar tempo estimado limpa a supressão e reavalia imediatamente -> move para na_fila
    resp_reavaliar = await client.patch(
        f"/pedidos/{pedido_id}/tempo-producao",
        headers=cabecalho_autorizacao,
        json={"tempo_estimado_producao_dias": 3},
    )
    assert resp_reavaliar.status_code == 200
    assert resp_reavaliar.json()["status_producao"] == "na_fila"
    assert resp_reavaliar.json()["movido_automaticamente_fila"] is True

    # Baixa Assistida limpa movido_automaticamente_fila ao entrar em em_producao
    resp_baixa = await client.post(
        f"/pedidos/{pedido_id}/baixa-estoque",
        headers=cabecalho_autorizacao,
        json={"ajustes_molduras": [], "observacao": "Produção iniciada"},
    )
    assert resp_baixa.status_code == 200
    assert resp_baixa.json()["pedido"]["status_producao"] == "em_producao"
    assert resp_baixa.json()["pedido"]["movido_automaticamente_fila"] is False


@pytest.mark.asyncio
async def test_ajuste_prazos_pos_criacao_endpoint(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida PATCH /pedidos/{id}/prazos para prazo fixo, dias úteis (com auto-promoção), validade e bloqueios.
    """
    cliente = Cliente(nome="Prazos", sobrenome="PosCriacao", telefone="11944445555")
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    resp_ped = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [{"tipo_item": "servico_livre", "descricao": "Instalação", "quantidade": 1, "preco_unitario": 100}],
        },
    )
    assert resp_ped.status_code == 201
    ped_id = resp_ped.json()["id"]

    # Em rascunho pode ajustar validade e prazo fixo
    resp_rasc = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"data_validade_orcamento": "2027-02-10", "prazo_entrega": "2027-02-20"},
    )
    assert resp_rasc.status_code == 200
    assert resp_rasc.json()["data_validade_orcamento"] == "2027-02-10"
    assert resp_rasc.json()["prazo_entrega"] == "2027-02-20"

    # Enviar data fixa + dias úteis retorna 422
    resp_422 = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"prazo_entrega": "2027-02-20", "prazo_entrega_dias_uteis": 3},
    )
    assert resp_422.status_code == 422

    # Confirma e remove prazo (prazo_entrega: null)
    await client.patch(
        f"/pedidos/{ped_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "geral", "novo_status": "confirmado"},
    )
    resp_limpar = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"prazo_entrega": None},
    )
    assert resp_limpar.status_code == 200
    assert resp_limpar.json()["prazo_entrega"] is None

    # Alterar validade quando já confirmado retorna 400
    resp_val_conf = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"data_validade_orcamento": "2027-03-01"},
    )
    assert resp_val_conf.status_code == 400

    # Ajusta prazo via dias úteis (= 2 dias úteis, tempo padrão 3) -> auto-promove para na_fila
    resp_du = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"prazo_entrega_dias_uteis": 2, "tempo_estimado_producao_dias": 3},
    )
    assert resp_du.status_code == 200
    assert resp_du.json()["prazo_entrega"] is not None
    assert resp_du.json()["status_producao"] == "na_fila"
    assert resp_du.json()["movido_automaticamente_fila"] is True

    # Avança até entregue -> bloqueia ajuste de prazos (400)
    await client.patch(f"/pedidos/{ped_id}/status", headers=cabecalho_autorizacao, json={"eixo": "producao", "novo_status": "em_producao"})
    await client.patch(f"/pedidos/{ped_id}/status", headers=cabecalho_autorizacao, json={"eixo": "producao", "novo_status": "embalando"})
    await client.patch(f"/pedidos/{ped_id}/status", headers=cabecalho_autorizacao, json={"eixo": "producao", "novo_status": "pronto_entrega"})
    await client.patch(f"/pedidos/{ped_id}/status", headers=cabecalho_autorizacao, json={"eixo": "geral", "novo_status": "entregue"})

    resp_ent = await client.patch(
        f"/pedidos/{ped_id}/prazos",
        headers=cabecalho_autorizacao,
        json={"tempo_estimado_producao_dias": 5},
    )
    assert resp_ent.status_code == 400
