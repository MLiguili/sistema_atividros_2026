import re
import zlib
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cliente import Cliente
from app.models.estoque import Fundo, Moldura, Vidro
from app.models.tabela_preco import TabelaPrecoFundo, TabelaPrecoPaspatour, TabelaPrecoVidro
from app.services.gerador_pdf import GeradorPDFPedido
from app.services.pedido import carregar_pedido_completo


def _extrair_texto_pdf(pdf_bytes: bytes) -> str:
    """
    Extrai strings literais dos streams FlateDecode de um PDF gerado pelo FPDF2.
    """
    textos: list[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, flags=re.DOTALL):
        bloco = match.group(1)
        try:
            dec = zlib.decompress(bloco).decode("latin-1", errors="ignore")
        except zlib.error:
            dec = bloco.decode("latin-1", errors="ignore")
        textos.extend(re.findall(r"\((.*?)\)", dec))
    return " ".join(textos)


@pytest.mark.asyncio
async def test_gerar_pdf_pedido_sucesso(client: AsyncClient, cabecalho_autorizacao: dict, db_session: AsyncSession):
    """
    Valida geração de PDF binário válido para pedido com moldura sob medida.
    """
    cliente = Cliente(nome="Carlos", sobrenome="PDF", telefone="11988887777")
    moldura = Moldura(
        codigo="M_PDF",
        quantidade=5,
        preco_venda=Decimal("100.00"),
        preco_custo=Decimal("40.00"),
        cor="Prata",
        tamanho_barra=Decimal("3.00"),
        largura_barra=Decimal("3.00"),
    )
    db_session.add_all([cliente, moldura])
    await db_session.commit()
    await db_session.refresh(cliente)
    await db_session.refresh(moldura)

    resp_post = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [
                {
                    "tipo_item": "quadro_sob_medida",
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                    "quantidade": 2,
                    "obra_largura": 40.0,
                    "obra_altura": 60.0,
                }
            ],
        },
    )
    assert resp_post.status_code == 201
    pedido_id = resp_post.json()["id"]

    resposta = await client.get(f"/pedidos/{pedido_id}/pdf", headers=cabecalho_autorizacao)
    assert resposta.status_code == 200
    assert resposta.headers["content-type"] == "application/pdf"
    assert resposta.content.startswith(b"%PDF-")


