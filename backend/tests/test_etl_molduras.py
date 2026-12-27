import csv
import json
from decimal import Decimal
from pathlib import Path

import fitz
import httpx
import openpyxl
import pytest

from app.config import settings
from scripts.etl_molduras.atividros_api import (
    ClienteAtividrosAPI,
    aplicar_plano_carga,
    exportar_relatorios,
)
from scripts.etl_molduras.cli import executar_cli
from scripts.etl_molduras.consolidador import (
    RegistroFonteMoldura,
    carregar_mapa_codigos,
    consolidar_registros,
    converter_custo_para_metro,
    gerar_plano_carga,
    normalizar_codigo,
)
from scripts.etl_molduras.fontes import (
    coletar_molducamp_api,
    coletar_moldurarte_pdf,
    coletar_molduserv,
    ler_tabela_molducamp,
)


def test_normalizacao_ambiguidade_e_mapa_codigos(tmp_path: Path):
    """
    Valida normalização canônica, matching estrito 1:1, bloqueio por zeros à esquerda e resolução via CSV.
    """
    cod, est, flex = normalizar_codigo("REF 301/12")
    assert cod == "301-12"
    assert est == "30112"
    assert flex == "30112"

    regs_ambiguos = [
        RegistroFonteMoldura(fonte="molducamp", codigo_bruto="0301-12", largura_barra_cm=Decimal("4.00")),
        RegistroFonteMoldura(fonte="molduserv", codigo_bruto="301-12", largura_barra_cm=Decimal("4.00")),
    ]
    cons_amb, anom_amb = consolidar_registros(regs_ambiguos)
    assert any(a.tipo == "AMBIGUIDADE_CODIGO" for a in anom_amb)
    plano_amb, _ = gerar_plano_carga(cons_amb, existentes_atividros=[])
    assert all(it.acao == "BLOQUEADO_AMBIGUIDADE" for it in plano_amb)

    csv_mapa = tmp_path / "aliases.csv"
    csv_mapa.write_text("origem;destino\n0301-12;301-12\n", encoding="utf-8")
    mapa = carregar_mapa_codigos(csv_mapa)
    cons_res, anom_res = consolidar_registros(regs_ambiguos, mapa_codigos=mapa)
    assert not any(a.tipo == "AMBIGUIDADE_CODIGO" for a in anom_res)
    assert len(cons_res) == 1
    assert cons_res[0].codigo == "301-12"


def test_conversao_decimal_desempate_e_markup_configuravel():
    """
    Confirma conversão exata barra/pacote -> R$/m, maior custo conservador e ETL_MARKUP_PADRAO == 3.00.
    """
    assert settings.etl_markup_padrao == Decimal("3.00")

    custo_barra, err_b = converter_custo_para_metro(Decimal("54.00"), "barra", Decimal("2.70"))
    assert err_b is None
    assert custo_barra == Decimal("20.00")

    custo_pct, err_p = converter_custo_para_metro(Decimal("270.00"), "pacote", Decimal("2.70"), qtd_barras_pacote=5)
    assert err_p is None
    assert custo_pct == Decimal("20.00")

    assert converter_custo_para_metro(Decimal("50.00"), "barra", None)[1] == "SEM_TAMANHO_BARRA"
    assert converter_custo_para_metro(Decimal("50.00"), "caixa", Decimal("2.70"))[1] == "UNIDADE_INVALIDA"

    regs = [
        RegistroFonteMoldura(
            fonte="moldurarte",
            codigo_bruto="M-100",
            largura_barra_cm=Decimal("5.00"),
            tamanho_barra_m=Decimal("2.75"),
            cor="Dourada PDF",
        ),
        RegistroFonteMoldura(
            fonte="molducamp_tabela",
            codigo_bruto="M-100",
            cor="Ouro Velho",
            url_foto="https://img.local/m100.jpg",
            preco_bruto=Decimal("55.00"),
            unidade_preco="barra",
            tamanho_barra_m=Decimal("2.75"),
        ),
        RegistroFonteMoldura(
            fonte="molduserv",
            codigo_bruto="M/100",
            preco_bruto=Decimal("24.50"),
            unidade_preco="metro",
        ),
    ]
    cons, _ = consolidar_registros(regs)
    assert len(cons) == 1
    m = cons[0]
    assert m.marca == "Moldurarte"
    assert m.cor == "Ouro Velho"
    assert m.largura_barra_cm == Decimal("5.00")
    assert m.tamanho_barra_m == Decimal("2.75")
    assert m.preco_molducamp == Decimal("20.00")
    assert m.preco_molduserv == Decimal("24.50")
    assert m.preco_custo == Decimal("24.50")

    plano, _ = gerar_plano_carga(cons, existentes_atividros=[], markup=settings.etl_markup_padrao)
    assert plano[0].acao == "CRIAR"
    assert plano[0].preco_custo_novo == Decimal("24.50")
    assert plano[0].preco_venda_novo == Decimal("73.50")

    with pytest.raises(ValueError):
        gerar_plano_carga(cons, existentes_atividros=[], markup=Decimal("0.90"))


