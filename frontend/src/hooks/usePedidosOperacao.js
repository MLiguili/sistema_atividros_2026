import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/config';
import { useToast } from '../context/ContextoToast';

const LIMITE_LISTA = 20;

const CONTADORES_VAZIOS = {
  todos: 0,
  rascunho: 0,
  confirmado: 0,
  entregue: 0,
  cancelado: 0,
  arquivado: 0,
};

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
 * Hook de estado e operações da página de Pedidos: busca com debounce seguro, parâmetros da loja,
 * Kanban focado em pedidos confirmados, listagem paginada e sincronização de contadores.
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

  const [visao, setVisao] = useState('kanban');
  const [filtroGeral, setFiltroGeral] = useState('');
  const [pedidos, setPedidos] = useState([]);
  const pedidosRef = useRef(pedidos);
  pedidosRef.current = pedidos;

  const [totalLista, setTotalLista] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [contadoresGeral, setContadoresGeral] = useState(CONTADORES_VAZIOS);

  const [clientes, setClientes] = useState([]);
  const [catalogos, setCatalogos] = useState({
    molduras: [],
    vidros: [],
    fundos: [],
    tabelaVidro: [],
    tabelaFundo: [],
    tabelaPaspatour: [],
  });
  const [parametros, setParametros] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState('');

  const [formAberto, setFormAberto] = useState(false);
  const [pedidoEdicao, setPedidoEdicao] = useState(null);
  const [itemCalculadoraPendente, setItemCalculadoraPendente] = useState(null);
  const [pedidoDetalhe, setPedidoDetalhe] = useState(null);
  const [detalheRecemCriado, setDetalheRecemCriado] = useState(false);
  const [pedidoBaixa, setPedidoBaixa] = useState(null);
  const [pedidoPagamento, setPedidoPagamento] = useState(null);

  const carregarBaseOperacao = useCallback(async () => {
    try {
      const [c, m, v, f, tv, tf, tp, paramsResp] = await Promise.all([
        api.get('/clientes/'),
        api.get('/estoque/molduras'),
        api.get('/estoque/vidros'),
        api.get('/estoque/fundos'),
        api.get('/calculadora/tabela-vidro'),
        api.get('/calculadora/tabela-fundo'),
        api.get('/calculadora/tabela-paspatour'),
        api.get('/pedidos/parametros').catch(() => ({ data: null })),
      ]);
      setClientes(c.data || []);
      setCatalogos({
        molduras: m.data || [],
        vidros: v.data || [],
        fundos: f.data || [],
        tabelaVidro: tv.data || [],
        tabelaFundo: tf.data || [],
        tabelaPaspatour: tp.data || [],
      });
      if (paramsResp?.data && !Array.isArray(paramsResp.data) && paramsResp.data.validade_padrao_sugerida) {
        setParametros(paramsResp.data);
      }
    } catch (err) {
      setErro((atual) => atual || err.response?.data?.detail || 'Erro ao carregar catálogos.');
    }
  }, []);

  useEffect(() => {
    carregarBaseOperacao();
  }, [carregarBaseOperacao]);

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
      setCarregando(true);
      setErro('');
      try {
        if (visao === 'kanban') {
          const [respKanban, respContadores] = await Promise.all([
            api.get('/pedidos/', {
              params: {
                status_geral: 'confirmado',
                ...(termoUrl ? { q: termoUrl } : {}),
              },
            }),
            api
              .get('/pedidos/paginado', {
                params: {
                  limit: 1,
                  offset: 0,
                  ...(termoUrl ? { q: termoUrl } : {}),
                },
              })
              .catch(() => ({ data: null })),
          ]);
          if (!ativo || idReq !== requisicaoAtualRef.current) return;

          const listaKanban = Array.isArray(respKanban.data) ? respKanban.data : [];
          setPedidos(listaKanban);
          const contadoresResp = respContadores?.data?.contadores_geral;
          if (contadoresResp) {
            setContadoresGeral(contadoresResp);
            setTotalLista(contadoresResp.todos ?? listaKanban.length);
          } else {
            setContadoresGeral({
              ...CONTADORES_VAZIOS,
              confirmado: listaKanban.filter((p) => p.status_geral === 'confirmado').length,
              rascunho: listaKanban.filter((p) => p.status_geral === 'rascunho').length,
              todos: listaKanban.length,
            });
            setTotalLista(listaKanban.length);
          }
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
          setCarregando(false);
        }
      }
    };

    carregar();
    return () => {
      ativo = false;
    };
  }, [visao, filtroGeral, termoUrl]);

  useEffect(() => {
    if (location.state?.itemCalculadora) {
      setItemCalculadoraPendente(location.state.itemCalculadora);
      setPedidoEdicao(null);
      setFormAberto(true);
      navigate('/pedidos', { replace: true, state: {} });
    } else if (location.state?.abrirPedidoId && !carregando) {
      const idAlvo = location.state.abrirPedidoId;
      const encontrado = pedidosRef.current.find((p) => p.id === idAlvo);
      setDetalheRecemCriado(false);
      if (encontrado) {
        setPedidoDetalhe(encontrado);
      } else {
        api.get(`/pedidos/${idAlvo}`).then((r) => setPedidoDetalhe(r.data)).catch(() => {});
      }
      navigate('/pedidos', { replace: true, state: {} });
    }
  }, [location.state, navigate, carregando]);

  const atualizarContadoresServidor = useCallback(() => {
    api
      .get('/pedidos/paginado', {
        params: {
          limit: 1,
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

    if (pedidoDetalhe?.id === atualizado.id) setPedidoDetalhe(atualizado);
    if (pedidoPagamento?.id === atualizado.id) setPedidoPagamento(atualizado);
    atualizarContadoresServidor();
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
      setPedidoDetalhe(null);
      setDetalheRecemCriado(false);
      notificar(`Pedido ${pedido.numero_pedido} excluído.`);
      atualizarContadoresServidor();
    } catch (err) {
      notificar(err.response?.data?.detail || 'Erro ao excluir pedido.', 'danger');
    }
  };

  const carregarMais = async () => {
    if (visao !== 'lista' || carregando || carregandoMais || !temMais) return;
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

  const abrirDetalheExistente = (p) => {
    setDetalheRecemCriado(false);
    setPedidoDetalhe(p);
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
    setClientes,
    catalogos,
    parametros,
    carregando,
    carregandoMais,
    erro,
    formAberto,
    setFormAberto,
    pedidoEdicao,
    setPedidoEdicao,
    itemCalculadoraPendente,
    setItemCalculadoraPendente,
    pedidoDetalhe,
    setPedidoDetalhe,
    detalheRecemCriado,
    setDetalheRecemCriado,
    pedidoBaixa,
    setPedidoBaixa,
    pedidoPagamento,
    setPedidoPagamento,
    notificar,
    sincronizarPedido,
    mudarStatus,
    baixarPdf,
    excluirPedido,
    carregarMais,
    abrirDetalheExistente,
  };
}
