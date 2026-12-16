import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/config';
import { useToast } from '../context/ContextoToast';
import {
  adicionarClienteAoCache,
  carregarBaseOperacaoComCache,
  possuiBaseOperacaoEmCache,
} from '../services/baseOperacaoPedidosCache';
import { buscarTodosPedidosConfirmados } from '../services/pedidosKanbanService';

const LIMITE_LISTA = 20;

const CONTADORES_VAZIOS = {
  todos: 0,
  rascunho: 0,
  confirmado: 0,
  entregue: 0,
  cancelado: 0,
  arquivado: 0,
};

const CATALOGOS_VAZIOS = {
  molduras: [],
  vidros: [],
  fundos: [],
  tabelaVidro: [],
  tabelaFundo: [],
  tabelaPaspatour: [],
};

/**
 * Verifica se o objeto de pedido já possui o grafo completo (itens, pagamentos e eventos)
 * carregado em memória, dispensando nova chamada a GET /pedidos/{id}.
 *
 * @param {object | null | undefined} pedido Objeto de pedido (resumo ou completo).
 * @returns {boolean} Verdadeiro se o pedido já estiver completo.
 */
export function pedidoEhCompleto(pedido) {
  return Boolean(
    pedido &&
      Array.isArray(pedido.itens) &&
      Array.isArray(pedido.pagamentos) &&
      Array.isArray(pedido.eventos),
  );
}

/**
 * Calcula a visibilidade de um pedido conforme a visão ativa (Kanban ou Lista) e filtro de status geral.
 *
 * @param {object} pedido Pedido avaliado.
 * @param {'kanban'|'lista'} visao Modo de visualização ativo.
 * @param {string} filtroGeral Filtro por status_geral na lista.
 * @returns {boolean} Verdadeiro se o pedido deve permanecer listado na tela atual.
 */
function pedidoVisivelNaVisao(pedido, visao, filtroGeral) {
  if (!pedido) return false;
  if (visao === 'kanban') return pedido.status_geral === 'confirmado';
  return !filtroGeral || pedido.status_geral === filtroGeral;
}

/**
 * Hook de estado e operações da página de Pedidos: busca com debounce seguro, carga única
 * otimizada no Kanban (limit=200), catálogos lazy com cache de sessão e modais sob demanda.
 *
 * @returns {object} Estado completo e ações para a página de Pedidos.
 */
