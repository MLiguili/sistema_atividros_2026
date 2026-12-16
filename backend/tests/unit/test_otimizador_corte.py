from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cliente import Cliente
from app.models.estoque import Moldura
from app.models.pedido import (
    ItemPedido,
    ItemPedidoMoldura,
    Pedido,
    StatusFinanceiro,
    StatusGeral,
    StatusProducao,
    TipoItemPedido,
)
from app.schemas.calculadora import PernaCorte
from app.services.otimizador_corte import gerar_pernas_aro, otimizar_corte_moldura


def test_exemplo_canonico_adr016_quantidade_1_e_2():
    """
    Valida o exemplo numérico auditável da ADR-016 (obra 50x70, W=5, B=270, limiar=30) para qtd=1 e qtd=2.
    """
    pernas_1 = gerar_pernas_aro(Decimal("50.00"), Decimal("70.00"), Decimal("5.00"), 1, "Camada 1")
    plano_1 = otimizar_corte_moldura(1, "MLD-DOURADA", "Dourada", Decimal("2.70"), Decimal("5.00"), pernas_1)

    assert plano_1.barras_necessarias == 2
    assert plano_1.cortes_serra_total == 8
    assert plano_1.metragem_consumo_fisico_m == Decimal("2.8060")
    assert plano_1.metragem_cobrada_total_m == Decimal("2.8060")
    assert plano_1.aproveitamento_percentual == Decimal("51.89")
    assert plano_1.barras[0].sobra_cm == Decimal("49.55")
    assert plano_1.barras[0].ponta_nao_aproveitavel is False
    assert plano_1.barras[0].retalho_aproveitavel_cm == Decimal("49.55")

    pernas_2 = gerar_pernas_aro(Decimal("50.00"), Decimal("70.00"), Decimal("5.00"), 2, "Camada 1")
    plano_2 = otimizar_corte_moldura(1, "MLD-DOURADA", "Dourada", Decimal("2.70"), Decimal("5.00"), pernas_2)

    assert plano_2.barras_necessarias == 3
    assert plano_2.cortes_serra_total == 16
    assert plano_2.metragem_consumo_fisico_m == Decimal("5.6120")
    assert plano_2.metragem_cobrada_total_m == Decimal("6.0015")
    assert plano_2.aproveitamento_percentual == Decimal("69.19")
    assert plano_2.barras[0].sobra_cm == Decimal("29.55")
    assert plano_2.barras[0].ponta_nao_aproveitavel is True
    assert plano_2.barras[0].metragem_cobrada_cm == Decimal("270.00")
    assert plano_2.barras[1].sobra_cm == Decimal("9.40")
    assert plano_2.barras[1].ponta_nao_aproveitavel is True
    assert plano_2.barras[2].sobra_cm == Decimal("209.85")
    assert plano_2.barras[2].ponta_nao_aproveitavel is False
    assert isinstance(plano_2.metragem_cobrada_total_m, Decimal)


def test_limiar_ponta_fronteira_exata_e_aproveitamento_total():
    """
    Valida fronteira exata do limiar de 30,00 cm (retalho útil) vs 29,99 cm (perda) vs 0,00 cm (total).
    """
    plano_retalho = otimizar_corte_moldura(
        1,
        "M_LIM",
        "Preta",
        Decimal("1.00"),
        Decimal("2.00"),
        [PernaCorte(etiqueta="Exata", lado_interno_cm=Decimal("65.90"), comprimento_cm=Decimal("69.90"))],
    )
    assert plano_retalho.barras[0].sobra_cm == Decimal("30.00")
    assert plano_retalho.barras[0].ponta_nao_aproveitavel is False
    assert plano_retalho.barras[0].retalho_aproveitavel_cm == Decimal("30.00")
    assert plano_retalho.barras[0].metragem_cobrada_cm == Decimal("70.00")

    plano_perda = otimizar_corte_moldura(
        1,
        "M_LIM",
        "Preta",
        Decimal("1.00"),
        Decimal("2.00"),
        [PernaCorte(etiqueta="Perda", lado_interno_cm=Decimal("65.91"), comprimento_cm=Decimal("69.91"))],
    )
    assert plano_perda.barras[0].sobra_cm == Decimal("29.99")
    assert plano_perda.barras[0].ponta_nao_aproveitavel is True
    assert plano_perda.barras[0].ponta_perdida_cm == Decimal("29.99")
    assert plano_perda.barras[0].metragem_cobrada_cm == Decimal("100.00")

    plano_cheio = otimizar_corte_moldura(
        1,
        "M_LIM",
        "Preta",
        Decimal("1.00"),
        Decimal("2.00"),
        [PernaCorte(etiqueta="Cheia", lado_interno_cm=Decimal("95.90"), comprimento_cm=Decimal("99.90"))],
    )
    assert plano_cheio.barras[0].sobra_cm == Decimal("0.00")
    assert plano_cheio.barras[0].ponta_nao_aproveitavel is False
    assert plano_cheio.barras[0].metragem_cobrada_cm == Decimal("100.00")


def test_perna_maior_que_barra_retorna_422():
    """
    Rejeita com HTTP 422 quando qualquer perna somada ao kerf de serra ultrapassa o tamanho da barra.
    """
    with pytest.raises(HTTPException) as exc:
        otimizar_corte_moldura(
            1,
            "MLD-CURTA",
            "Preta",
            Decimal("1.00"),
            Decimal("3.00"),
            [PernaCorte(etiqueta="Gigante", lado_interno_cm=Decimal("94.00"), comprimento_cm=Decimal("100.05"))],
        )
    assert exc.value.status_code == 422
    assert "MLD-CURTA" in exc.value.detail
    assert "100.00" in exc.value.detail


