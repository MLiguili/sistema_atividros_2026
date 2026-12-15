import api from '../api/config';

/**
 * Tempo de vida (TTL) do cache de sessão dos catálogos operacionais de Pedidos (5 minutos).
 */
export const TTL_CACHE_BASE_OPERACAO_MS = 5 * 60 * 1000;

let cacheBase = null;
let promiseEmAndamento = null;

/**
 * Carrega os catálogos operacionais, clientes e parâmetros padrão de Pedidos com cache em sessão
 * (TTL de 5 minutos) e deduplicação de requisições concorrentes (in-flight sharing).
 *
 * Em caso de falha, limpa a promise pendente para permitir novas tentativas sem cache negativo.
 *
 * @returns {Promise<{
 *   clientes: Array<object>,
 *   catalogos: {
 *     molduras: Array<object>,
 *     vidros: Array<object>,
 *     fundos: Array<object>,
 *     tabelaVidro: Array<object>,
 *     tabelaFundo: Array<object>,
 *     tabelaPaspatour: Array<object>
 *   },
 *   parametros: object | null,
 *   carregadoEm: number
 * }>} Snapshot em cache da base operacional.
 */
export async function carregarBaseOperacaoComCache() {
  if (cacheBase && Date.now() - cacheBase.carregadoEm < TTL_CACHE_BASE_OPERACAO_MS) {
    return cacheBase;
  }

  if (promiseEmAndamento) {
    return promiseEmAndamento;
  }

  promiseEmAndamento = Promise.all([
    api.get('/clientes/'),
    api.get('/estoque/molduras'),
    api.get('/estoque/vidros'),
    api.get('/estoque/fundos'),
    api.get('/calculadora/tabela-vidro'),
    api.get('/calculadora/tabela-fundo'),
    api.get('/calculadora/tabela-paspatour'),
    api.get('/pedidos/parametros').catch(() => ({ data: null })),
  ])
    .then(([c, m, v, f, tv, tf, tp, paramsResp]) => {
      const parametrosValidos =
        paramsResp?.data && !Array.isArray(paramsResp.data) && paramsResp.data.validade_padrao_sugerida
          ? paramsResp.data
          : null;

      cacheBase = {
        clientes: Array.isArray(c.data) ? c.data : [],
        catalogos: {
          molduras: Array.isArray(m.data) ? m.data : [],
          vidros: Array.isArray(v.data) ? v.data : [],
          fundos: Array.isArray(f.data) ? f.data : [],
          tabelaVidro: Array.isArray(tv.data) ? tv.data : [],
          tabelaFundo: Array.isArray(tf.data) ? tf.data : [],
          tabelaPaspatour: Array.isArray(tp.data) ? tp.data : [],
        },
        parametros: parametrosValidos,
        carregadoEm: Date.now(),
      };
      return cacheBase;
    })
    .finally(() => {
      promiseEmAndamento = null;
    });

  return promiseEmAndamento;
}

/**
 * Atualiza a lista de clientes no cache em memória após o Cadastro Rápido de Cliente.
 *
 * @param {object} novoCliente Cliente recém-criado retornado pela API.
 */
export function adicionarClienteAoCache(novoCliente) {
  if (!cacheBase || !novoCliente) return;
  const jaExiste = cacheBase.clientes.some((c) => c.id === novoCliente.id);
  cacheBase = {
    ...cacheBase,
    clientes: jaExiste
      ? cacheBase.clientes.map((c) => (c.id === novoCliente.id ? novoCliente : c))
      : [novoCliente, ...cacheBase.clientes],
  };
}

/**
 * Indica se há cache válido de base operacional disponível em memória no momento.
 *
 * @returns {boolean} Verdadeiro se o cache existir e estiver dentro do TTL.
 */
export function possuiBaseOperacaoEmCache() {
  return Boolean(cacheBase && Date.now() - cacheBase.carregadoEm < TTL_CACHE_BASE_OPERACAO_MS);
}

/**
 * Invalida completamente o cache em memória e eventuais promessas em andamento (usado em logout e testes).
 */
export function limparCacheBaseOperacao() {
  cacheBase = null;
  promiseEmAndamento = null;
}
