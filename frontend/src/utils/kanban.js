import { BadgeCheck, CircleDollarSign, Coins } from 'lucide-react';
import { obterDataHojeIsoLocal } from './datas';

/**
 * Definição canônica das 6 colunas operacionais do Kanban de produção.
 */
export const COLUNAS_KANBAN = [
  { key: 'pendente', label: 'A Iniciar' },
  { key: 'aguardando_material', label: 'Aguard. Material' },
  { key: 'na_fila', label: 'Na Fila' },
  { key: 'em_producao', label: 'Em Produção' },
  { key: 'embalando', label: 'Embalando' },
  { key: 'pronto_entrega', label: 'Pronto p/ Entrega' },
];

/**
 * Definição vertical fixa das 3 raias financeiras do Kanban e do Modo TV (#36 / #39).
 */
export const RAIAS_FINANCEIRAS = [
  {
    key: 'sem_pagamento',
    label: 'Sem Pagamento',
    statuses: ['sem_pagamento', 'estornado'],
    Icon: CircleDollarSign,
  },
  {
    key: 'pagamento_parcial',
    label: 'Pgto. Parcial',
    statuses: ['pagamento_parcial'],
    Icon: Coins,
  },
  {
    key: 'pago_total',
    label: 'Pago Total',
    statuses: ['pago_total'],
    Icon: BadgeCheck,
  },
];

/**
 * Filtra os pedidos pertencentes a uma raia financeira específica.
 * Pedidos sem `status_financeiro` explícito são agrupados por segurança na primeira raia.
 *
 * @param {Array<object>} pedidos Lista de pedidos confirmados.
 * @param {{ key: string, statuses: string[] }} raia Definição da raia financeira.
 * @returns {Array<object>} Pedidos pertencentes à raia.
 */
export function filtrarPedidosPorRaia(pedidos, raia) {
  return pedidos.filter((p) => {
    if (raia.key === 'sem_pagamento') {
      return !p.status_financeiro || raia.statuses.includes(p.status_financeiro);
    }
    return raia.statuses.includes(p.status_financeiro);
  });
}

/**
 * Ordena os cartões dentro de uma célula no Kanban operacional priorizando `estornado` no topo
 * e, em seguida, `prazo_entrega` ascendente (nulos por último) com desempate estável por `id`.
 *
 * @param {Array<object>} cards Lista de pedidos da célula.
 * @returns {Array<object>} Cópia ordenada dos cartões.
 */
export function ordenarCardsCelulaKanban(cards) {
  return [...cards].sort((a, b) => {
    const aEstornado = a.status_financeiro === 'estornado' ? 0 : 1;
    const bEstornado = b.status_financeiro === 'estornado' ? 0 : 1;
    if (aEstornado !== bEstornado) return aEstornado - bEstornado;

    const prazoA = a.prazo_entrega || '\uffff';
    const prazoB = b.prazo_entrega || '\uffff';
    if (prazoA !== prazoB) return prazoA < prazoB ? -1 : 1;

    return (a.id || 0) - (b.id || 0);
  });
}

/**
 * Formata uma data ISO YYYY-MM-DD (ou timestamp ISO) para DD/MM compacto.
 *
 * @param {string} dataStr Data em formato YYYY-MM-DD.
 * @returns {string} Dia e mês no formato DD/MM.
 */
function formatarDiaMesCurto(dataStr) {
  const apenasData = String(dataStr).slice(0, 10);
  const partes = apenasData.split('-');
  if (partes.length !== 3) return '';
  return `${partes[2]}/${partes[1]}`;
}

/**
 * Classifica a urgência de prazo de entrega em relação à data local atual (4 estados WCAG AA).
 *
 * @param {string | null | undefined} prazoEntrega Data ISO YYYY-MM-DD.
 * @param {string} [hojeIso=obterDataHojeIsoLocal()] Data local de referência YYYY-MM-DD.
 * @returns {{
 *   estado: 'atrasado' | 'hoje' | 'normal' | 'sem',
 *   label: string,
 *   cardClass: string,
 *   badgeClass: string,
 *   ordemPrioridade: number
 * }} Metadados visuais e prioridade da urgência do prazo.
 */
export function classificarUrgenciaPrazo(prazoEntrega, hojeIso = obterDataHojeIsoLocal()) {
  if (!prazoEntrega) {
    return {
      estado: 'sem',
      label: 'Sem prazo',
      cardClass: '',
      badgeClass: 'at-tv-prazo--sem',
      ordemPrioridade: 4,
    };
  }

  const prazoIso = String(prazoEntrega).slice(0, 10);
  const diaMes = formatarDiaMesCurto(prazoIso);

  if (prazoIso < hojeIso) {
    return {
      estado: 'atrasado',
      label: diaMes ? `Atrasado · ${diaMes}` : 'Atrasado',
      cardClass: 'at-tv-card--atrasado',
      badgeClass: 'at-tv-prazo--atrasado',
      ordemPrioridade: 1,
    };
  }

  if (prazoIso === hojeIso) {
    return {
      estado: 'hoje',
      label: 'Entrega Hoje',
      cardClass: 'at-tv-card--hoje',
      badgeClass: 'at-tv-prazo--hoje',
      ordemPrioridade: 2,
    };
  }

  return {
    estado: 'normal',
    label: diaMes ? `Prazo ${diaMes}` : 'No prazo',
    cardClass: '',
    badgeClass: 'at-tv-prazo--normal',
    ordemPrioridade: 3,
  };
}

/**
 * Ordena os cartões dentro de uma célula do Modo TV:
 * `estornado` primeiro, depois `atrasado` (mais antigo no topo), `entrega hoje`,
 * `no prazo` (mais próximo no topo) e `sem prazo`, com desempate por `id`.
 *
 * @param {Array<object>} cards Lista de pedidos da célula.
 * @param {string} [hojeIso=obterDataHojeIsoLocal()] Data local de referência YYYY-MM-DD.
 * @returns {Array<object>} Cópia ordenada dos cartões.
 */
export function ordenarCardsCelulaTv(cards, hojeIso = obterDataHojeIsoLocal()) {
  return [...cards].sort((a, b) => {
    const aEstornado = a.status_financeiro === 'estornado' ? 0 : 1;
    const bEstornado = b.status_financeiro === 'estornado' ? 0 : 1;
    if (aEstornado !== bEstornado) return aEstornado - bEstornado;

    const urgA = classificarUrgenciaPrazo(a.prazo_entrega, hojeIso).ordemPrioridade;
    const urgB = classificarUrgenciaPrazo(b.prazo_entrega, hojeIso).ordemPrioridade;
    if (urgA !== urgB) return urgA - urgB;

    const prazoA = a.prazo_entrega ? String(a.prazo_entrega).slice(0, 10) : '\uffff';
    const prazoB = b.prazo_entrega ? String(b.prazo_entrega).slice(0, 10) : '\uffff';
    if (prazoA !== prazoB) return prazoA < prazoB ? -1 : 1;

    return (a.id || 0) - (b.id || 0);
  });
}
