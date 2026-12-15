import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Botão padronizado do Design System Atividros.
 *
 * @param {{
 *   variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'icon',
 *   size?: 'md' | 'sm',
 *   loading?: boolean,
 *   className?: string,
 *   type?: 'button' | 'submit' | 'reset',
 *   children: React.ReactNode
 * } & React.ButtonHTMLAttributes<HTMLButtonElement>} props Propriedades do botão.
 * @returns {JSX.Element} Elemento button estilizado.
 */
const Button = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...rest
}) => {
  const classes = [
    'at-btn',
    `at-btn--${variant}`,
    size === 'sm' ? 'at-btn--sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading ? 'true' : undefined}
      {...rest}
    >
      {loading && <Loader2 size={14} className="at-spin" aria-hidden="true" />}
      {children}
    </button>
  );
};

export default Button;
