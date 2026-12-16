"""
Utilitários de data e fuso horário da loja (America/Sao_Paulo).
"""

from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def obter_fuso_loja() -> tzinfo:
    """
    Retorna o fuso horário oficial da loja (America/Sao_Paulo), com fallback para -03:00.
    """
    try:
        return ZoneInfo("America/Sao_Paulo")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=-3))


def obter_data_atual_loja() -> date:
    """
    Retorna a data corrente considerando o fuso horário da loja (America/Sao_Paulo).
    """
    return datetime.now(obter_fuso_loja()).date()


def adicionar_dias_uteis(data_base: date, dias_uteis: int) -> date:
    """
    Soma uma quantidade de dias úteis (segunda a sexta-feira) à data informada.

    Não considera feriados locais ou nacionais; apenas sábados e domingos são pulados.
    """
    if dias_uteis < 0:
        raise ValueError("A quantidade de dias úteis não pode ser negativa.")

    data_corrente = data_base
    restantes = dias_uteis
    while restantes > 0:
        data_corrente += timedelta(days=1)
        if data_corrente.weekday() < 5:
            restantes -= 1
    return data_corrente


def subtrair_dias_uteis(data_alvo: date, dias_uteis: int) -> date:
    """
    Subtrai uma quantidade de dias úteis (segunda a sexta-feira) da data informada.

    Não considera feriados; sábados e domingos são pulados. Quando dias_uteis == 0,
    retorna a própria data_alvo.
    """
    if dias_uteis < 0:
        raise ValueError("A quantidade de dias úteis não pode ser negativa.")

    data_corrente = data_alvo
    restantes = dias_uteis
    while restantes > 0:
        data_corrente -= timedelta(days=1)
        if data_corrente.weekday() < 5:
            restantes -= 1
    return data_corrente
