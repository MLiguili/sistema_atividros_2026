from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.cliente import Cliente
from app.models.estoque import Fundo, Moldura, Vidro
from app.models.pedido import Pedido, StatusGeral
from app.models.tabela_preco import TabelaPrecoFundo, TabelaPrecoVidro
from app.services.datas import adicionar_dias_uteis, obter_data_atual_loja


@pytest.mark.asyncio
async def test_criar_pedido_completo(client: AsyncClient, cabecalho_autorizacao: dict, db_session: AsyncSession):
    """
    Valida criação de pedido completo com quadro sob medida e status iniciais saneados.
    """
    cliente = Cliente(nome="Pedro", sobrenome="Pedidos", telefone="11955550001")
    moldura = Moldura(
        codigo="M_ORDEM",
        quantidade=10,
        preco_venda=Decimal("50.00"),
        preco_custo=Decimal("20.00"),
        cor="Preta",
        tamanho_barra=Decimal("3.00"),
        largura_barra=Decimal("2.00"),
    )
    vidro = Vidro(espessura=Decimal("3.00"), tipo="incolor", area_disponivel_m2=Decimal("5.0000"))
    fundo = Fundo(tipo="Eucatex_Ped", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("10.0000"))
    tab_v = TabelaPrecoVidro(tipo="incolor", preco_por_m2=Decimal("100.00"), area_minima_m2=Decimal("0.2500"))
    tab_f = TabelaPrecoFundo(tipo="Eucatex_Ped", preco_por_m2=Decimal("30.00"))
    db_session.add_all([cliente, moldura, vidro, fundo, tab_v, tab_f])
    await db_session.commit()
    for obj in (cliente, moldura, vidro, fundo):
        await db_session.refresh(obj)

    resposta = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [
                {
                    "tipo_item": "quadro_sob_medida",
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                    "vidro_id": vidro.id,
                    "vidro_tipo": "incolor",
                    "fundo_id": fundo.id,
                    "quantidade": 1,
                    "obra_largura": "50.00",
                    "obra_altura": "50.00",
                    "preco_unitario": "100.00",
                }
            ],
        },
    )
    assert resposta.status_code == 201
    dados = resposta.json()
    assert dados["status_geral"] == "rascunho"
    assert dados["status_producao"] == "pendente"
    assert dados["status_financeiro"] == "sem_pagamento"


@pytest.mark.asyncio
async def test_listar_pedidos(client: AsyncClient, cabecalho_autorizacao: dict):
    """
    Valida listagem autenticada de pedidos.
    """
    resposta = await client.get("/pedidos/", headers=cabecalho_autorizacao)
    assert resposta.status_code == 200
    assert isinstance(resposta.json(), list)


@pytest.mark.asyncio
async def test_atualizar_status_pedido(client: AsyncClient, cabecalho_autorizacao: dict, db_session: AsyncSession):
    """
    Valida criação com item mínimo obrigatório e transição no eixo geral.
    """
    cliente = Cliente(nome="Ana", sobrenome="Status", telefone="11955550002")
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    resp_vazio = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={"cliente_id": cliente.id, "itens": []},
    )
    assert resp_vazio.status_code == 422

    resp_post = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [{"tipo_item": "servico_livre", "descricao": "Serviço", "quantidade": 1, "preco_unitario": "50.00"}],
        },
    )
    pedido_id = resp_post.json()["id"]

    resp_patch = await client.patch(
        f"/pedidos/{pedido_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "geral", "novo_status": "confirmado"},
    )
    assert resp_patch.status_code == 200
    assert resp_patch.json()["status_geral"] == "confirmado"


