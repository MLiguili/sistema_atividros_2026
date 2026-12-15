import api from '../api/config';

export const LIMITE_KANBAN_PAGINADO = 200;

/**
 * Busca todos os pedidos confirmados usando o DTO leve de GET /pedidos/paginado (limit=200),
 * iterando automaticamente por páginas adicionais caso a oficina ultrapasse 200 confirmados.
 *
 * @param {{ q?: string, deveContinuar?: () => boolean }} [opcoes] Opções de busca e guarda assíncrona.
 * @returns {Promise<{ itens: Array<object>, contadoresGeral: object | null } | null>} Lista acumulada e contadores, ou null se cancelado.
 */
export async function buscarTodosPedidosConfirmados({ q = '', deveContinuar = () => true } = {}) {
  const resp = await api.get('/pedidos/paginado', {
    params: {
      status_geral: 'confirmado',
      limit: LIMITE_KANBAN_PAGINADO,
      offset: 0,
      ...(q ? { q } : {}),
    },
  });
  if (!deveContinuar()) return null;

  const dados = resp.data;
  if (Array.isArray(dados)) {
    const listaConfirmados = dados.filter((p) => p.status_geral === 'confirmado');
    return {
      itens: listaConfirmados,
      contadoresGeral: {
        todos: dados.length,
        rascunho: dados.filter((p) => p.status_geral === 'rascunho').length,
        confirmado: listaConfirmados.length,
        entregue: 0,
        cancelado: 0,
        arquivado: 0,
      },
    };
  }

  let itensAcumulados = Array.isArray(dados?.itens) ? [...dados.itens] : [];
  let temMaisPagina = Boolean(dados?.tem_mais);
  let offsetAtual = itensAcumulados.length;

  while (temMaisPagina && offsetAtual > 0) {
    const respExtra = await api.get('/pedidos/paginado', {
      params: {
        status_geral: 'confirmado',
        limit: LIMITE_KANBAN_PAGINADO,
        offset: offsetAtual,
        ...(q ? { q } : {}),
      },
    });
    if (!deveContinuar()) return null;

    const dadosExtra = respExtra.data || {};
    const lote = Array.isArray(dadosExtra.itens) ? dadosExtra.itens : [];
    if (lote.length === 0) break;

    const idsAtuais = new Set(itensAcumulados.map((p) => p.id));
    itensAcumulados = [...itensAcumulados, ...lote.filter((p) => !idsAtuais.has(p.id))];
    temMaisPagina = Boolean(dadosExtra.tem_mais);
    offsetAtual += lote.length;
  }

  return {
    itens: itensAcumulados,
    contadoresGeral: dados?.contadores_geral || null,
  };
}