@pytest.mark.asyncio
async def test_consolidacao_multi_item_no_pedido_e_baixa_assistida(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Confirma economia real ao consolidar 2 itens distintos com a mesma moldura (3 barras em vez de 4)
    e garante ausência de planos_corte_molduras na listagem paginada (#37).
    """
    cliente = Cliente(nome="Galeria", sobrenome="Onda8", telefone="11911112222")
    moldura = Moldura(
        codigo="M_CONS_O8",
        quantidade=10,
        preco_venda=Decimal("50.00"),
        preco_custo=Decimal("20.00"),
        cor="Dourada",
        tamanho_barra=Decimal("2.70"),
        largura_barra=Decimal("5.00"),
    )
    db_session.add_all([cliente, moldura])
    await db_session.commit()
    await db_session.refresh(cliente)
    await db_session.refresh(moldura)

    item_payload = {
        "tipo_item": "quadro_sob_medida",
        "quantidade": 1,
        "obra_largura": "50.00",
        "obra_altura": "70.00",
        "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
    }
    resp_ped = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={"cliente_id": cliente.id, "itens": [item_payload, item_payload]},
    )
    assert resp_ped.status_code == 201
    ped = resp_ped.json()
    ped_id = ped["id"]

    # Cada item sozinho sugere 2 barras, mas juntos no pedido consolidam em 3 barras
    assert ped["itens"][0]["molduras"][0]["barras_sugeridas"] == 2
    assert ped["itens"][1]["molduras"][0]["barras_sugeridas"] == 2
    assert len(ped["planos_corte_molduras"]) == 1
    assert ped["planos_corte_molduras"][0]["barras_necessarias"] == 3

    resp_pag = await client.get("/pedidos/paginado", headers=cabecalho_autorizacao)
    assert resp_pag.status_code == 200
    assert "planos_corte_molduras" not in resp_pag.json()["itens"][0]

    await client.patch(
        f"/pedidos/{ped_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "geral", "novo_status": "confirmado"},
    )
    resp_prev = await client.get(f"/pedidos/{ped_id}/previsao-baixa", headers=cabecalho_autorizacao)
    assert resp_prev.status_code == 200
    prev = resp_prev.json()
    assert prev["molduras"][0]["barras_sugeridas"] == 3
    assert prev["molduras"][0]["plano_corte"]["barras_necessarias"] == 3


@pytest.mark.asyncio
async def test_retrocompatibilidade_pedido_historico_pre_onda8(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Garante que pedidos históricos sem marcador versao_calculo == 'otimizador_1d' retornem planos vazios
    no detalhe e plano_corte=None preservando barras_sugeridas na Baixa Assistida.
    """
    cliente = Cliente(nome="Historico", sobrenome="PreOnda8", telefone="11933334444")
    moldura = Moldura(
        codigo="M_LEG_O8",
        quantidade=5,
        preco_venda=Decimal("45.00"),
        preco_custo=Decimal("18.00"),
        cor="Imbuia",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("3.00"),
    )
    db_session.add_all([cliente, moldura])
    await db_session.commit()
    await db_session.refresh(cliente)
    await db_session.refresh(moldura)

    pedido = Pedido(
        cliente_id=cliente.id,
        numero_pedido=f"2026HIST{uuid4().hex[:6]}",
        status_geral=StatusGeral.confirmado,
        status_producao=StatusProducao.pendente,
        status_financeiro=StatusFinanceiro.sem_pagamento,
        subtotal_itens=Decimal("100.00"),
        valor_total=Decimal("100.00"),
    )
    item = ItemPedido(
        tipo_item=TipoItemPedido.quadro_sob_medida,
        descricao="Quadro legado",
        quantidade=1,
        valor_sugerido=Decimal("100.00"),
        preco_unitario=Decimal("100.00"),
        subtotal=Decimal("100.00"),
        obra_largura=Decimal("50.00"),
        obra_altura=Decimal("70.00"),
        snapshot_calculo={"dimensoes": {"vidro": {"largura": "50.00", "altura": "70.00"}, "molduras": []}},
    )
    item.molduras.append(
        ItemPedidoMoldura(
            moldura_id=moldura.id,
            ordem=0,
            codigo_moldura_snapshot=moldura.codigo,
            largura_barra_cm=moldura.largura_barra,
            tamanho_barra_m=moldura.tamanho_barra,
            preco_m_aplicado=moldura.preco_venda,
            altura_calculada_cm=Decimal("76.00"),
            largura_calculada_cm=Decimal("56.00"),
            metragem_total_m=Decimal("2.6400"),
            barras_sugeridas=4,
        )
    )
    pedido.itens.append(item)
    db_session.add(pedido)
    await db_session.commit()
    await db_session.refresh(pedido)

    resp_det = await client.get(f"/pedidos/{pedido.id}", headers=cabecalho_autorizacao)
    assert resp_det.status_code == 200
    assert resp_det.json()["planos_corte_molduras"] == []

    resp_prev = await client.get(f"/pedidos/{pedido.id}/previsao-baixa", headers=cabecalho_autorizacao)
    assert resp_prev.status_code == 200
    prev = resp_prev.json()
    assert prev["molduras"][0]["barras_sugeridas"] == 4
    assert prev["molduras"][0]["plano_corte"] is None
