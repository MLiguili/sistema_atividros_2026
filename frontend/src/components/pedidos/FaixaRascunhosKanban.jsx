import React from 'react';
import { FileEdit } from 'lucide-react';
import Button from '../ui/Button';

/**
 * Faixa discreta exibida acima do Kanban quando há orçamentos em rascunho aguardando confirmação (#21).
 *
 * @param {{
 *   quantidade: number,
 *   onVerRascunhos: () => void
 * }} props Propriedades da faixa de rascunhos.
 * @returns {JSX.Element | null} Faixa informativa ou null se não houver rascunhos.
 */
const FaixaRascunhosKanban = ({ quantidade, onVerRascunhos }) => {
  if (!quantidade || quantidade <= 0) return null;

  const texto =
    quantidade === 1
      ? '1 orçamento em rascunho aguardando confirmação'
      : `${quantidade} orçamentos em rascunho aguardando confirmação`;

  return (
    <div className="at-kanban-rascunhos-bar" role="region" aria-label="Orçamentos em rascunho">
      <span className="at-kanban-rascunhos-bar__texto">
        <FileEdit size={16} aria-hidden="true" />
        <span>{texto}</span>
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onVerRascunhos}>
        Ver rascunhos
      </Button>
    </div>
  );
};

export default FaixaRascunhosKanban;
