import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ImageOff, Star } from 'lucide-react';
import Dialog from '../ui/Dialog';
import Button from '../ui/Button';
import {
  formatarData,
  formatarTamanhoArquivo,
  resolverUrlMidia,
} from '../../utils/formatadores';

/**
 * Lightbox para visualização em alta resolução de imagens e reprodução de vídeos anexados ao pedido.
 *
 * @param {{
 *   open: boolean,
 *   anexoAtivo: object | null,
 *   anexos?: Array<object>,
 *   podeEditar?: boolean,
 *   definindoCapaId?: number | null,
 *   onClose: () => void,
 *   onSelecionarAnexo: (id: number) => void,
 *   onDefinirCapa: (anexo: object) => Promise<void> | void
 * }} props Propriedades do modal de visualização.
 * @returns {JSX.Element | null} Diálogo lightbox/player de anexo.
 */
const ModalVisualizarAnexo = ({
  open,
  anexoAtivo,
  anexos = [],
  podeEditar = false,
  definindoCapaId = null,
  onClose,
  onSelecionarAnexo,
  onDefinirCapa,
}) => {
  const [erroMidia, setErroMidia] = useState(false);

  useEffect(() => {
    setErroMidia(false);
  }, [anexoAtivo?.id]);

  const indiceAtual = anexoAtivo ? anexos.findIndex((item) => item.id === anexoAtivo.id) : -1;
  const temAnterior = indiceAtual > 0;
  const temProximo = indiceAtual >= 0 && indiceAtual < anexos.length - 1;

  useEffect(() => {
    if (!open || !anexoAtivo || anexos.length <= 1) return undefined;

    const aoPressionarTecla = (evento) => {
      if (evento.key === 'ArrowLeft' && temAnterior) {
        onSelecionarAnexo(anexos[indiceAtual - 1].id);
      } else if (evento.key === 'ArrowRight' && temProximo) {
        onSelecionarAnexo(anexos[indiceAtual + 1].id);
      }
    };

    window.addEventListener('keydown', aoPressionarTecla);
    return () => window.removeEventListener('keydown', aoPressionarTecla);
  }, [open, anexoAtivo, anexos, indiceAtual, temAnterior, temProximo, onSelecionarAnexo]);

  if (!open || !anexoAtivo) return null;

  const urlArquivo = resolverUrlMidia(anexoAtivo.url_arquivo);
  const metadados = [
    anexoAtivo.largura && anexoAtivo.altura
      ? `${anexoAtivo.largura}×${anexoAtivo.altura} px`
      : null,
    formatarTamanhoArquivo(anexoAtivo.tamanho_bytes),
    anexoAtivo.criado_em ? formatarData(anexoAtivo.criado_em) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={anexoAtivo.nome_original}
      size="lg"
    >
      <div className="at-anexo-lightbox__media">
        {erroMidia ? (
          <div className="at-anexo-lightbox__fallback">
            <ImageOff size={32} aria-hidden="true" />
            <span>Não foi possível carregar este arquivo de mídia.</span>
          </div>
        ) : anexoAtivo.tipo === 'imagem' ? (
          <img
            className="at-anexo-lightbox__img"
            src={urlArquivo}
            alt={anexoAtivo.nome_original}
            onError={() => setErroMidia(true)}
          />
        ) : (
          <video
            key={anexoAtivo.id}
            className="at-anexo-lightbox__video"
            src={urlArquivo}
            controls
            playsInline
            preload="metadata"
            onError={() => setErroMidia(true)}
          />
        )}
      </div>

      <div className="at-anexo-lightbox__footer">
        <span className="at-muted at-meta-xs at-num">{metadados}</span>

        <div className="at-actions">
          {anexos.length > 1 && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!temAnterior}
                onClick={() => temAnterior && onSelecionarAnexo(anexos[indiceAtual - 1].id)}
              >
                <ChevronLeft size={14} aria-hidden="true" /> Anterior
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!temProximo}
                onClick={() => temProximo && onSelecionarAnexo(anexos[indiceAtual + 1].id)}
              >
                Próximo <ChevronRight size={14} aria-hidden="true" />
              </Button>
            </>
          )}

          {podeEditar && anexoAtivo.tipo === 'imagem' && !anexoAtivo.eh_capa && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={definindoCapaId === anexoAtivo.id}
              disabled={definindoCapaId !== null}
              onClick={() => onDefinirCapa(anexoAtivo)}
            >
              <Star size={14} aria-hidden="true" /> Definir como capa
            </Button>
          )}

          <a
            className="at-btn at-btn--secondary at-btn--sm"
            href={urlArquivo}
            download={anexoAtivo.nome_original}
          >
            <Download size={14} aria-hidden="true" /> Baixar arquivo
          </a>
        </div>
      </div>
    </Dialog>
  );
};

export default ModalVisualizarAnexo;
