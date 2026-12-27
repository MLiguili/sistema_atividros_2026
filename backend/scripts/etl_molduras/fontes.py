from __future__ import annotations

import csv
import json
import re
import time
import unicodedata
from decimal import Decimal
from pathlib import Path

import fitz
import httpx
import openpyxl
from bs4 import BeautifulSoup

from scripts.etl_molduras.consolidador import RegistroFonteMoldura, parsear_decimal

URL_MOLDUCAMP_PADRAO = "https://molducamp.com.br"
URL_MOLDUSERV_PADRAO = "https://www.molduserv.com.br"
URL_PDF_MOLDURARTE_PADRAO = "https://moldurarte.com.br/downloads/moldurarte-edicao-11.pdf"

_RE_DIM_CM = re.compile(r"(\d+(?:[.,]\d+)?)\s*cm", re.IGNORECASE)
_RE_DIM_MM = re.compile(r"(\d+(?:[.,]\d+)?)\s*mm", re.IGNORECASE)
_RE_BARRA_M = re.compile(r"(\d+(?:[.,]\d+)?)\s*m\b", re.IGNORECASE)
_RE_PRECO_BR = re.compile(r"R\$\s*([\d.]+,\d{2}|\d+(?:[.,]\d+)?)", re.IGNORECASE)
_RE_LINHA_MOLDURARTE = re.compile(
    r"^(?P<codigo>[A-Z0-9][A-Z0-9/_-]{2,25})\s*[|;\-]?\s*"
    r"(?:(?:LARG(?:URA)?\s*[:=]?\s*)?(?P<largura>\d+(?:[.,]\d+)?)\s*(?P<un_larg>mm|cm))\s*[|;\-]?\s*"
    r"(?:(?:BARRA\s*[:=]?\s*)?(?P<barra>\d+(?:[.,]\d+)?)\s*m)\s*(?:[|;\-]?\s*(?:COR\s*[:=]?\s*)?(?P<cor>.+))?$",
    re.IGNORECASE,
)


def _limpar_cabecalho(texto: object) -> str:
    """
    Remove acentos e normaliza nome de coluna em CSV/XLSX para comparação segura.
    """
    decomposicao = unicodedata.normalize("NFKD", str(texto or "").strip().lower())
    sem_acento = "".join(c for c in decomposicao if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "_", sem_acento).strip("_")


def _extrair_largura_cm(texto: str) -> Decimal | None:
    """
    Extrai largura de barra em centímetros a partir de texto livre contendo 'cm' ou 'mm'.
    """
    match_cm = _RE_DIM_CM.search(texto)
    if match_cm:
        return parsear_decimal(match_cm.group(1))
    match_mm = _RE_DIM_MM.search(texto)
    if match_mm:
        val = parsear_decimal(match_mm.group(1))
        if val is not None:
            return val / Decimal("10")
    return None


def _extrair_tamanho_barra_m(texto: str) -> Decimal | None:
    """
    Extrai comprimento de barra em metros a partir de texto livre (ex.: '2,75 m').
    """
    match_m = _RE_BARRA_M.search(texto)
    if match_m:
        val = parsear_decimal(match_m.group(1))
        if val is not None and Decimal("0.5") <= val <= Decimal("10"):
            return val
    return None


def parsear_produto_molducamp(produto: dict) -> RegistroFonteMoldura | None:
    """
    Converte um objeto JSON da WooCommerce Store API (Molducamp) em RegistroFonteMoldura.
    """
    sku = str(produto.get("sku") or "").strip()
    nome = str(produto.get("name") or "").strip()
    codigo_bruto = sku or (nome.split()[0] if nome else "")
    if not codigo_bruto:
        return None

    cor: str | None = None
    marca: str | None = None
    largura_cm: Decimal | None = None
    tamanho_barra_m: Decimal | None = None

    for attr in produto.get("attributes") or []:
        nome_attr = _limpar_cabecalho(attr.get("name"))
        termos = [str(t.get("name") or "").strip() for t in (attr.get("terms") or []) if t.get("name")]
        valor_attr = ", ".join(termos)
        if not valor_attr:
            continue
        if "cor" in nome_attr or "acabamento" in nome_attr:
            cor = cor or valor_attr
        elif "marca" in nome_attr or "fabricante" in nome_attr:
            marca = marca or valor_attr
        elif "largura" in nome_attr or "perfil" in nome_attr:
            largura_cm = largura_cm or _extrair_largura_cm(valor_attr) or parsear_decimal(valor_attr)
        elif "barra" in nome_attr or "comprimento" in nome_attr:
            tamanho_barra_m = tamanho_barra_m or _extrair_tamanho_barra_m(valor_attr) or parsear_decimal(valor_attr)

    texto_aux = " ".join(
        [
            nome,
            BeautifulSoup(str(produto.get("short_description") or ""), "html.parser").get_text(" "),
            BeautifulSoup(str(produto.get("description") or ""), "html.parser").get_text(" "),
        ]
    )
    if largura_cm is None:
        largura_cm = _extrair_largura_cm(texto_aux)
    if tamanho_barra_m is None:
        tamanho_barra_m = _extrair_tamanho_barra_m(texto_aux)

    imagens = produto.get("images") or []
    url_foto = str(imagens[0].get("src")).strip() if imagens and imagens[0].get("src") else None

    prices = produto.get("prices") or {}
    preco_bruto_raw = parsear_decimal(prices.get("price"))
    minor_unit = int(prices.get("currency_minor_unit") or 2)
    preco_bruto: Decimal | None = None
    if preco_bruto_raw is not None and preco_bruto_raw > Decimal("0"):
        preco_bruto = preco_bruto_raw / (Decimal("10") ** minor_unit)

    return RegistroFonteMoldura(
        fonte="molducamp",
        codigo_bruto=codigo_bruto,
        largura_barra_cm=largura_cm,
        tamanho_barra_m=tamanho_barra_m,
        cor=cor,
        marca=marca,
        url_foto=url_foto,
        preco_bruto=preco_bruto,
        unidade_preco="metro",
        eh_fabricante_moldurarte="moldurarte" in f"{marca or ''} {texto_aux}".lower(),
    )


