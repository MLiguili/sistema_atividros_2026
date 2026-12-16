import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarClock,
  Clock,
  Columns3,
  Frame,
  Maximize2,
  Minimize2,
  RotateCcw,
  Zap,
} from 'lucide-react';
import LogoAtividros from '../components/ui/LogoAtividros';
import Button from '../components/ui/Button';
import Callout from '../components/ui/Callout';
import EmptyState from '../components/ui/EmptyState';
import StatusBadge from '../components/ui/StatusBadge';
import { useToast } from '../context/ContextoToast';
import { buscarTodosPedidosConfirmados } from '../services/pedidosKanbanService';
import { obterDataHojeIsoLocal } from '../utils/datas';
import { formatarNomeCliente, resolverUrlMidia } from '../utils/formatadores';
import {
  COLUNAS_KANBAN,
  RAIAS_FINANCEIRAS,
  classificarUrgenciaPrazo,
  filtrarPedidosPorRaia,
  ordenarCardsCelulaTv,
} from '../utils/kanban';

export const INTERVALO_POLLING_TV_MS = 30000;

/**
 * Formata uma instância Date em horário local curto HH:MM.
 *
 * @param {Date} [data=new Date()] Data/hora de referência.
 * @returns {string} Horário HH:MM.
 */
function formatarHoraMinuto(data = new Date()) {
  return data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Seleciona o ícone adequado ao estado de urgência do prazo de entrega.
 *
 * @param {'atrasado' | 'hoje' | 'normal' | 'sem'} estado Estado de urgência do prazo.
 * @returns {JSX.Element} Ícone correspondente em 13px.
 */
function renderizarIconeUrgencia(estado) {
  if (estado === 'atrasado') return <AlertTriangle size={13} aria-hidden="true" />;
  if (estado === 'hoje') return <CalendarClock size={13} aria-hidden="true" />;
  if (estado === 'normal') return <Calendar size={13} aria-hidden="true" />;
  return <Clock size={13} aria-hidden="true" />;
}

/**
 * Chip compacto de moldura com miniatura oficial (ou ícone fallback) e código visível a distância.
 *
 * @param {{ moldura: { moldura_id: number, codigo: string, url_miniatura?: string | null } }} props Dados da moldura.
 * @returns {JSX.Element} Chip de moldura somente leitura.
 */
const ChipMolduraTv = ({ moldura }) => {
  const [erroMini, setErroMini] = useState(false);
  const urlMini = resolverUrlMidia(moldura.url_miniatura);

  useEffect(() => {
    setErroMini(false);
  }, [urlMini]);

  return (
    <span className="at-tv-moldura-chip">
      {urlMini && !erroMini ? (
        <img
          className="at-tv-moldura-chip__thumb"
          src={urlMini}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setErroMini(true)}
        />
      ) : (
        <Frame size={14} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--at-color-text-secondary)' }} />
      )}
      <span className="at-mono at-code-nowrap">{moldura.codigo}</span>
    </span>
  );
};

/**
 * Cartão individual somente leitura exibido nas colunas do Modo TV com miniatura opcional da capa.
 *
 * @param {{ pedido: object, hojeIso: string }} props Dados do pedido e data local de referência.
 * @returns {JSX.Element} Card formatado para leitura a distância.
 */