@pytest.mark.asyncio
async def test_buscar_pedidos_por_numero_nome_sobrenome_e_nome_completo(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida busca textual ?q= por número do pedido, nome, sobrenome e nome completo concatenado (Issue #29).
    """
    c1 = Cliente(nome="Mariana", sobrenome="Vasconcelos", telefone="11911112222")
    c2 = Cliente(nome="Roberto", sobrenome="Alencar", telefone="11933334444")
    db_session.add_all([c1, c2])
    await db_session.commit()
    await db_session.refresh(c1)
    await db_session.refresh(c2)

    p1 = (
        await client.post(
            "/pedidos/",
            headers=cabecalho_autorizacao,
            json={
                "cliente_id": c1.id,
                "itens": [{"tipo_item": "servico_livre", "descricao": "Serviço 1", "quantidade": 1, "preco_unitario": "50"}],
            },
        )
    ).json()
    p2 = (
        await client.post(
            "/pedidos/",
            headers=cabecalho_autorizacao,
            json={
                "cliente_id": c2.id,
                "itens": [{"tipo_item": "servico_livre", "descricao": "Serviço 2", "quantidade": 1, "preco_unitario": "60"}],
            },
        )
    ).json()

    resp_num = await client.get("/pedidos/", headers=cabecalho_autorizacao, params={"q": p2["numero_pedido"]})
    assert resp_num.status_code == 200
    assert [p["id"] for p in resp_num.json()] == [p2["id"]]

    resp_nome_completo = await client.get(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        params={"q": "Mariana Vasconcelos"},
    )
    assert resp_nome_completo.status_code == 200
    assert [p["id"] for p in resp_nome_completo.json()] == [p1["id"]]

    resp_sobrenome = await client.get("/pedidos/", headers=cabecalho_autorizacao, params={"q": "Alencar"})
    assert resp_sobrenome.status_code == 200
    assert [p["id"] for p in resp_sobrenome.json()] == [p2["id"]]


def _payload_servico_simples(cliente_id: int, descricao: str = "Serviço padrão") -> dict:
    """
    Monta um payload mínimo de pedido com serviço livre para testes de parâmetros e paginação.
    """
    return {
        "cliente_id": cliente_id,
        "itens": [
            {
                "tipo_item": "servico_livre",
                "descricao": descricao,
                "quantidade": 1,
                "preco_unitario": "50.00",
            }
        ],
    }


@pytest.mark.asyncio
async def test_parametros_validade_padrao_e_prazo_dias_uteis(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    """
    Valida GET /pedidos/parametros, default de 5 dias úteis e cálculo de prazo em dias úteis (#26).
    """
    resp_sem_auth = await client.get("/pedidos/parametros")
    assert resp_sem_auth.status_code == 401

    hoje_loja = obter_data_atual_loja()
    resp_params = await client.get("/pedidos/parametros", headers=cabecalho_autorizacao)
    assert resp_params.status_code == 200
    dados_params = resp_params.json()
    assert dados_params["validade_orcamento_dias_uteis"] == 5
    assert dados_params["data_hoje_loja"] == hoje_loja.isoformat()
    assert dados_params["validade_padrao_sugerida"] == adicionar_dias_uteis(hoje_loja, 5).isoformat()

    monkeypatch.setattr(settings, "validade_orcamento_dias_uteis", 10)
    resp_params_10 = await client.get("/pedidos/parametros", headers=cabecalho_autorizacao)
    assert resp_params_10.status_code == 200
    assert resp_params_10.json()["validade_padrao_sugerida"] == adicionar_dias_uteis(hoje_loja, 10).isoformat()

    cliente = Cliente(nome="Lucas", sobrenome="Prazo", telefone="11944440001")
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    resp_default = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={**_payload_servico_simples(cliente.id), "prazo_entrega_dias_uteis": 3},
    )
    assert resp_default.status_code == 201
    pedido_criado = resp_default.json()
    assert pedido_criado["data_validade_orcamento"] == adicionar_dias_uteis(hoje_loja, 10).isoformat()
    assert pedido_criado["prazo_entrega"] == adicionar_dias_uteis(hoje_loja, 3).isoformat()

    resp_conflito = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            **_payload_servico_simples(cliente.id),
            "prazo_entrega": date(2026, 12, 30).isoformat(),
            "prazo_entrega_dias_uteis": 2,
        },
    )
    assert resp_conflito.status_code == 422

    resp_edit = await client.put(
        f"/pedidos/{pedido_criado['id']}",
        headers=cabecalho_autorizacao,
        json={**_payload_servico_simples(cliente.id, "Serviço atualizado"), "prazo_entrega_dias_uteis": 6},
    )
    assert resp_edit.status_code == 200
    assert resp_edit.json()["data_validade_orcamento"] == pedido_criado["data_validade_orcamento"]
    assert resp_edit.json()["prazo_entrega"] == adicionar_dias_uteis(hoje_loja, 6).isoformat()


@pytest.mark.asyncio
async def test_listar_pedidos_paginado_e_contadores(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida paginação determinística, filtros e contadores de GET /pedidos/paginado (#29).
    """
    resp_sem_auth = await client.get("/pedidos/paginado")
    assert resp_sem_auth.status_code == 401

    base_resp = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"limit": 1, "offset": 0},
    )
    assert base_resp.status_code == 200
    total_inicial = base_resp.json()["total"]

    c1 = Cliente(nome="HelenaOnda3", sobrenome="PaginacaoLote", telefone="11944441111")
    c2 = Cliente(nome="BrunoOnda3", sobrenome="PaginacaoLote", telefone="11944442222")
    db_session.add_all([c1, c2])
    await db_session.commit()
    await db_session.refresh(c1)
    await db_session.refresh(c2)

    pedidos_criados = []
    for idx in range(4):
        cliente_alvo = c1 if idx < 3 else c2
        resp = await client.post(
            "/pedidos/",
            headers=cabecalho_autorizacao,
            json=_payload_servico_simples(cliente_alvo.id, f"Item {idx}"),
        )
        assert resp.status_code == 201
        pedidos_criados.append(resp.json())

    # Promove um pedido de Helena e o pedido de Bruno para confirmado
    for ped_id in (pedidos_criados[1]["id"], pedidos_criados[3]["id"]):
        obj = await db_session.get(Pedido, ped_id)
        obj.status_geral = StatusGeral.confirmado
    await db_session.commit()

    geral_pag = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"limit": 2, "offset": 0},
    )
    assert geral_pag.status_code == 200
    dg = geral_pag.json()
    assert len(dg["itens"]) == 2
    assert dg["total"] == total_inicial + 4
    assert dg["tem_mais"] is True

    pag1 = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"q": "PaginacaoLote", "limit": 2, "offset": 0},
    )
    assert pag1.status_code == 200
    d1 = pag1.json()
    assert len(d1["itens"]) == 2
    assert d1["total"] == 4
    assert d1["limit"] == 2
    assert d1["offset"] == 0
    assert d1["tem_mais"] is True
    assert d1["contadores_geral"] == {
        "todos": 4,
        "rascunho": 2,
        "confirmado": 2,
        "entregue": 0,
        "cancelado": 0,
        "arquivado": 0,
    }

    pag2 = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"q": "PaginacaoLote", "limit": 2, "offset": 2},
    )
    assert pag2.status_code == 200
    d2 = pag2.json()
    assert len(d2["itens"]) == 2
    assert d2["tem_mais"] is False
    ids_retornados = [p["id"] for p in d1["itens"] + d2["itens"]]
    assert ids_retornados == sorted([p["id"] for p in pedidos_criados], reverse=True)

    filtrado = await client.get(
        "/pedidos/paginado",
        headers=cabecalho_autorizacao,
        params={"q": "HelenaOnda3", "status_geral": "rascunho", "limit": 10, "offset": 0},
    )
    assert filtrado.status_code == 200
    df = filtrado.json()
    assert df["total"] == 2
    assert [p["id"] for p in df["itens"]] == [pedidos_criados[2]["id"], pedidos_criados[0]["id"]]
    assert df["contadores_geral"] == {
        "todos": 3,
        "rascunho": 2,
        "confirmado": 1,
        "entregue": 0,
        "cancelado": 0,
        "arquivado": 0,
    }

    legado = await client.get("/pedidos/", headers=cabecalho_autorizacao)
    assert legado.status_code == 200
    assert isinstance(legado.json(), list)
    assert len(legado.json()) == total_inicial + 4