def coletar_molducamp_api(
    client: httpx.Client,
    url_base: str = URL_MOLDUCAMP_PADRAO,
    limite: int | None = None,
    pausa_s: float = 0.5,
) -> list[RegistroFonteMoldura]:
    """
    Coleta molduras públicas da WooCommerce Store API da Molducamp de forma sequencial.
    """
    registros: list[RegistroFonteMoldura] = []
    pagina = 1
    base = url_base.rstrip("/")

    while True:
        if pagina > 1 and pausa_s > 0:
            time.sleep(pausa_s)
        resp = client.get(
            f"{base}/wp-json/wc/store/v1/products",
            params={"per_page": 100, "page": pagina},
        )
        resp.raise_for_status()
        itens = resp.json()
        if not itens:
            break

        for produto in itens:
            reg = parsear_produto_molducamp(produto)
            if reg is not None:
                registros.append(reg)
                if limite is not None and len(registros) >= limite:
                    return registros

        total_paginas = int(resp.headers.get("X-WP-TotalPages") or 0)
        if total_paginas and pagina >= total_paginas:
            break
        if len(itens) < 100:
            break
        pagina += 1

    return registros


def _mapear_linha_tabela(linha_bruta: dict[str, object]) -> RegistroFonteMoldura | None:
    """
    Mapeia uma linha normalizada de CSV ou XLSX complementar da Molducamp em RegistroFonteMoldura.
    """
    norm = {_limpar_cabecalho(k): v for k, v in linha_bruta.items() if k is not None}
    codigo = str(
        norm.get("codigo") or norm.get("cod") or norm.get("referencia") or norm.get("sku") or ""
    ).strip()
    if not codigo:
        return None

    preco = parsear_decimal(
        norm.get("preco") or norm.get("custo") or norm.get("preco_custo") or norm.get("valor")
    )
    unidade = str(norm.get("unidade") or norm.get("un") or "metro").strip().lower() or "metro"
    tamanho_barra = parsear_decimal(
        norm.get("tamanho_barra") or norm.get("tamanho_barra_m") or norm.get("barra_m") or norm.get("barra")
    )
    largura_barra = parsear_decimal(
        norm.get("largura_barra") or norm.get("largura_barra_cm") or norm.get("largura")
    )
    qtd_pacote_dec = parsear_decimal(norm.get("qtd_barras") or norm.get("barras_pacote") or norm.get("qtd"))
    qtd_pacote = int(qtd_pacote_dec) if qtd_pacote_dec is not None and qtd_pacote_dec > 0 else None
    metros_pacote = parsear_decimal(norm.get("metros_pacote") or norm.get("metros"))
    cor = str(norm.get("cor") or "").strip() or None
    marca = str(norm.get("marca") or "").strip() or None

    return RegistroFonteMoldura(
        fonte="molducamp_tabela",
        codigo_bruto=codigo,
        largura_barra_cm=largura_barra,
        tamanho_barra_m=tamanho_barra,
        cor=cor,
        marca=marca,
        preco_bruto=preco,
        unidade_preco=unidade,
        qtd_barras_pacote=qtd_pacote,
        metros_pacote=metros_pacote,
        eh_fabricante_moldurarte="moldurarte" in (marca or "").lower(),
    )


