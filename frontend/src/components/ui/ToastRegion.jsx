import React, { useCallback, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useToast } from '../../context/ContextoToast';

/**
 * Região acessível (aria-live="polite") para renderização das notificações toast ativas.
 * Utiliza Popover API (`popover="manual"`) para permanecer na top-layer acima de `<dialog>.showModal()`.
 *
 * @returns {JSX.Element} Container fixo de toasts.
 */
const ToastRegion = () => {
  const { toasts, removerToast } = useToast();
  const regionRef = useRef(null);

  const promoverPopover = useCallback(() => {
    const el = regionRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (typeof el.matches === 'function' && el.matches(':popover-open')) {
        el.hidePopover();
      }
      el.showPopover();
    } catch {
      // Ignora ambientes sem suporte completo à Popover API (ex.: JSDOM)
    }
  }, []);

  const ocultarPopover = useCallback(() => {
    const el = regionRef.current;
    if (!el || typeof el.hidePopover !== 'function') return;
    try {
      if (typeof el.matches !== 'function' || el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch {
      // Ignora ambientes sem suporte completo à Popover API
    }
  }, []);

  useEffect(() => {
    if (toasts.length > 0) {
      promoverPopover();
    } else {
      ocultarPopover();
    }
  }, [toasts, promoverPopover, ocultarPopover]);

  useEffect(() => {
    const aoAbrirDialog = () => {
      if (toasts.length > 0) {
        promoverPopover();
      }
    };
    window.addEventListener('atividros:dialog-aberto', aoAbrirDialog);
    return () => window.removeEventListener('atividros:dialog-aberto', aoAbrirDialog);
  }, [toasts.length, promoverPopover]);

  return (
    <div ref={regionRef} popover="manual" className="at-toast-region" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div key={toast.id} className={`at-toast at-toast--${toast.tipo}`}>
          <span>{toast.mensagem}</span>
          <button
            type="button"
            className="at-btn at-btn--icon"
            onClick={() => removerToast(toast.id)}
            aria-label="Dispensar notificação"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};

export default ToastRegion;
