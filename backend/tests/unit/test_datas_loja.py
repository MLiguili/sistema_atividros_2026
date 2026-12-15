"""
Testes unitários do módulo de datas e fuso horário da loja.
"""

from datetime import date, datetime

import pytest

from app.services.datas import adicionar_dias_uteis, obter_data_atual_loja, obter_fuso_loja


def test_adicionar_dias_uteis_pulando_fins_de_semana():
    """
    Deve pular sábados e domingos mantendo apenas segunda a sexta-feira.
    """
    sexta = date(2026, 12, 11)
    assert adicionar_dias_uteis(sexta, 0) == sexta
    assert adicionar_dias_uteis(sexta, 1) == date(2026, 12, 14)
    assert adicionar_dias_uteis(sexta, 5) == date(2026, 12, 18)

    sabado = date(2026, 12, 12)
    assert adicionar_dias_uteis(sabado, 1) == date(2026, 12, 14)


def test_adicionar_dias_uteis_negativo_lanca_erro():
    """
    Deve rejeitar quantidade negativa de dias úteis.
    """
    with pytest.raises(ValueError):
        adicionar_dias_uteis(date(2026, 12, 15), -1)


def test_obter_fuso_e_data_atual_loja():
    """
    Deve retornar um fuso válido com offset -03:00 e uma instância date correspondente.
    """
    fuso = obter_fuso_loja()
    offset = datetime(2026, 7, 1, 12, 0, tzinfo=fuso).utcoffset()
    assert offset is not None
    assert offset.total_seconds() == -3 * 3600
    assert isinstance(obter_data_atual_loja(), date)