@pytest.mark.asyncio
async def test_paginado_dto_leve_e_contagem_queries_sql(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Garante DTO leve (RespostaPedidoListagem), limite até 200, modo contadores (limit=0)
    e meta estrita de queries SQL em GET /pedidos/paginado (#37 / ADR-011).
    """
    cliente = Cliente(
        nome="Beatriz",
        sobrenome="Performance",
        telefone="11933330001",
        email="beatriz@example.com",
        endereco="Rua das Flores, 100",
    )
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    resp_criado = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json=_payload_servico_simples(cliente.id, "Serviço pesado"),
    )
    assert resp_criado.status_code == 201

    bind = db_session.get_bind()
    engine_sincrono = getattr(bind, "sync_engine", bind)
    queries_executadas: list[str] = []

    def registrar_query(conn, cursor, statement, parameters, context, executemany):
        # Exclui consulta de autenticação JWT (Depends(obter_usuario_atual)) para medir apenas o endpoint
        if "FROM usuarios" not in statement:
            queries_executadas.append(statement)

    event.listen(engine_sincrono, "before_cursor_execute", registrar_query)
    try:
        queries_executadas.clear()
        resp_lista = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"limit": 20, "offset": 0},
        )
        assert resp_lista.status_code == 200
        assert len(queries_executadas) <= 3

        dados_lista = resp_lista.json()
        assert len(dados_lista["itens"]) >= 1
        primeiro = dados_lista["itens"][0]
        assert set(primeiro.keys()) >= {
            "id",
            "cliente_id",
            "numero_pedido",
            "status_geral",
            "status_producao",
            "status_financeiro",
            "valor_total",
            "valor_pago",
            "saldo_devedor",
            "criado_em",
            "atualizado_em",
            "requer_estorno",
            "cliente",
        }
        for campo_pesado in ("itens", "pagamentos", "eventos", "tem_item_abaixo_do_sugerido"):
            assert campo_pesado not in primeiro

        assert set(primeiro["cliente"].keys()) == {"id", "nome", "sobrenome", "telefone"}

        queries_executadas.clear()
        resp_contadores = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"limit": 0, "offset": 0},
        )
        assert resp_contadores.status_code == 200
        assert len(queries_executadas) == 1
        dados_contadores = resp_contadores.json()
        assert dados_contadores["itens"] == []
        assert dados_contadores["total"] >= 1
        assert dados_contadores["tem_mais"] is True

        resp_kanban_200 = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"limit": 200, "offset": 0, "status_geral": "confirmado"},
        )
        assert resp_kanban_200.status_code == 200
    finally:
        event.remove(engine_sincrono, "before_cursor_execute", registrar_query)

    resp_legado = await client.get("/pedidos/", headers=cabecalho_autorizacao)
    assert resp_legado.status_code == 200
    assert "itens" in resp_legado.json()[0]
    assert "pagamentos" in resp_legado.json()[0]
    assert "eventos" in resp_legado.json()[0]