@pytest.mark.asyncio
async def test_pdf_item_longo_sem_sobreposicao_e_status_ptbr(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Garante cálculo real de altura em itens longos/multi-item, ausência de sobreposição com RESUMO FINANCEIRO,
    sigilo de valores internos e formatação de status em PT-BR no cabeçalho (Issue #17).
    """
    cliente = Cliente(nome="Beatriz", sobrenome="Galeria", telefone="11977776666")
    moldura1 = Moldura(
        codigo="MLD-PDF-INT",
        quantidade=10,
        preco_venda=Decimal("95.00"),
        preco_custo=Decimal("37.13"),
        cor="Dourada",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("2.50"),
    )
    moldura2 = Moldura(
        codigo="MLD-PDF-EXT",
        quantidade=8,
        preco_venda=Decimal("140.00"),
        preco_custo=Decimal("52.77"),
        cor="Preta",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("4.00"),
    )
    vidro = Vidro(tipo="incolor", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("5.0000"))
    fundo = Fundo(tipo="EUC_PDF", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("5.0000"))
    tab_v = TabelaPrecoVidro(tipo="incolor_pdf_17", preco_por_m2=Decimal("135.00"), area_minima_m2=Decimal("0.2500"))
    tab_f = TabelaPrecoFundo(tipo="EUC_PDF", preco_por_m2=Decimal("40.00"))
    tab_p = TabelaPrecoPaspatour(descricao="Paspatour PDF 5cm", preco_por_m2=Decimal("85.00"))
    db_session.add_all([cliente, moldura1, moldura2, vidro, fundo, tab_v, tab_f, tab_p])
    await db_session.commit()
    for obj in (cliente, moldura1, moldura2, vidro, fundo, tab_p):
        await db_session.refresh(obj)

    descricao_longa = (
        "Quadro Coleção Museu Edição Especial com Montagem Flutuante, "
        "Acabamento Dourado Artesanal e Proteção UV Dupla Camada para Sala Principal"
    )
    resp_post = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": descricao_longa,
                    "quantidade": 1,
                    "obra_largura": "70.00",
                    "obra_altura": "90.00",
                    "paspatour": True,
                    "tamanho_paspatour": "5.00",
                    "paspatour_id": tab_p.id,
                    "vidro_tipo": "incolor_pdf_17",
                    "vidro_id": vidro.id,
                    "fundo_id": fundo.id,
                    "molduras": [
                        {"moldura_id": moldura1.id, "ordem": 0},
                        {"moldura_id": moldura2.id, "ordem": 1},
                    ],
                    "preco_unitario": "222.22",
                },
                {
                    "tipo_item": "vidro_avulso",
                    "quantidade": 1,
                    "obra_largura": "50.00",
                    "obra_altura": "50.00",
                    "vidro_tipo": "incolor_pdf_17",
                    "vidro_id": vidro.id,
                    "preco_unitario": "45.00",
                },
                {
                    "tipo_item": "servico_livre",
                    "descricao": "Restauração e troca de penduradores traseiros reforçados",
                    "quantidade": 1,
                    "preco_unitario": "80.00",
                },
            ],
        },
    )
    assert resp_post.status_code == 201
    ped_json = resp_post.json()
    pedido_id = ped_json["id"]
    valor_sugerido_secreto = ped_json["itens"][0]["valor_sugerido"]
    assert valor_sugerido_secreto != "222.22"

    # Pagamento parcial (confirma pedido automaticamente) + transição até pronto_entrega
    await client.post(
        f"/pedidos/{pedido_id}/pagamentos",
        headers=cabecalho_autorizacao,
        json={"valor": "100.00", "forma_pagamento": "cartao_credito"},
    )
    await client.post(f"/pedidos/{pedido_id}/baixa-estoque", headers=cabecalho_autorizacao)
    await client.patch(
        f"/pedidos/{pedido_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "producao", "novo_status": "embalando"},
    )
    await client.patch(
        f"/pedidos/{pedido_id}/status",
        headers=cabecalho_autorizacao,
        json={"eixo": "producao", "novo_status": "pronto_entrega"},
    )

    resposta = await client.get(f"/pedidos/{pedido_id}/pdf", headers=cabecalho_autorizacao)
    assert resposta.status_code == 200
    texto = _extrair_texto_pdf(resposta.content)

    assert "Confirmado" in texto
    assert "Pronto p/ Entrega" in texto
    assert "Pgto. Parcial" in texto
    assert "Cartão de Crédito" in texto
    assert "pronto_entrega" not in texto
    assert "pagamento_parcial" not in texto
    assert "cartao_credito" not in texto
    assert "RESUMO FINANCEIRO" in texto
    assert valor_sugerido_secreto not in texto
    assert valor_sugerido_secreto.replace(".", ",") not in texto
    assert "37,13" not in texto
    assert "52,77" not in texto

    pedido_obj = await carregar_pedido_completo(pedido_id, db_session)
    pdf = GeradorPDFPedido(pedido_obj)
    pdf.gerar_pdf()
    mesma_pagina = pdf.pagina_inicio_resumo_financeiro == pdf.pagina_fim_tabela_itens
    assert pdf.pagina_inicio_resumo_financeiro > pdf.pagina_fim_tabela_itens or (
        mesma_pagina and pdf.y_inicio_resumo_financeiro >= pdf.ultimo_y_tabela_itens + 4.0
    )


@pytest.mark.asyncio
async def test_pdf_multiplos_itens_quebra_pagina_sem_sobreposicao(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Valida que pedidos extensos quebram página mantendo cabeçalho da tabela e separação do resumo financeiro.
    """
    cliente = Cliente(nome="Lucas", sobrenome="Paginacao", telefone="11966665555")
    moldura = Moldura(
        codigo="MLD-MULTI",
        quantidade=30,
        preco_venda=Decimal("80.00"),
        preco_custo=Decimal("30.00"),
        cor="Preto",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("3.00"),
    )
    vidro = Vidro(tipo="incolor", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("10.0000"))
    tab_v = TabelaPrecoVidro(tipo="incolor_pdf_multi", preco_por_m2=Decimal("120.00"), area_minima_m2=Decimal("0.2500"))
    db_session.add_all([cliente, moldura, vidro, tab_v])
    await db_session.commit()
    for obj in (cliente, moldura, vidro):
        await db_session.refresh(obj)

    itens_payload = [
        {
            "tipo_item": "quadro_sob_medida",
            "descricao": f"Item {i} — Moldura sob medida com acabamento detalhado para exposição itinerante",
            "quantidade": 1,
            "obra_largura": "40.00",
            "obra_altura": "50.00",
            "vidro_tipo": "incolor_pdf_multi",
            "vidro_id": vidro.id,
            "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
        }
        for i in range(1, 9)
    ]

    resp_post = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={"cliente_id": cliente.id, "itens": itens_payload},
    )
    assert resp_post.status_code == 201
    pedido_id = resp_post.json()["id"]

    pedido_obj = await carregar_pedido_completo(pedido_id, db_session)
    pdf = GeradorPDFPedido(pedido_obj)
    pdf_bytes = pdf.gerar_pdf()

    assert pdf_bytes.startswith(b"%PDF-")
    assert pdf.page_no() >= 2
    assert pdf.pagina_inicio_resumo_financeiro > pdf.pagina_fim_tabela_itens or (
        pdf.pagina_inicio_resumo_financeiro == pdf.pagina_fim_tabela_itens
        and pdf.y_inicio_resumo_financeiro >= pdf.ultimo_y_tabela_itens + 4.0
    )


@pytest.mark.asyncio
async def test_pdf_combinacoes_vidro_fundo_e_paspatour_sem_placeholders(
    client: AsyncClient,
    cabecalho_autorizacao: dict,
    db_session: AsyncSession,
):
    """
    Garante exibição exata de Vidro/Fundo/Paspatour nas linhas técnicas do PDF sem ' / -' ou '- / ' (#44).
    """
    cliente = Cliente(nome="Helena", sobrenome="Combinacoes", telefone="11955551111")
    moldura = Moldura(
        codigo="MLD-COMB",
        quantidade=20,
        preco_venda=Decimal("60.00"),
        preco_custo=Decimal("20.00"),
        cor="Branca",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("2.50"),
    )
    vidro = Vidro(tipo="incolor", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("10.0000"))
    fundo = Fundo(tipo="MDF_PDF_COMB", espessura=Decimal("3.00"), area_disponivel_m2=Decimal("10.0000"))
    tab_v = TabelaPrecoVidro(tipo="incolor_comb", preco_por_m2=Decimal("90.00"), area_minima_m2=Decimal("0.2500"))
    tab_f = TabelaPrecoFundo(tipo="MDF_PDF_COMB", preco_por_m2=Decimal("30.00"))
    tab_p = TabelaPrecoPaspatour(descricao="Paspatour Neutro", preco_por_m2=Decimal("70.00"))
    db_session.add_all([cliente, moldura, vidro, fundo, tab_v, tab_f, tab_p])
    await db_session.commit()
    for obj in (cliente, moldura, vidro, fundo, tab_p):
        await db_session.refresh(obj)

    resp_ped = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": "Item 1 Sem Vidro Sem Fundo",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "40.00",
                    "paspatour": False,
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                },
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": "Item 2 Paspatour Puro",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "40.00",
                    "paspatour": True,
                    "tamanho_paspatour": "3.00",
                    "paspatour_id": tab_p.id,
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                },
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": "Item 3 Apenas Vidro",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "40.00",
                    "vidro_tipo": "incolor_comb",
                    "vidro_id": vidro.id,
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                },
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": "Item 4 Apenas Fundo",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "40.00",
                    "fundo_id": fundo.id,
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                },
                {
                    "tipo_item": "quadro_sob_medida",
                    "descricao": "Item 5 Vidro e Fundo",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "40.00",
                    "vidro_tipo": "incolor_comb",
                    "vidro_id": vidro.id,
                    "fundo_id": fundo.id,
                    "molduras": [{"moldura_id": moldura.id, "ordem": 0}],
                },
            ],
        },
    )
    assert resp_ped.status_code == 201
    pedido_id = resp_ped.json()["id"]

    resp_pdf = await client.get(f"/pedidos/{pedido_id}/pdf", headers=cabecalho_autorizacao)
    assert resp_pdf.status_code == 200
    texto = _extrair_texto_pdf(resp_pdf.content)

    assert " / -" not in texto
    assert "- / " not in texto

    pedido_obj = await carregar_pedido_completo(pedido_id, db_session)
    pdf = GeradorPDFPedido(pedido_obj)
    linhas_por_item = [pdf._linhas_tecnicas_item(it) for it in sorted(pedido_obj.itens, key=lambda x: x.id)]

    assert not any("Vidro" in ln or "Fundo" in ln or "Paspatour" in ln for ln in linhas_por_item[0])
    assert "  - Paspatour: 3.00 cm" in linhas_por_item[1]
    assert not any("Vidro" in ln or "Fundo" in ln for ln in linhas_por_item[1])
    assert "  - Vidro (incolor_comb): 30.00 x 40.00 cm" in linhas_por_item[2]
    assert "  - Fundo (MDF_PDF_COMB): 30.00 x 40.00 cm" in linhas_por_item[3]
    assert "  - Vidro/Fundo (incolor_comb / MDF_PDF_COMB): 30.00 x 40.00 cm" in linhas_por_item[4]