def ler_tabela_molducamp(caminho: Path) -> list[RegistroFonteMoldura]:
    """
    Lê planilha complementar local da Molducamp em formato CSV ou XLSX.
    """
    sufixo = caminho.suffix.lower()
    registros: list[RegistroFonteMoldura] = []

    if sufixo == ".csv":
        with caminho.open("r", encoding="utf-8-sig", newline="") as arq:
            amostra = arq.read(2048)
            arq.seek(0)
            delimitador = ";" if amostra.count(";") > amostra.count(",") else ","
            for linha in csv.DictReader(arq, delimiter=delimitador):
                reg = _mapear_linha_tabela(linha)
                if reg is not None:
                    registros.append(reg)
        return registros

    if sufixo in {".xlsx", ".xlsm"}:
        wb = openpyxl.load_workbook(caminho, read_only=True, data_only=True)
        try:
            ws = wb.active
            linhas_iter = ws.iter_rows(values_only=True)
            cabecalhos = next(linhas_iter, None)
            if not cabecalhos:
                return []
            nomes_cols = [str(c or "") for c in cabecalhos]
            for valores in linhas_iter:
                linha_dict = dict(zip(nomes_cols, valores, strict=False))
                reg = _mapear_linha_tabela(linha_dict)
                if reg is not None:
                    registros.append(reg)
        finally:
            wb.close()
        return registros

    raise ValueError(f"Formato não suportado para --tabela-molducamp: {caminho.suffix} (use .csv ou .xlsx)")


def _extrair_produtos_json_ld(dado: object, acumulado: list[dict]) -> None:
    """
    Percorre recursivamente estruturas JSON-LD coletando objetos @type='Product'.
    """
    if isinstance(dado, list):
        for item in dado:
            _extrair_produtos_json_ld(item, acumulado)
        return
    if not isinstance(dado, dict):
        return
    tipo = str(dado.get("@type") or "").lower()
    if tipo == "product":
        acumulado.append(dado)
    for chave in ("@graph", "itemListElement", "item"):
        if chave in dado:
            _extrair_produtos_json_ld(dado[chave], acumulado)


def parsear_html_molduserv(html: str, url_base: str = URL_MOLDUSERV_PADRAO) -> list[RegistroFonteMoldura]:
    """
    Extrai molduras e preços públicos em R$ de páginas HTML/JSON-LD da Molduserv.
    """
    soup = BeautifulSoup(html, "html.parser")
    registros: list[RegistroFonteMoldura] = []
    codigos_vistos: set[str] = set()
    base = url_base.rstrip("/")

    for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
        conteudo = (script.string or script.get_text() or "").strip()
        if not conteudo:
            continue
        try:
            json_ld = json.loads(conteudo)
        except json.JSONDecodeError:
            continue

        produtos: list[dict] = []
        _extrair_produtos_json_ld(json_ld, produtos)
        for prod in produtos:
            sku = str(prod.get("sku") or "").strip()
            nome = str(prod.get("name") or "").strip()
            codigo_bruto = sku or (nome.split()[0] if nome else "")
            if not codigo_bruto or codigo_bruto in codigos_vistos:
                continue

            offers = prod.get("offers") or {}
            if isinstance(offers, list):
                offers = offers[0] if offers else {}
            preco = parsear_decimal(offers.get("price"))

            img = prod.get("image")
            if isinstance(img, list):
                img = img[0] if img else None
            url_foto = str(img).strip() if img else None
            if url_foto and url_foto.startswith("/"):
                url_foto = f"{base}{url_foto}"

            brand = prod.get("brand")
            marca = str(brand.get("name") if isinstance(brand, dict) else (brand or "")).strip() or None
            cor = str(prod.get("color") or "").strip() or None

            registros.append(
                RegistroFonteMoldura(
                    fonte="molduserv",
                    codigo_bruto=codigo_bruto,
                    largura_barra_cm=_extrair_largura_cm(nome),
                    tamanho_barra_m=_extrair_tamanho_barra_m(nome),
                    cor=cor,
                    marca=marca,
                    url_foto=url_foto,
                    preco_bruto=preco,
                    unidade_preco="metro",
                    eh_fabricante_moldurarte="moldurarte" in f"{marca or ''} {nome}".lower(),
                )
            )
            codigos_vistos.add(codigo_bruto)

    for card in soup.select("[data-sku], .product-card, .produto-card, article.product"):
        codigo_bruto = str(card.get("data-sku") or "").strip()
        if not codigo_bruto:
            titulo = card.select_one("h2, h3, .titulo, .product-title")
            texto_titulo = titulo.get_text(" ", strip=True) if titulo else ""
            codigo_bruto = texto_titulo.split()[0] if texto_titulo else ""
        if not codigo_bruto or codigo_bruto in codigos_vistos:
            continue

        texto_card = card.get_text(" ", strip=True)
        match_preco = _RE_PRECO_BR.search(texto_card)
        preco = parsear_decimal(match_preco.group(1)) if match_preco else None
        img_el = card.select_one("img[src]")
        url_foto = str(img_el.get("src")).strip() if img_el else None
        if url_foto and url_foto.startswith("/"):
            url_foto = f"{base}{url_foto}"

        registros.append(
            RegistroFonteMoldura(
                fonte="molduserv",
                codigo_bruto=codigo_bruto,
                largura_barra_cm=_extrair_largura_cm(texto_card),
                tamanho_barra_m=_extrair_tamanho_barra_m(texto_card),
                url_foto=url_foto,
                preco_bruto=preco,
                unidade_preco="metro",
                eh_fabricante_moldurarte="moldurarte" in texto_card.lower(),
            )
        )
        codigos_vistos.add(codigo_bruto)

    return registros


