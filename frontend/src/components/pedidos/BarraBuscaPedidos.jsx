import React from 'react';
import { Search, X } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';

/**
 * Barra de busca textual de pedidos por número ou nome/sobrenome do cliente.
 *
 * @param {{
 *   valor: string,
 *   onChange: (novoTermo: string) => void,
 *   onLimpar: () => void
 * }} props Propriedades do campo de busca.
 * @returns {JSX.Element} Barra de busca de pedidos.
 */
const BarraBuscaPedidos = ({ valor, onChange, onLimpar }) => (
  <Card style={{ marginBottom: 'var(--at-space-4)' }}>
    <div className="at-toolbar" style={{ marginBottom: 0 }}>
      <div className="at-search-box">
        <Search size={18} className="at-search-box__icon" aria-hidden="true" />
        <label htmlFor="busca-pedidos" className="at-sr-only">
          Buscar pedidos por número ou cliente
        </label>
        <input
          id="busca-pedidos"
          type="search"
          className="at-input at-search-box__input"
          placeholder="Buscar por número do pedido ou nome do cliente..."
          value={valor}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {valor && (
        <Button type="button" variant="secondary" size="sm" onClick={onLimpar}>
          <X size={15} aria-hidden="true" /> Limpar busca
        </Button>
      )}
    </div>
  </Card>
);

export default BarraBuscaPedidos;