def test_parsers_offline_api_csv_xlsx_html_e_pdf_com_cache(tmp_path: Path):
    """
    Valida os 4 conectores KISS em ambiente 100% offline usando fixtures locais e httpx.MockTransport.
    """
    # 1. Molducamp Store API paginada (page 1 -> page 2)
    def transport_mc(request: httpx.Request) -> httpx.Response:
        page = request.url.params.get("page")
        if page == "1":
            itens = [
                {
                    "sku": "MC-01",
                    "name": "Moldura MC-01",
                    "prices": {"price": "0", "currency_minor_unit": 2},
                    "images": [{"src": "https://molducamp.com.br/fotos/mc01.jpg"}],
                    "attributes": [
                        {"name": "Cor", "terms": [{"name": "Preta"}]},
                        {"name": "Largura", "terms": [{"name": "3,5 cm"}]},
                    ],
                }
            ] * 100
            return httpx.Response(200, json=itens, headers={"X-WP-TotalPages": "2"})
        return httpx.Response(
            200,
            json=[
                {
                    "sku": "MC-02",
                    "name": "Moldura MC-02",
                    "prices": {"price": "1990", "currency_minor_unit": 2},
                    "images": [{"src": "https://molducamp.com.br/fotos/mc02.jpg"}],
                    "attributes": [{"name": "Cor", "terms": [{"name": "Branca"}]}],
                }
            ],
            headers={"X-WP-TotalPages": "2"},
        )

    with httpx.Client(transport=httpx.MockTransport(transport_mc)) as client_mc:
        regs_mc = coletar_molducamp_api(client_mc, pausa_s=0)
    assert len(regs_mc) == 101
    assert regs_mc[0].preco_bruto is None
    assert regs_mc[0].largura_barra_cm == Decimal("3.5")
    assert regs_mc[-1].codigo_bruto == "MC-02"
    assert regs_mc[-1].preco_bruto == Decimal("19.90")

    # 2. Tabela Molducamp CSV e XLSX
    csv_mc = tmp_path / "molducamp.csv"
    csv_mc.write_text(
        "codigo;custo;unidade;tamanho_barra;largura;cor;marca\n"
        "MC-01;54,00;barra;2,70;3,5;Preta;Moldurarte\n",
        encoding="utf-8",
    )
    regs_csv = ler_tabela_molducamp(csv_mc)
    assert len(regs_csv) == 1 and regs_csv[0].preco_bruto == Decimal("54.00")

    xlsx_mc = tmp_path / "molducamp.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["codigo", "preco", "unidade", "qtd_barras", "tamanho_barra"])
    ws.append(["MC-03", "270.00", "pacote", 5, "2.70"])
    wb.save(xlsx_mc)
    wb.close()
    regs_xlsx = ler_tabela_molducamp(xlsx_mc)
    assert len(regs_xlsx) == 1 and regs_xlsx[0].qtd_barras_pacote == 5

    # 3. Molduserv HTML + JSON-LD
    html_ms = """
    <html><head>
      <script type="application/ld+json">
      {"@type": "Product", "sku": "MS-10", "name": "Moldura MS-10 4cm",
       "image": "/img/ms10.jpg", "color": "Imbuia", "brand": {"name": "Moldurarte"},
       "offers": {"price": "32.80"}}
      </script>
    </head><body>
      <article class="product" data-sku="MS-11">
        <h3>MS-11 25mm</h3><span>R$ 18,50</span><img src="/img/ms11.png" />
      </article>
    </body></html>
    """

    def transport_ms(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=html_ms)

    with httpx.Client(transport=httpx.MockTransport(transport_ms)) as client_ms:
        regs_ms = coletar_molduserv(client_ms, pausa_s=0)
    assert [r.codigo_bruto for r in regs_ms] == ["MS-10", "MS-11"]
    assert regs_ms[0].preco_bruto == Decimal("32.80")
    assert regs_ms[1].preco_bruto == Decimal("18.50")
    assert regs_ms[1].largura_barra_cm == Decimal("2.5")

    # 4. Moldurarte PDF local + cache simples em disco para PDF remoto
    pdf_path = tmp_path / "moldurarte.pdf"
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "MR-500 | 40mm | 2,75m | Tabaco Fosco\nMR-501 | 5,0 cm | 2,70 m | Preta\n")
    pdf_bytes = doc.tobytes()
    doc.close()
    pdf_path.write_bytes(pdf_bytes)

    regs_pdf_local = coletar_moldurarte_pdf(str(pdf_path))
    assert len(regs_pdf_local) == 2
    assert regs_pdf_local[0].largura_barra_cm == Decimal("4.0")
    assert regs_pdf_local[0].tamanho_barra_m == Decimal("2.75")

    downloads = 0

    def transport_pdf(request: httpx.Request) -> httpx.Response:
        nonlocal downloads
        downloads += 1
        return httpx.Response(200, content=pdf_bytes)

    cache_dir = tmp_path / "cache"
    with httpx.Client(transport=httpx.MockTransport(transport_pdf)) as client_pdf:
        regs_1 = coletar_moldurarte_pdf("https://moldurarte.com.br/downloads/cat.pdf", client=client_pdf, cache_dir=cache_dir)
        regs_2 = coletar_moldurarte_pdf("https://moldurarte.com.br/downloads/cat.pdf", client=client_pdf, cache_dir=cache_dir)
        regs_3 = coletar_moldurarte_pdf(
            "https://moldurarte.com.br/downloads/cat.pdf", client=client_pdf, cache_dir=cache_dir, sem_cache=True
        )
    assert len(regs_1) == len(regs_2) == len(regs_3) == 2
    assert downloads == 2