const CardPedidoTv = ({ pedido, hojeIso }) => {
  const [erroThumb, setErroThumb] = useState(false);
  const urlCapa = resolverUrlMidia(pedido.capa_miniatura_url);

  useEffect(() => {
    setErroThumb(false);
  }, [urlCapa]);

  const urgencia = classificarUrgenciaPrazo(pedido.prazo_entrega, hojeIso);
  const nomeCliente = formatarNomeCliente(pedido.cliente, pedido.cliente_id);
  const exibirThumb = Boolean(urlCapa) && !erroThumb;
  const ehInicioAutomatico =
    pedido.status_producao === 'na_fila' && Boolean(pedido.movido_automaticamente_fila);
  const exibirTags = ehInicioAutomatico || pedido.status_financeiro === 'estornado';

  return (
    <article
      className={`at-tv-card ${urgencia.cardClass} ${ehInicioAutomatico ? 'at-tv-card--auto-fila' : ''}`.trim()}
      aria-label={`Pedido ${pedido.numero_pedido}`}
    >
      <div className="at-tv-card__top">
        <span className="at-tv-card__numero at-num">#{pedido.numero_pedido}</span>
        <span className={`at-tv-prazo ${urgencia.badgeClass}`}>
          {renderizarIconeUrgencia(urgencia.estado)}
          <span>{urgencia.label}</span>
        </span>
      </div>

      {exibirThumb ? (
        <div className="at-tv-card__body">
          <img
            className="at-tv-card__thumb"
            src={urlCapa}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setErroThumb(true)}
          />
          <div className="at-tv-card__info">
            <p className="at-tv-card__cliente">{nomeCliente}</p>
            {exibirTags && (
              <div className="at-tv-card__tags">
                {ehInicioAutomatico && (
                  <span className="at-badge-auto-fila">
                    <Zap size={12} aria-hidden="true" /> Início Automático
                  </span>
                )}
                {pedido.status_financeiro === 'estornado' && (
                  <StatusBadge eixo="financeiro" status="estornado" />
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <p className="at-tv-card__cliente">{nomeCliente}</p>
          {exibirTags && (
            <div className="at-tv-card__tags">
              {ehInicioAutomatico && (
                <span className="at-badge-auto-fila">
                  <Zap size={12} aria-hidden="true" /> Início Automático
                </span>
              )}
              {pedido.status_financeiro === 'estornado' && (
                <StatusBadge eixo="financeiro" status="estornado" />
              )}
            </div>
          )}
        </>
      )}

      {(pedido.molduras_resumo || []).length > 0 && (
        <div className="at-tv-card__molduras">
          {pedido.molduras_resumo.map((m) => (
            <ChipMolduraTv key={m.moldura_id} moldura={m} />
          ))}
        </div>
      )}
    </article>
  );
};

/**
 * Painel de Produção em Tela Cheia (/pedidos/tv) somente leitura para TVs da oficina (1920x1080 e 4K).
 * Reutiliza o DTO leve de GET /pedidos/paginado e o agrupamento em 3 raias financeiras,
 * ocultando valores em R$ e ações operacionais, com polling resiliente de 30 segundos.
 *
 * @returns {JSX.Element} Painel TV em tela cheia.
 */
const PedidosTv = () => {
  const { notificar } = useToast();
  const [pedidos, setPedidos] = useState([]);
  const [carregandoInicial, setCarregandoInicial] = useState(true);
  const [erroSync, setErroSync] = useState(false);
  const [ultimoSync, setUltimoSync] = useState('');
  const [horaAtual, setHoraAtual] = useState(() => formatarHoraMinuto());
  const [hojeIso, setHojeIso] = useState(() => obterDataHojeIsoLocal());
  const [emTelaCheia, setEmTelaCheia] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );

  const desmontadoRef = useRef(false);
  const emRequisicaoRef = useRef(false);

  const carregarQuadro = useCallback(async () => {
    if (emRequisicaoRef.current || desmontadoRef.current) return;
    emRequisicaoRef.current = true;

    try {
      const resultado = await buscarTodosPedidosConfirmados({
        deveContinuar: () => !desmontadoRef.current,
      });
      if (!resultado || desmontadoRef.current) return;

      setPedidos(resultado.itens);
      setErroSync(false);
      setUltimoSync(formatarHoraMinuto());
    } catch {
      if (!desmontadoRef.current) {
        setErroSync(true);
      }
    } finally {
      emRequisicaoRef.current = false;
      if (!desmontadoRef.current) {
        setCarregandoInicial(false);
      }
    }
  }, []);

  useEffect(() => {
    desmontadoRef.current = false;
    carregarQuadro();

    let intervaloPolling = null;

    const iniciarPolling = () => {
      if (intervaloPolling) clearInterval(intervaloPolling);
      if (typeof document !== 'undefined' && document.hidden) return;
      intervaloPolling = setInterval(() => {
        carregarQuadro();
      }, INTERVALO_POLLING_TV_MS);
    };

    const aoMudarVisibilidade = () => {
      if (document.hidden) {
        if (intervaloPolling) {
          clearInterval(intervaloPolling);
          intervaloPolling = null;
        }
      } else {
        setHoraAtual(formatarHoraMinuto());
        setHojeIso(obterDataHojeIsoLocal());
        carregarQuadro();
        iniciarPolling();
      }
    };

    iniciarPolling();

    const intervaloRelogio = setInterval(() => {
      setHoraAtual(formatarHoraMinuto());
      setHojeIso(obterDataHojeIsoLocal());
    }, 15000);

    const aoMudarTelaCheia = () => {
      setEmTelaCheia(Boolean(document.fullscreenElement));
    };

    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    document.addEventListener('fullscreenchange', aoMudarTelaCheia);

    return () => {
      desmontadoRef.current = true;
      if (intervaloPolling) clearInterval(intervaloPolling);
      clearInterval(intervaloRelogio);
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      document.removeEventListener('fullscreenchange', aoMudarTelaCheia);
    };
  }, [carregarQuadro]);

  const alternarTelaCheia = async () => {
    try {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        }
        return;
      }
      if (typeof document.documentElement?.requestFullscreen === 'function') {
        await document.documentElement.requestFullscreen();
      } else {
        notificar('Use F11 para entrar em tela cheia', 'info');
      }
    } catch {
      notificar('Use F11 para entrar em tela cheia', 'info');
    }
  };

  return (
    <div className="at-tv-page">
      <header className="at-tv-header">
        <div className="at-tv-header__brand">
          <LogoAtividros compact subtitle="" />
          <span className="at-tv-header__divider" aria-hidden="true" />
          <h1 className="at-tv-header__title">Produção em Andamento</h1>
          <span className="at-badge at-tv-header__count at-num">
            {pedidos.length} {pedidos.length === 1 ? 'ativo' : 'ativos'}
          </span>
        </div>

        <div className="at-tv-header__meta">
          <span className="at-tv-clock at-num" aria-label="Horário atual">
            {horaAtual}
          </span>

          {erroSync && ultimoSync ? (
            <span className="at-tv-sync at-tv-sync--warn" role="status">
              Reconectando · último sync às {ultimoSync}
            </span>
          ) : ultimoSync ? (
            <span className="at-tv-sync" role="status">
              <span className="at-tv-sync__dot" aria-hidden="true" />
              Atualizado às {ultimoSync}
            </span>
          ) : (
            <span className="at-tv-sync" role="status">
              Sincronizando...
            </span>
          )}

          <Button type="button" variant="secondary" size="sm" onClick={alternarTelaCheia}>
            {emTelaCheia ? (
              <>
                <Minimize2 size={14} aria-hidden="true" /> Sair da Tela Cheia
              </>
            ) : (
              <>
                <Maximize2 size={14} aria-hidden="true" /> Tela Cheia
              </>
            )}
          </Button>

          <Link to="/pedidos" className="at-btn at-btn--ghost at-btn--sm">
            <ArrowLeft size={14} aria-hidden="true" /> Voltar
          </Link>
        </div>
      </header>

      <main className="at-tv-board">
        {carregandoInicial ? (
          <p className="at-muted">Carregando quadro de produção...</p>
        ) : erroSync && !ultimoSync ? (
          <Callout variant="danger">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--at-space-3)', flexWrap: 'wrap' }}>
              <span>Não foi possível carregar os pedidos de produção.</span>
              <Button type="button" variant="secondary" size="sm" onClick={carregarQuadro}>
                Tentar novamente
              </Button>
            </div>
          </Callout>
        ) : pedidos.length === 0 ? (
          <EmptyState
            icon={<Columns3 size={40} aria-hidden="true" />}
            title="Nenhum pedido em produção"
            description="Pedidos confirmados aparecerão automaticamente neste painel assim que entrarem na oficina."
          />
        ) : (
          <>
            <div className="at-tv-board__header-row">
              {COLUNAS_KANBAN.map((col) => {
                const qtdColuna = pedidos.filter((p) => p.status_producao === col.key).length;
                return (
                  <div
                    key={col.key}
                    className="at-tv-col-head"
                    role="region"
                    aria-label={`Coluna ${col.label}`}
                  >
                    <h2>{col.label}</h2>
                    <span className="at-badge at-num">{qtdColuna}</span>
                  </div>
                );
              })}
            </div>

            {RAIAS_FINANCEIRAS.map((raia) => {
              const IconeRaia = raia.Icon;
              const pedidosRaia = filtrarPedidosPorRaia(pedidos, raia);
              const totalRaia = pedidosRaia.length;
              const qtdEstornados =
                raia.key === 'sem_pagamento'
                  ? pedidosRaia.filter((p) => p.status_financeiro === 'estornado').length
                  : 0;

              return (
                <section
                  key={raia.key}
                  className={`at-tv-lane at-tv-lane--${raia.key} ${totalRaia === 0 ? 'at-tv-lane--vazia' : ''}`.trim()}
                  aria-label={`Raia ${raia.label}`}
                >
                  <div className="at-tv-lane__header">
                    <span className="at-tv-lane__pill">
                      <IconeRaia size={14} aria-hidden="true" />
                      <span>{raia.label}</span>
                      <span className="at-num">{totalRaia}</span>
                    </span>

                    {qtdEstornados > 0 && (
                      <span className="at-status at-status--financeiro-estornado">
                        <RotateCcw size={12} aria-hidden="true" />
                        · {qtdEstornados} {qtdEstornados === 1 ? 'estornado' : 'estornados'}
                      </span>
                    )}

                    {totalRaia === 0 && (
                      <span className="at-muted at-meta-xs">Nenhum pedido nesta faixa</span>
                    )}
                  </div>

                  {totalRaia > 0 && (
                    <div className="at-tv-lane__grid">
                      {COLUNAS_KANBAN.map((col) => {
                        const cards = ordenarCardsCelulaTv(
                          pedidosRaia.filter((p) => p.status_producao === col.key),
                          hojeIso,
                        );
                        return (
                          <div key={col.key} className="at-tv-cell">
                            {cards.length === 0 ? (
                              <div className="at-tv-cell--vazia" aria-hidden="true" />
                            ) : (
                              cards.map((pedido) => (
                                <CardPedidoTv key={pedido.id} pedido={pedido} hojeIso={hojeIso} />
                              ))
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}
      </main>
    </div>
  );
};

export default PedidosTv;