export function usePedidosOperacao() {
  const { notificar } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const termoUrl = searchParams.get('q') || '';
  const [termoBusca, setTermoBusca] = useState(termoUrl);
  const ultimaUrlAplicadaRef = useRef(termoUrl);
  const requisicaoAtualRef = useRef(0);
  const carregouAlgumaVezRef = useRef(false);

  const reqDetalheRef = useRef(0);
  const reqFormRef = useRef(0);
  const reqPagamentoRef = useRef(0);
  const ultimoAlvoDetalheRef = useRef(null);
  const ultimoAlvoFormRef = useRef(null);
  const ultimoAlvoPagamentoRef = useRef(null);

  const [visao, setVisao] = useState('kanban');
  const [filtroGeral, setFiltroGeral] = useState('');
  const [pedidos, setPedidos] = useState([]);
  const pedidosRef = useRef(pedidos);
  pedidosRef.current = pedidos;

  const [totalLista, setTotalLista] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [contadoresGeral, setContadoresGeral] = useState(CONTADORES_VAZIOS);

  const [clientes, setClientes] = useState([]);
  const [catalogos, setCatalogos] = useState(CATALOGOS_VAZIOS);
  const [parametros, setParametros] = useState(null);

  const [carregamentoInicial, setCarregamentoInicial] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState('');

  const [formAberto, setFormAberto] = useState(false);
  const [pedidoEdicao, setPedidoEdicao] = useState(null);
  const [itemCalculadoraPendente, setItemCalculadoraPendente] = useState(null);
  const [carregandoForm, setCarregandoForm] = useState(false);
  const [erroForm, setErroForm] = useState('');

  const [detalheAberto, setDetalheAberto] = useState(false);
  const [pedidoDetalhe, setPedidoDetalhe] = useState(null);
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const [erroDetalhe, setErroDetalhe] = useState('');
  const [detalheRecemCriado, setDetalheRecemCriado] = useState(false);

  const [pedidoBaixa, setPedidoBaixa] = useState(null);

  const [pagamentoAberto, setPagamentoAberto] = useState(false);
  const [pedidoPagamento, setPedidoPagamento] = useState(null);
  const [carregandoPagamento, setCarregandoPagamento] = useState(false);
  const [erroPagamento, setErroPagamento] = useState('');

  const garantirBaseOperacao = useCallback(async () => {
    const base = await carregarBaseOperacaoComCache();
    setClientes(base.clientes);
    setCatalogos(base.catalogos);
    setParametros(base.parametros);
    return base;
  }, []);

  const registrarClienteCriado = useCallback((novoCliente) => {
    setClientes((atual) => [novoCliente, ...atual]);
    adicionarClienteAoCache(novoCliente);
  }, []);

  useEffect(() => {
    if (termoUrl === ultimaUrlAplicadaRef.current) return;
    ultimaUrlAplicadaRef.current = termoUrl;
    setTermoBusca(termoUrl);
  }, [termoUrl]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const limpo = termoBusca.trim();
      if (limpo === termoUrl) return;
      ultimaUrlAplicadaRef.current = limpo;
      const proximo = new URLSearchParams(searchParams);
      if (limpo) proximo.set('q', limpo);
      else proximo.delete('q');
      setSearchParams(proximo, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [termoBusca, termoUrl, searchParams, setSearchParams]);

  const limparBusca = useCallback(() => {
    ultimaUrlAplicadaRef.current = '';
    setTermoBusca('');
    const proximo = new URLSearchParams(searchParams);
    proximo.delete('q');
    setSearchParams(proximo, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    let ativo = true;
    const idReq = ++requisicaoAtualRef.current;

    const carregar = async () => {
      if (carregouAlgumaVezRef.current) {
        setAtualizando(true);
      } else {
        setCarregamentoInicial(true);
      }
      setErro('');
      try {
        if (visao === 'kanban') {
          const resultado = await buscarTodosPedidosConfirmados({
            q: termoUrl,
            deveContinuar: () => ativo && idReq === requisicaoAtualRef.current,
          });
          if (!resultado || !ativo || idReq !== requisicaoAtualRef.current) return;

          setPedidos(resultado.itens);
          const contadoresResp = resultado.contadoresGeral || CONTADORES_VAZIOS;
          setContadoresGeral(contadoresResp);
          setTotalLista(contadoresResp.todos ?? resultado.itens.length);
          setTemMais(false);
        } else {
          const resp = await api.get('/pedidos/paginado', {
            params: {
              limit: LIMITE_LISTA,
              offset: 0,
              ...(filtroGeral ? { status_geral: filtroGeral } : {}),
              ...(termoUrl ? { q: termoUrl } : {}),
            },
          });
          if (!ativo || idReq !== requisicaoAtualRef.current) return;

          const dados = resp.data;
          if (Array.isArray(dados)) {
            const filtrados = filtroGeral ? dados.filter((p) => p.status_geral === filtroGeral) : dados;
            setPedidos(filtrados);
            setTotalLista(filtrados.length);
            setTemMais(false);
            setContadoresGeral(CONTADORES_VAZIOS);
          } else {
            setPedidos(dados?.itens || []);
            setTotalLista(dados?.total ?? 0);
            setTemMais(Boolean(dados?.tem_mais));
            setContadoresGeral(dados?.contadores_geral || CONTADORES_VAZIOS);
          }
        }
      } catch (err) {
        if (ativo && idReq === requisicaoAtualRef.current) {
          setErro(err.response?.data?.detail || 'Erro ao carregar pedidos.');
        }
      } finally {
        if (ativo && idReq === requisicaoAtualRef.current) {
          carregouAlgumaVezRef.current = true;
          setCarregamentoInicial(false);
          setAtualizando(false);
        }
      }
    };

    carregar();
    return () => {
      ativo = false;
    };
  }, [visao, filtroGeral, termoUrl]);

  const abrirDetalheExistente = useCallback(async (pedidoOuId) => {
    ultimoAlvoDetalheRef.current = pedidoOuId;
    setDetalheRecemCriado(false);
    setErroDetalhe('');

    if (typeof pedidoOuId === 'object' && pedidoEhCompleto(pedidoOuId)) {
      reqDetalheRef.current += 1;
      setPedidoDetalhe(pedidoOuId);
      setCarregandoDetalhe(false);
      setDetalheAberto(true);
      return;
    }

    const idAlvo = typeof pedidoOuId === 'object' ? pedidoOuId?.id : pedidoOuId;
    if (!idAlvo) return;

    const reqId = ++reqDetalheRef.current;
    setPedidoDetalhe(typeof pedidoOuId === 'object' ? pedidoOuId : { id: idAlvo });
    setCarregandoDetalhe(true);
    setDetalheAberto(true);

    try {
      const resp = await api.get(`/pedidos/${idAlvo}`);
      if (reqId !== reqDetalheRef.current) return;
      setPedidoDetalhe(resp.data);
    } catch (err) {
      if (reqId !== reqDetalheRef.current) return;
      setErroDetalhe(err.response?.data?.detail || 'Não foi possível carregar os detalhes do pedido.');
    } finally {
      if (reqId === reqDetalheRef.current) {
        setCarregandoDetalhe(false);
      }
    }
  }, []);

  const tentarNovamenteDetalhe = useCallback(() => {
    if (ultimoAlvoDetalheRef.current !== null) {
      abrirDetalheExistente(ultimoAlvoDetalheRef.current);
    }
  }, [abrirDetalheExistente]);

  const fecharDetalhe = useCallback(() => {
    reqDetalheRef.current += 1;
    setDetalheAberto(false);
    setPedidoDetalhe(null);
    setCarregandoDetalhe(false);
    setErroDetalhe('');
    setDetalheRecemCriado(false);
  }, []);

  const carregarDadosFormulario = useCallback(
    async (tipo, pedido = null) => {
      ultimoAlvoFormRef.current = { tipo, pedido };
      const precisaPedidoCompleto = tipo === 'edicao' && pedido && !pedidoEhCompleto(pedido);
      const precisaBase = !possuiBaseOperacaoEmCache();

      if (!precisaPedidoCompleto && !precisaBase) {
        reqFormRef.current += 1;
        setCarregandoForm(false);
        setErroForm('');
        if (tipo === 'edicao') setPedidoEdicao(pedido);
        garantirBaseOperacao().catch(() => {});
        return;
      }

      const reqId = ++reqFormRef.current;
      setCarregandoForm(true);
      setErroForm('');
      try {
        const [, pedidoCompleto] = await Promise.all([
          garantirBaseOperacao(),
          precisaPedidoCompleto ? api.get(`/pedidos/${pedido.id}`).then((r) => r.data) : Promise.resolve(pedido),
        ]);
        if (reqId !== reqFormRef.current) return;
        if (tipo === 'edicao') {
          setPedidoEdicao(pedidoCompleto);
        }
      } catch (err) {
        if (reqId !== reqFormRef.current) return;
        setErroForm(err.response?.data?.detail || 'Não foi possível carregar os catálogos ou o pedido.');
      } finally {
        if (reqId === reqFormRef.current) {
          setCarregandoForm(false);
        }
      }
    },
    [garantirBaseOperacao],
  );

  const abrirNovoOrcamento = useCallback(() => {
    setPedidoEdicao(null);
    setItemCalculadoraPendente(null);
    setFormAberto(true);
    carregarDadosFormulario('novo', null);
  }, [carregarDadosFormulario]);

  const abrirEdicaoRascunho = useCallback(
    (pedido) => {
      reqDetalheRef.current += 1;
      setDetalheAberto(false);
      setPedidoDetalhe(null);
      setDetalheRecemCriado(false);
      setPedidoEdicao(pedido);
      setItemCalculadoraPendente(null);
      setFormAberto(true);
      carregarDadosFormulario('edicao', pedido);
    },
    [carregarDadosFormulario],
  );

  const tentarNovamenteForm = useCallback(() => {
    const ultimo = ultimoAlvoFormRef.current;
    if (ultimo) {
      carregarDadosFormulario(ultimo.tipo, ultimo.pedido);
    }
  }, [carregarDadosFormulario]);

  const fecharForm = useCallback(() => {
    reqFormRef.current += 1;
    setFormAberto(false);
    setCarregandoForm(false);
    setErroForm('');
    setItemCalculadoraPendente(null);
  }, []);

  const abrirPagamento = useCallback(async (pedido) => {
    if (!pedido) return;
    ultimoAlvoPagamentoRef.current = pedido;
    setErroPagamento('');

    if (pedidoEhCompleto(pedido)) {
      reqPagamentoRef.current += 1;
      setPedidoPagamento(pedido);
      setCarregandoPagamento(false);
      setPagamentoAberto(true);
      return;
    }

    const reqId = ++reqPagamentoRef.current;
    setPedidoPagamento(pedido);
    setCarregandoPagamento(true);
    setPagamentoAberto(true);

    try {
      const resp = await api.get(`/pedidos/${pedido.id}`);
      if (reqId !== reqPagamentoRef.current) return;
      setPedidoPagamento(resp.data);
    } catch (err) {
      if (reqId !== reqPagamentoRef.current) return;
      setErroPagamento(err.response?.data?.detail || 'Não foi possível carregar os pagamentos do pedido.');
    } finally {
      if (reqId === reqPagamentoRef.current) {
        setCarregandoPagamento(false);
      }
    }
  }, []);

  const tentarNovamentePagamento = useCallback(() => {
    if (ultimoAlvoPagamentoRef.current) {
      abrirPagamento(ultimoAlvoPagamentoRef.current);
    }
  }, [abrirPagamento]);

  const fecharPagamento = useCallback(() => {
    reqPagamentoRef.current += 1;
    setPagamentoAberto(false);
    setPedidoPagamento(null);
    setCarregandoPagamento(false);
    setErroPagamento('');
  }, []);

  useEffect(() => {
    if (location.state?.itemCalculadora) {
      setItemCalculadoraPendente(location.state.itemCalculadora);
      setPedidoEdicao(null);
      setFormAberto(true);
      carregarDadosFormulario('novo', null);
      navigate('/pedidos', { replace: true, state: {} });
    } else if (location.state?.abrirPedidoId) {
      const idAlvo = location.state.abrirPedidoId;
      navigate('/pedidos', { replace: true, state: {} });
      abrirDetalheExistente(idAlvo);
    }
  }, [location.state, navigate, carregarDadosFormulario, abrirDetalheExistente]);

  const atualizarContadoresServidor = useCallback(() => {
    api
      .get('/pedidos/paginado', {
        params: {
          limit: 0,
          offset: 0,
          ...(termoUrl ? { q: termoUrl } : {}),
        },
      })
      .then((resp) => {
        const cont = resp.data?.contadores_geral;
        if (!cont) return;
        setContadoresGeral(cont);
        if (visao === 'lista') {
          setTotalLista(filtroGeral ? (cont[filtroGeral] ?? 0) : (cont.todos ?? 0));
        }
      })
      .catch(() => {});
  }, [termoUrl, visao, filtroGeral]);

  const sincronizarPedido = (atualizado) => {
    const anterior = pedidosRef.current.find((p) => p.id === atualizado.id);
    const visivel = pedidoVisivelNaVisao(atualizado, visao, filtroGeral);

    setPedidos((lista) => {
      const jaExiste = lista.some((p) => p.id === atualizado.id);
      if (!visivel) {
        return jaExiste ? lista.filter((p) => p.id !== atualizado.id) : lista;
      }
      return jaExiste
        ? lista.map((p) => (p.id === atualizado.id ? atualizado : p))
        : [atualizado, ...lista];
    });

    if (!anterior) {
      setContadoresGeral((atual) => ({
        ...atual,
        todos: (atual.todos || 0) + 1,
        [atualizado.status_geral]: (atual[atualizado.status_geral] || 0) + 1,
      }));
      if (visao === 'lista' && visivel) {
        setTotalLista((t) => t + 1);
      }
    } else if (anterior.status_geral !== atualizado.status_geral) {
      setContadoresGeral((atual) => ({
        ...atual,
        [anterior.status_geral]: Math.max(0, (atual[anterior.status_geral] || 0) - 1),
        [atualizado.status_geral]: (atual[atualizado.status_geral] || 0) + 1,
      }));
      if (visao === 'lista' && filtroGeral) {
        setTotalLista((t) => (visivel ? t + 1 : Math.max(0, t - 1)));
      }
    }

    if (detalheAberto && pedidoDetalhe?.id === atualizado.id) setPedidoDetalhe(atualizado);
    if (pagamentoAberto && pedidoPagamento?.id === atualizado.id) setPedidoPagamento(atualizado);
    atualizarContadoresServidor();
  };

  /**
   * Sincroniza localmente os anexos e metadados de capa de um pedido após upload, troca de capa ou exclusão.
   *
   * @param {object} pedidoAlvo Pedido atualizado.
   * @param {Array<object>} novosAnexos Lista atualizada de anexos do pedido.
   */
  const atualizarAnexosPedido = (pedidoAlvo, novosAnexos) => {
    const capa = (novosAnexos || []).find((item) => item.eh_capa) || null;
    const capaAnexoId = capa ? capa.id : null;
    const capaMiniaturaUrl =
      capaAnexoId !== null ? `/pedidos/${pedidoAlvo.id}/anexos/${capaAnexoId}/miniatura` : null;

    setPedidos((lista) =>
      lista.map((p) =>
        p.id === pedidoAlvo.id
          ? {
              ...p,
              capa_anexo_id: capaAnexoId,
              capa_miniatura_url: capaMiniaturaUrl,
            }
          : p,
      ),
    );

    if (detalheAberto && pedidoDetalhe?.id === pedidoAlvo.id) {
      setPedidoDetalhe((atual) =>
        atual && atual.id === pedidoAlvo.id
          ? {
              ...atual,
              anexos: novosAnexos,
              capa_anexo_id: capaAnexoId,
              capa_miniatura_url: capaMiniaturaUrl,
            }
          : atual,
      );
    }
  };

  const mudarStatus = async (pedido, eixo, novoStatus) => {
    try {
      const resp = await api.patch(`/pedidos/${pedido.id}/status`, { eixo, novo_status: novoStatus });
      setDetalheRecemCriado(false);
      sincronizarPedido(resp.data);
      notificar(`Pedido ${pedido.numero_pedido} atualizado com sucesso.`);
    } catch (err) {
      notificar(err.response?.data?.detail || 'Não foi possível atualizar o status.', 'danger');
    }
  };

  /**
   * Ajusta o tempo estimado de produção em dias úteis (rascunho ou confirmado) e sincroniza a fila.
   *
   * @param {object} pedido Pedido alvo.
   * @param {number} tempoEstimadoDias Novo valor inteiro entre 0 e 365 dias úteis.
   * @returns {Promise<object>} Pedido atualizado pelo servidor.
   */
  const atualizarTempoProducao = async (pedido, tempoEstimadoDias) => {
    const resp = await api.patch(`/pedidos/${pedido.id}/tempo-producao`, {
      tempo_estimado_producao_dias: tempoEstimadoDias,
    });
    setDetalheRecemCriado(false);
    sincronizarPedido(resp.data);
    notificar(
      resp.data.status_producao === 'na_fila' && resp.data.movido_automaticamente_fila
        ? `Tempo estimado atualizado e ${pedido.numero_pedido} movido automaticamente para Na Fila.`
        : `Tempo estimado de produção de ${pedido.numero_pedido} atualizado.`,
    );
    return resp.data;
  };

  /**
   * Ajusta prazo de entrega, validade (em rascunho) e tempo estimado pós-criação e sincroniza fila.
   *
   * @param {object} pedido Pedido alvo.
   * @param {object} payloadPrazos Campos de prazo e validade aceitos por PATCH /pedidos/{id}/prazos.
   * @returns {Promise<object>} Pedido atualizado pelo servidor.
   */
  const atualizarPrazos = async (pedido, payloadPrazos) => {
    const resp = await api.patch(`/pedidos/${pedido.id}/prazos`, payloadPrazos);
    setDetalheRecemCriado(false);
    sincronizarPedido(resp.data);
    notificar(
      resp.data.status_producao === 'na_fila' && resp.data.movido_automaticamente_fila
        ? `Prazos atualizados e ${pedido.numero_pedido} movido automaticamente para Na Fila.`
        : `Prazos de ${pedido.numero_pedido} atualizados.`,
    );
    return resp.data;
  };

  const baixarPdf = async (pedido) => {
    try {
      const resp = await api.get(`/pedidos/${pedido.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `${pedido.numero_pedido}.pdf` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      notificar('Erro ao gerar o PDF do pedido.', 'danger');
    }
  };

  const excluirPedido = async (pedido) => {
    try {
      await api.delete(`/pedidos/${pedido.id}`);
      setPedidos((lista) => lista.filter((p) => p.id !== pedido.id));
      setContadoresGeral((atual) => ({
        ...atual,
        todos: Math.max(0, (atual.todos || 0) - 1),
        [pedido.status_geral]: Math.max(0, (atual[pedido.status_geral] || 0) - 1),
      }));
      if (visao === 'lista') {
        setTotalLista((t) => Math.max(0, t - 1));
      }
      fecharDetalhe();
      notificar(`Pedido ${pedido.numero_pedido} excluído.`);
      atualizarContadoresServidor();
    } catch (err) {
      notificar(err.response?.data?.detail || 'Erro ao excluir pedido.', 'danger');
    }
  };

  const carregarMais = async () => {
    if (visao !== 'lista' || carregamentoInicial || atualizando || carregandoMais || !temMais) return;
    const idReq = requisicaoAtualRef.current;
    setCarregandoMais(true);
    try {
      const resp = await api.get('/pedidos/paginado', {
        params: {
          limit: LIMITE_LISTA,
          offset: pedidosRef.current.length,
          ...(filtroGeral ? { status_geral: filtroGeral } : {}),
          ...(termoUrl ? { q: termoUrl } : {}),
        },
      });
      if (idReq !== requisicaoAtualRef.current) return;
      const dados = resp.data || {};
      const novosItens = Array.isArray(dados.itens) ? dados.itens : [];
      setPedidos((atuais) => {
        const idsExistentes = new Set(atuais.map((p) => p.id));
        return [...atuais, ...novosItens.filter((p) => !idsExistentes.has(p.id))];
      });
      if (typeof dados.total === 'number') setTotalLista(dados.total);
      setTemMais(Boolean(dados.tem_mais));
      if (dados.contadores_geral) setContadoresGeral(dados.contadores_geral);
    } catch (err) {
      notificar(err.response?.data?.detail || 'Erro ao carregar mais pedidos.', 'danger');
    } finally {
      setCarregandoMais(false);
    }
  };

  const onSalvoForm = (pedidoSalvo) => {
    const criadoAgora = !pedidoEdicao;
    sincronizarPedido(pedidoSalvo);
    notificar(`Pedido ${pedidoSalvo.numero_pedido} salvo!`);
    if (criadoAgora && pedidoSalvo.status_geral === 'rascunho') {
      setDetalheRecemCriado(true);
      setPedidoDetalhe(pedidoSalvo);
      setCarregandoDetalhe(false);
      setErroDetalhe('');
      setDetalheAberto(true);
    }
  };

  return {
    termoBusca,
    setTermoBusca,
    limparBusca,
    visao,
    setVisao,
    filtroGeral,
    setFiltroGeral,
    pedidos,
    totalLista,
    temMais,
    contadoresGeral,
    clientes,
    registrarClienteCriado,
    catalogos,
    parametros,
    carregamentoInicial,
    atualizando,
    carregandoMais,
    erro,
    formAberto,
    pedidoEdicao,
    itemCalculadoraPendente,
    carregandoForm,
    erroForm,
    abrirNovoOrcamento,
    abrirEdicaoRascunho,
    tentarNovamenteForm,
    fecharForm,
    onSalvoForm,
    detalheAberto,
    pedidoDetalhe,
    carregandoDetalhe,
    erroDetalhe,
    detalheRecemCriado,
    abrirDetalheExistente,
    tentarNovamenteDetalhe,
    fecharDetalhe,
    pedidoBaixa,
    setPedidoBaixa,
    pagamentoAberto,
    pedidoPagamento,
    carregandoPagamento,
    erroPagamento,
    abrirPagamento,
    tentarNovamentePagamento,
    fecharPagamento,
    notificar,
    sincronizarPedido,
    atualizarAnexosPedido,
    atualizarPrazos,
    atualizarTempoProducao,
    mudarStatus,
    baixarPdf,
    excluirPedido,
    carregarMais,
  };
}