def test_regras_sem_preco_alerta_variacao_put_exclusivo_e_idempotencia(tmp_path: Path):
    """
    Garante bloqueio padrão SEM_PRECO, alerta > 50% não bloqueante, PUT apenas de preco_custo,
    idempotência e tolerância a erro individual de foto.
    """
    regs = [
        RegistroFonteMoldura(
            fonte="moldurarte",
            codigo_bruto="EXIST-01",
            largura_barra_cm=Decimal("3.00"),
            tamanho_barra_m=Decimal("2.70"),
            cor="Preta",
            url_foto="https://cdn.local/exist01.jpg",
        ),
        RegistroFonteMoldura(
            fonte="molduserv",
            codigo_bruto="EXIST-01",
            preco_bruto=Decimal("40.00"),  # antes 20.00 -> +100% (> 50% -> alerta não bloqueante)
            unidade_preco="metro",
        ),
        RegistroFonteMoldura(
            fonte="molducamp",
            codigo_bruto="SEM-PRECO-01",
            largura_barra_cm=Decimal("4.00"),
            tamanho_barra_m=Decimal("2.70"),
            cor="Branca",
        ),
        RegistroFonteMoldura(
            fonte="molducamp",
            codigo_bruto="NOVA-FOTO-ERR",
            largura_barra_cm=Decimal("3.00"),
            tamanho_barra_m=Decimal("2.70"),
            cor="Dourada",
            preco_bruto=Decimal("30.00"),
            unidade_preco="metro",
            url_foto="https://cdn.local/falha.jpg",
        ),
    ]
    cons, _ = consolidar_registros(regs)
    existentes = [
        {
            "id": 7,
            "codigo": "EXIST-01",
            "preco_custo": "20.00",
            "preco_venda": "99.90",
            "quantidade": 14,
            "estoque_minimo": 3,
            "possui_foto": True,
        }
    ]

    plano, anomalias = gerar_plano_carga(cons, existentes_atividros=existentes, markup=Decimal("3.00"))
    por_cod = {it.moldura.codigo: it for it in plano}
    assert por_cod["SEM-PRECO-01"].acao == "BLOQUEADO_SEM_PRECO"
    assert por_cod["EXIST-01"].acao == "ATUALIZAR_CUSTO"
    assert "ALERTA_VARIACAO_ALTA" in por_cod["EXIST-01"].alertas
    assert por_cod["EXIST-01"].enviar_foto is False
    assert por_cod["NOVA-FOTO-ERR"].acao == "CRIAR"
    assert por_cod["NOVA-FOTO-ERR"].preco_venda_novo == Decimal("90.00")

    plano_sem_preco, _ = gerar_plano_carga(
        cons, existentes_atividros=existentes, markup=Decimal("3.00"), permitir_sem_preco=True
    )
    sem_p_liberado = next(it for it in plano_sem_preco if it.moldura.codigo == "SEM-PRECO-01")
    assert sem_p_liberado.acao == "CRIAR"
    assert sem_p_liberado.preco_custo_novo == Decimal("0.00")

    puts_capturados: list[dict] = []
    posts_criacao: list[dict] = []
    uploads_foto: list[str] = []

    def transport_api(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/autenticacao/entrar":
            return httpx.Response(200, json={"token_acesso": "jwt-ok", "tipo_token": "bearer"})
        if request.method == "PUT" and request.url.path == "/estoque/molduras/7":
            body = json.loads(request.content.decode("utf-8"))
            puts_capturados.append(body)
            return httpx.Response(200, json={**existentes[0], **body})
        if request.method == "POST" and request.url.path == "/estoque/molduras":
            body = json.loads(request.content.decode("utf-8"))
            posts_criacao.append(body)
            return httpx.Response(201, json={**body, "id": 88, "possui_foto": False})
        if request.method == "POST" and request.url.path == "/estoque/molduras/88/foto":
            uploads_foto.append(request.url.path)
            return httpx.Response(200, json={"id": 88, "possui_foto": True})
        if str(request.url) == "https://cdn.local/falha.jpg":
            return httpx.Response(404)
        return httpx.Response(200, content=b"fake-img", headers={"content-type": "image/jpeg"})

    with httpx.Client(transport=httpx.MockTransport(transport_api)) as http_mock:
        cli_api = ClienteAtividrosAPI("http://atividros.local", "admin", "123", client=http_mock)
        cli_api.autenticar()
        resumo, anom_exec = aplicar_plano_carga(cli_api, plano, http_download=http_mock, pausa_s=0)

    assert puts_capturados == [{"preco_custo": "40.00"}]  # Nunca envia preco_venda, quantidade ou estoque_minimo
    assert len(posts_criacao) == 1 and posts_criacao[0]["quantidade"] == 0
    assert resumo["criadas"] == 1
    assert resumo["custos_atualizados"] == 1
    assert resumo["bloqueadas"] == 1
    assert resumo["erros_foto"] == 1
    assert any(a.tipo == "ERRO_FOTO" for a in anom_exec)

    csv_path, json_path = exportar_relatorios(plano, [*anomalias, *anom_exec], resumo, tmp_path, "aplicar")
    assert csv_path.exists() and json_path.exists()
    dados_rel = json.loads(json_path.read_text(encoding="utf-8"))
    assert dados_rel["resumo_execucao"]["custos_atualizados"] == 1

    # 2ª execução idempotente (com custo já em 40.00 e possui_foto=True) -> 0 escritas, salvo --atualizar-fotos
    existentes_2 = [{**existentes[0], "preco_custo": "40.00"}]
    cons_exist = [c for c in cons if c.codigo == "EXIST-01"]
    plano_2, _ = gerar_plano_carga(cons_exist, existentes_atividros=existentes_2)
    assert plano_2[0].acao == "IGNORAR_SEM_MUDANCA" and plano_2[0].enviar_foto is False

    plano_foto, _ = gerar_plano_carga(cons_exist, existentes_atividros=existentes_2, atualizar_fotos=True)
    assert plano_foto[0].enviar_foto is True


def test_cli_dry_run_smoke_e_isolamento_docker(tmp_path: Path):
    """
    Executa CLI end-to-end em --dry-run offline e confirma isolamento do grupo etl fora do Dockerfile.
    """
    tabela_csv = tmp_path / "tab.csv"
    with tabela_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, delimiter=";")
        writer.writerow(["codigo", "preco", "unidade", "tamanho_barra", "largura", "cor"])
        writer.writerow(["CLI-01", "20.00", "metro", "2.70", "4.0", "Preta"])

    def transport_api(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/autenticacao/entrar":
            return httpx.Response(200, json={"token_acesso": "jwt-dry"})
        if request.method == "GET" and request.url.path == "/estoque/molduras":
            return httpx.Response(200, json=[])
        raise AssertionError(f"Dry-run não pode executar escrita: {request.method} {request.url}")

    with httpx.Client(transport=httpx.MockTransport(transport_api)) as mock_http:
        cli_api = ClienteAtividrosAPI("http://atividros.local", "admin", "123", client=mock_http)
        saida_dir = tmp_path / "rels"
        ret = executar_cli(
            argv=[
                "--dry-run",
                "--fontes",
                "molducamp_tabela",
                "--tabela-molducamp",
                str(tabela_csv),
                "--saida-dir",
                str(saida_dir),
                "--sem-fotos",
            ],
            http_client=mock_http,
            cliente_api=cli_api,
        )
    assert ret == 0
    assert len(list(saida_dir.glob("*.csv"))) == 1
    assert len(list(saida_dir.glob("*.json"))) == 1

    raiz_backend = Path(__file__).resolve().parents[1]
    pyproject_txt = (raiz_backend / "pyproject.toml").read_text(encoding="utf-8")
    dockerfile_txt = (raiz_backend / "Dockerfile").read_text(encoding="utf-8")
    assert "[tool.poetry.group.etl]" in pyproject_txt
    assert "optional = true" in pyproject_txt
    assert "--with etl" not in dockerfile_txt
    assert "poetry install --without dev" in dockerfile_txt
