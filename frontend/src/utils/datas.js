/**
 * Quantidade padrão de dias úteis aplicada à validade de orçamentos quando não configurada pelo servidor.
 */
export const VALIDADE_PADRAO_DIAS_UTEIS = 5;

/**
 * Converte uma data local (Date) para string ISO YYYY-MM-DD sem deslocamento por fuso UTC.
 *
 * @param {Date} data Data JavaScript local a formatar.
 * @returns {string} Data formatada em YYYY-MM-DD.
 */
export function formatarDataIsoLocal(data) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

/**
 * Retorna a data corrente do navegador no formato YYYY-MM-DD.
 *
 * @param {Date} [referencia=new Date()] Data de referência opcional para testes.
 * @returns {string} Data local de hoje no formato YYYY-MM-DD.
 */
export function obterDataHojeIsoLocal(referencia = new Date()) {
  return formatarDataIsoLocal(referencia);
}

/**
 * Soma uma quantidade de dias úteis (segunda a sexta-feira) a uma data ISO YYYY-MM-DD.
 *
 * @param {string} dataIso Data-base no formato YYYY-MM-DD.
 * @param {number|string} diasUteis Quantidade inteira não negativa de dias úteis.
 * @returns {string} Data resultante no formato YYYY-MM-DD ou string vazia se a entrada for inválida.
 */
export function adicionarDiasUteis(dataIso, diasUteis) {
  if (!dataIso || !/^\d{4}-\d{2}-\d{2}$/.test(String(dataIso))) {
    return '';
  }

  const quantidade = Number(diasUteis);
  if (!Number.isInteger(quantidade) || quantidade < 0) {
    return '';
  }

  const [ano, mes, dia] = String(dataIso).split('-').map(Number);
  const cursor = new Date(ano, mes - 1, dia);
  if (
    cursor.getFullYear() !== ano ||
    cursor.getMonth() !== mes - 1 ||
    cursor.getDate() !== dia
  ) {
    return '';
  }

  let restantes = quantidade;
  while (restantes > 0) {
    cursor.setDate(cursor.getDate() + 1);
    const diaSemana = cursor.getDay();
    if (diaSemana !== 0 && diaSemana !== 6) {
      restantes -= 1;
    }
  }

  return formatarDataIsoLocal(cursor);
}

/**
 * Subtrai uma quantidade de dias úteis (segunda a sexta-feira) de uma data ISO YYYY-MM-DD.
 *
 * @param {string} dataIso Data-base no formato YYYY-MM-DD.
 * @param {number|string} diasUteis Quantidade inteira não negativa de dias úteis.
 * @returns {string} Data resultante em YYYY-MM-DD ou string vazia se a entrada for inválida.
 */
export function subtrairDiasUteis(dataIso, diasUteis) {
  if (!dataIso || !/^\d{4}-\d{2}-\d{2}$/.test(String(dataIso))) {
    return '';
  }

  const quantidade = Number(diasUteis);
  if (!Number.isInteger(quantidade) || quantidade < 0) {
    return '';
  }

  const [ano, mes, dia] = String(dataIso).split('-').map(Number);
  const cursor = new Date(ano, mes - 1, dia);
  if (
    cursor.getFullYear() !== ano ||
    cursor.getMonth() !== mes - 1 ||
    cursor.getDate() !== dia
  ) {
    return '';
  }

  let restantes = quantidade;
  while (restantes > 0) {
    cursor.setDate(cursor.getDate() - 1);
    const diaSemana = cursor.getDay();
    if (diaSemana !== 0 && diaSemana !== 6) {
      restantes -= 1;
    }
  }

  return formatarDataIsoLocal(cursor);
}