def coletar_molduserv(
    client: httpx.Client,
    url_base: str = URL_MOLDUSERV_PADRAO,
    limite: int | None = None,
    pausa_s: float = 0.8,
) -> list[RegistroFonteMoldura]:
    """
    Percorre páginas públicas de /loja/ na Molduserv com rate limiting sequencial.
    """
    base = url_base.rstrip("/")
    registros: list[RegistroFonteMoldura] = []
    pagina = 1

    while True:
        if pagina > 1 and pausa_s > 0:
            time.sleep(pausa_s)
        url = f"{base}/loja/" if pagina == 1 else f"{base}/loja/?pagina={pagina}"
        resp = client.get(url)
        resp.raise_for_status()
        lote = parsear_html_molduserv(resp.text, url_base=base)
        if not lote:
            break

        for reg in lote:
            registros.append(reg)
            if limite is not None and len(registros) >= limite:
                return registros

        soup = BeautifulSoup(resp.text, "html.parser")
        tem_proxima = soup.select_one(f"a[href*='pagina={pagina + 1}'], a[rel='next']")
        if not tem_proxima:
            break
        pagina += 1

    return registros


def parsear_texto_catalogo_moldurarte(texto: str) -> list[RegistroFonteMoldura]:
    """
    Extrai especificações técnicas (código, largura em cm, tamanho da barra em m e cor) do PDF Moldurarte.
    """
    registros: list[RegistroFonteMoldura] = []
    for linha in texto.splitlines():
        limpa = linha.strip()
        if not limpa:
            continue
        match = _RE_LINHA_MOLDURARTE.match(limpa)
        if not match:
            continue
        largura = parsear_decimal(match.group("largura"))
        if largura is None:
            continue
        if match.group("un_larg").lower() == "mm":
            largura = largura / Decimal("10")
        barra = parsear_decimal(match.group("barra"))
        cor = (match.group("cor") or "").strip() or None
        registros.append(
            RegistroFonteMoldura(
                fonte="moldurarte",
                codigo_bruto=match.group("codigo"),
                largura_barra_cm=largura,
                tamanho_barra_m=barra,
                cor=cor,
                marca="Moldurarte",
                eh_fabricante_moldurarte=True,
            )
        )
    return registros


def coletar_moldurarte_pdf(
    fonte_pdf: str = URL_PDF_MOLDURARTE_PADRAO,
    client: httpx.Client | None = None,
    cache_dir: Path = Path(".cache_etl"),
    sem_cache: bool = False,
    limite: int | None = None,
) -> list[RegistroFonteMoldura]:
    """
    Lê o catálogo PDF oficial da Moldurarte (arquivo local ou URL com cache simples em disco).
    """
    if fonte_pdf.startswith(("http://", "https://")):
        cache_dir.mkdir(parents=True, exist_ok=True)
        nome_arq = Path(fonte_pdf.split("?")[0]).name or "moldurarte.pdf"
        caminho_pdf = cache_dir / nome_arq

        if sem_cache or not caminho_pdf.exists():
            if client is None:
                raise ValueError("Cliente HTTP obrigatório para baixar PDF Moldurarte remoto.")
            tmp = caminho_pdf.with_suffix(".part")
            with client.stream("GET", fonte_pdf) as resp:
                resp.raise_for_status()
                with tmp.open("wb") as arq:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        arq.write(chunk)
            tmp.replace(caminho_pdf)
    else:
        caminho_pdf = Path(fonte_pdf)

    registros: list[RegistroFonteMoldura] = []
    with fitz.open(str(caminho_pdf)) as doc:
        for pagina in doc:
            for reg in parsear_texto_catalogo_moldurarte(pagina.get_text("text")):
                registros.append(reg)
                if limite is not None and len(registros) >= limite:
                    return registros

    return registros
