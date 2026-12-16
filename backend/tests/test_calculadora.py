from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.estoque import Moldura, Vidro
from app.models.tabela_preco import TabelaPrecoVidro


@pytest.mark.asyncio
async def test_endpoints_legados_calculadora_removidos(client: AsyncClient, cabecalho_autorizacao: dict):
    """
    Garante que os endpoints legados /calculadora/ e /calculadora/simular foram removidos (404).
    """
    resp_raiz = await client.post(
        "/calculadora/",
        headers=cabecalho_autorizacao,
        json={"largura": 50, "altura": 40},
    )
    resp_simular = await client.post(
        "/calculadora/simular",
        headers=cabecalho_autorizacao,
        json={"largura": 50, "altura": 40},
    )
    assert resp_raiz.status_code == 404
    assert resp_simular.status_code == 404


@pytest.mark.asyncio
async def test_calculo_vidro_avulso_com_area_minima(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida o endpoint /calculadora/vidro-avulso aplicando regra de área mínima comercial.
    """
    vidro = Vidro(tipo="espelho", espessura=Decimal("4.00"), area_disponivel_m2=Decimal("5.0000"))
    tab_espelho = TabelaPrecoVidro(
        tipo="espelho_avulso",
        preco_por_m2=Decimal("160.00"),
        area_minima_m2=Decimal("0.2500"),
        descricao="Espelho 4mm",
    )
    db_session.add_all([vidro, tab_espelho])
    await db_session.commit()
    await db_session.refresh(vidro)

    # 30x40cm = 0.1200 m² reais, mas cobra 0.2500 m² * 160 = 40.00 + 10.00 mão de obra = 50.00
    resposta = await client.post(
        "/calculadora/vidro-avulso",
        headers=cabecalho_autorizacao,
        json={
            "largura": "30.00",
            "altura": "40.00",
            "quantidade": 2,
            "vidro_tipo": "espelho_avulso",
            "vidro_id": vidro.id,
            "mao_de_obra": "10.00",
        },
    )
    assert resposta.status_code == 200
    dados = resposta.json()
    assert dados["areas"]["area_real_m2"] == "0.1200"
    assert dados["areas"]["area_cobrada_vidro_m2"] == "0.2500"
    assert dados["valor_sugerido_unitario"] == "50.00"
    assert dados["total_sugerido"] == "100.00"


@pytest.mark.asyncio
async def test_quadro_perda_45_por_endpoint(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida o cálculo completo de moldura com perda 45° no endpoint /calculadora/quadro.
    """
    moldura = Moldura(
        codigo="CALC01",
        quantidade=10,
        preco_venda=Decimal("100.00"),
        preco_custo=Decimal("50.00"),
        cor="Dourada",
        tamanho_barra=Decimal("3.00"),
        largura_barra=Decimal("3.00"),
    )
    db_session.add(moldura)
    await db_session.commit()
    await db_session.refresh(moldura)

    # Obra 100x100, barra 3cm, B=300cm -> perna=106.05 (+0.10 serra = 106.15):
    # 2 pernas/barra (212.30cm, sobra 87.70cm >= 30cm retalho) => 2 barras, 4.2460m cobrados e físicos
    resposta = await client.post(
        "/calculadora/quadro",
        headers=cabecalho_autorizacao,
        json={
            "obra_largura": "100.00",
            "obra_altura": "100.00",
            "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
            "paspatour": False,
            "quantidade": 1,
        },
    )
    assert resposta.status_code == 200
    dados = resposta.json()
    m0 = dados["dimensoes"]["molduras"][0]
    assert m0["largura"] == "106.00"
    assert m0["altura"] == "106.00"
    assert m0["perimetro_seco_m"] == "4.0000"
    assert m0["metragem_comercial_m"] == "4.2460"
    assert m0["perda_45_m"] == "0.2400"
    assert m0["metragem_total_m"] == "4.2460"
    assert m0["metragem_consumo_m"] == "4.2460"
    assert m0["barras_sugeridas"] == 2
    assert m0["cortes_serra"] == 8
    assert m0["plano_corte"]["barras_necessarias"] == 2
    assert dados["versao_calculo"] == "otimizador_1d"
    assert dados["total_sugerido"] == "424.60"
    assert dados["dimensoes"]["possui_vidro"] is False
    assert dados["dimensoes"]["possui_fundo"] is False
    assert dados["dimensoes"]["possui_paspatour"] is False


@pytest.mark.asyncio
async def test_quadro_canonico_50x70_moldura_dupla_e_sem_vidro_fundo(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida caso canônico 50x70 (barra 5cm), moldura dupla (5cm + 3cm) com otimizador 1D e ausência de vidro/fundo.
    """
    m1 = Moldura(
        codigo="M5CM",
        quantidade=10,
        preco_venda=Decimal("50.00"),
        preco_custo=Decimal("20.00"),
        cor="Preta",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("5.00"),
    )
    m2 = Moldura(
        codigo="M3CM",
        quantidade=10,
        preco_venda=Decimal("40.00"),
        preco_custo=Decimal("15.00"),
        cor="Dourada",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("3.00"),
    )
    db_session.add_all([m1, m2])
    await db_session.commit()
    await db_session.refresh(m1)
    await db_session.refresh(m2)

    resp_simples = await client.post(
        "/calculadora/quadro",
        headers=cabecalho_autorizacao,
        json={
            "obra_largura": "50.00",
            "obra_altura": "70.00",
            "molduras": [{"moldura_id": m1.id, "ordem": 0}],
            "paspatour": False,
            "quantidade": 1,
        },
    )
    assert resp_simples.status_code == 200
    d_simples = resp_simples.json()
    assert d_simples["dimensoes"]["quadro_final"] == {"altura": "80.00", "largura": "60.00"}
    assert d_simples["dimensoes"]["molduras"][0]["metragem_comercial_m"] == "2.8060"
    assert d_simples["dimensoes"]["molduras"][0]["metragem_consumo_m"] == "2.8060"
    assert d_simples["dimensoes"]["molduras"][0]["metragem_total_m"] == "2.8060"
    assert d_simples["custos"][0]["medida"] == "2.8060"
    assert d_simples["custos"][0]["subtotal"] == "140.30"
    assert d_simples["total_sugerido"] == "140.30"
    assert d_simples["areas"]["area_fundo_m2"] == "0.0000"
    assert d_simples["dimensoes"]["possui_vidro"] is False
    assert d_simples["dimensoes"]["possui_fundo"] is False

    resp_dupla = await client.post(
        "/calculadora/quadro",
        headers=cabecalho_autorizacao,
        json={
            "obra_largura": "50.00",
            "obra_altura": "70.00",
            "molduras": [
                {"moldura_id": m1.id, "ordem": 0},
                {"moldura_id": m2.id, "ordem": 1},
            ],
            "paspatour": False,
            "quantidade": 1,
        },
    )
    assert resp_dupla.status_code == 200
    d_dupla = resp_dupla.json()
    assert d_dupla["dimensoes"]["quadro_final"] == {"altura": "86.00", "largura": "66.00"}
    c1, c2 = d_dupla["dimensoes"]["molduras"]
    assert c1["metragem_comercial_m"] == "2.8060"
    assert c1["metragem_consumo_m"] == "2.8060"
    assert c2["largura"] == "66.00" and c2["altura"] == "86.00"
    assert c2["metragem_comercial_m"] == "3.0460"
    assert c2["metragem_consumo_m"] == "3.0460"
    # Total = 2.8060 * 50 (140.30) + 3.0460 * 40 (121.84) = 262.14
    assert d_dupla["total_sugerido"] == "262.14"
