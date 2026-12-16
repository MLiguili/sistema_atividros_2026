import React, { useEffect, useRef, useState } from 'react';
import { Frame, ImageOff, Trash2, UploadCloud } from 'lucide-react';
import api from '../../api/config';
import Button from '../ui/Button';
import Callout from '../ui/Callout';
import ConfirmDialog from '../ui/ConfirmDialog';
import Dialog from '../ui/Dialog';
import { useToast } from '../../context/ContextoToast';
import { limparCacheBaseOperacao } from '../../services/baseOperacaoPedidosCache';
import { resolverUrlMidia } from '../../utils/formatadores';

export const LIMITE_FOTO_MOLDURA_BYTES = 10 * 1024 * 1024;
const EXTENSOES_PERMITIDAS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const MIMES_PERMITIDOS = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Valida se o arquivo selecionado é uma imagem permitida (JPG, PNG ou WebP) até 10 MB.
 *
 * @param {File} arquivo Arquivo selecionado pelo usuário.
 * @returns {string} Mensagem de erro em PT-BR ou string vazia quando válido.
 */
function validarArquivoImagem(arquivo) {
  const mime = (arquivo?.type || '').toLowerCase();
  const ext = (arquivo?.name || '').split('.').pop()?.toLowerCase() || '';

  if (!MIMES_PERMITIDOS.has(mime) && !EXTENSOES_PERMITIDAS.has(ext)) {
    return 'Formato de imagem não suportado. Use JPG, PNG ou WebP.';
  }
  if (arquivo.size > LIMITE_FOTO_MOLDURA_BYTES) {
    return 'A foto da moldura excede o limite máximo de 10 MB.';
  }
  return '';
}

/**
 * Célula compacta da coluna Código nas tabelas de Estoque e Tabelas de Preço com miniatura 32×32px.
 *
 * @param {{ moldura: { codigo: string, url_miniatura?: string | null } }} props Dados da moldura.
 * @returns {JSX.Element} Célula com miniatura e código em fonte monoespaçada sem quebra.
 */
export const CelulaCodigoMoldura = ({ moldura }) => {
  const [erroImg, setErroImg] = useState(false);
  const urlMiniatura = resolverUrlMidia(moldura?.url_miniatura);

  useEffect(() => {
    setErroImg(false);
  }, [urlMiniatura]);

  return (
    <div className="at-moldura-codigo-cell">
      <div className="at-moldura-thumb-sm" aria-hidden="true">
        {urlMiniatura && !erroImg ? (
          <img
            src={urlMiniatura}
            alt=""
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }}
            onError={() => setErroImg(true)}
          />
        ) : (
          <Frame size={14} aria-hidden="true" />
        )}
      </div>
      <strong className="at-mono at-code-nowrap">{moldura?.codigo}</strong>
    </div>
  );
};

/**
 * Campo reutilizável de upload, preview, ampliação e remoção da foto oficial de uma moldura.
 * Suporta modo criação (arquivo pendente local com ObjectURL) e modo edição (API imediata).
 *
 * @param {{
 *   molduraEditando: object | null,
 *   arquivoPendente: File | null,
 *   onArquivoPendenteChange: (file: File | null) => void,
 *   onMolduraAtualizada?: (moldura: object) => void,
 *   disabled?: boolean
 * }} props Propriedades do campo de foto oficial.
 * @returns {JSX.Element} Bloco de gerenciamento de foto oficial da moldura.
 */
const FotoMolduraField = ({
  molduraEditando,
  arquivoPendente,
  onArquivoPendenteChange,
  onMolduraAtualizada,
  disabled = false,
}) => {
  const { notificar } = useToast();
  const inputRef = useRef(null);
  const [previewLocalUrl, setPreviewLocalUrl] = useState('');
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState('');
  const [erroThumb, setErroThumb] = useState(false);
  const [confirmRemoverAberto, setConfirmRemoverAberto] = useState(false);
  const [ampliarAberto, setAmpliarAberto] = useState(false);

  useEffect(() => {
    setErro('');
    setErroThumb(false);
  }, [molduraEditando?.id, molduraEditando?.url_miniatura]);

  useEffect(() => {
    if (!arquivoPendente) {
      setPreviewLocalUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(arquivoPendente);
    setPreviewLocalUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [arquivoPendente]);

  const ehEdicao = Boolean(molduraEditando?.id);
  const urlMiniaturaServidor = ehEdicao ? resolverUrlMidia(molduraEditando.url_miniatura) : '';
  const urlFotoServidor = ehEdicao ? resolverUrlMidia(molduraEditando.url_foto) : '';
  const previewAtivo = ehEdicao ? (erroThumb ? '' : urlMiniaturaServidor) : previewLocalUrl;

  const aoSelecionarArquivo = async (evento) => {
    const arquivo = evento.target.files?.[0] || null;
    evento.target.value = '';
    if (!arquivo) return;

    const mensagemErro = validarArquivoImagem(arquivo);
    if (mensagemErro) {
      setErro(mensagemErro);
      return;
    }

    setErro('');
    if (!ehEdicao) {
      onArquivoPendenteChange?.(arquivo);
      return;
    }

    setProcessando(true);
    try {
      const formData = new FormData();
      formData.append('arquivo', arquivo);
      const resp = await api.post(`/estoque/molduras/${molduraEditando.id}/foto`, formData, {
        headers: { 'Content-Type': undefined },
      });
      limparCacheBaseOperacao();
      onMolduraAtualizada?.(resp.data);
      notificar('Foto oficial da moldura atualizada.');
    } catch (err) {
      setErro(err.response?.data?.detail || 'Não foi possível enviar a foto oficial.');
    } finally {
      setProcessando(false);
    }
  };

  const confirmarRemocaoFoto = async () => {
    if (!ehEdicao || processando) return;
    setProcessando(true);
    setErro('');
    try {
      const resp = await api.delete(`/estoque/molduras/${molduraEditando.id}/foto`);
      limparCacheBaseOperacao();
      onMolduraAtualizada?.(resp.data);
      setConfirmRemoverAberto(false);
      notificar('Foto oficial removida da moldura.');
    } catch (err) {
      setErro(err.response?.data?.detail || 'Não foi possível remover a foto oficial.');
      setConfirmRemoverAberto(false);
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div className="at-moldura-foto-field">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="at-sr-only"
        aria-label="Selecionar foto oficial da moldura"
        onChange={aoSelecionarArquivo}
        disabled={disabled || processando}
      />

      {previewAtivo && ehEdicao && urlFotoServidor ? (
        <button
          type="button"
          className="at-moldura-foto-field__preview"
          style={{ cursor: 'pointer', padding: 0 }}
          aria-label={`Ampliar foto oficial da moldura ${molduraEditando.codigo}`}
          onClick={() => setAmpliarAberto(true)}
        >
          <img
            src={previewAtivo}
            alt={`Foto oficial de ${molduraEditando.codigo}`}
            onError={() => setErroThumb(true)}
          />
        </button>
      ) : (
        <div className="at-moldura-foto-field__preview">
          {previewAtivo ? (
            <img src={previewAtivo} alt="Pré-visualização da moldura" />
          ) : erroThumb ? (
            <ImageOff size={22} aria-hidden="true" />
          ) : (
            <Frame size={22} aria-hidden="true" />
          )}
        </div>
      )}

      <div className="at-moldura-foto-field__info">
        <div>
          <strong style={{ fontSize: 'var(--at-font-sm)' }}>Foto oficial da moldura</strong>
          <div className="at-muted at-meta-xs">
            {ehEdicao
              ? molduraEditando.possui_foto
                ? 'Foto oficial cadastrada — visível nos pedidos e no Modo TV.'
                : 'JPG, PNG ou WebP até 10 MB'
              : arquivoPendente
                ? `Selecionada: ${arquivoPendente.name}`
                : 'Opcional — JPG, PNG ou WebP até 10 MB'}
          </div>
        </div>

        {erro && (
          <Callout variant="danger" role="alert">
            {erro}
          </Callout>
        )}

        <div className="at-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={processando}
            disabled={disabled || processando}
            onClick={() => inputRef.current?.click()}
          >
            <UploadCloud size={14} aria-hidden="true" />
            <span>
              {ehEdicao
                ? molduraEditando.possui_foto
                  ? 'Trocar foto'
                  : 'Enviar foto oficial'
                : arquivoPendente
                  ? 'Trocar arquivo'
                  : 'Enviar foto oficial'}
            </span>
          </Button>

          {ehEdicao && molduraEditando.possui_foto && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || processando}
              onClick={() => setConfirmRemoverAberto(true)}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Remover foto</span>
            </Button>
          )}

          {!ehEdicao && arquivoPendente && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || processando}
              onClick={() => {
                setErro('');
                onArquivoPendenteChange?.(null);
              }}
            >
              Limpar
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmRemoverAberto}
        onClose={() => setConfirmRemoverAberto(false)}
        onConfirm={confirmarRemocaoFoto}
        title="Remover foto oficial?"
        confirmLabel="Remover foto"
        loading={processando}
      >
        <p>
          Deseja remover a foto oficial da moldura{' '}
          <strong className="at-mono">{molduraEditando?.codigo}</strong>? Ela deixará de aparecer no
          detalhe dos pedidos e no Modo TV.
        </p>
      </ConfirmDialog>

      <Dialog
        open={ampliarAberto && Boolean(urlFotoServidor)}
        onClose={() => setAmpliarAberto(false)}
        title={`Moldura ${molduraEditando?.codigo || ''}`}
        size="md"
      >
        <div className="at-anexo-lightbox__media">
          <img
            className="at-anexo-lightbox__img"
            src={urlFotoServidor}
            alt={`Foto oficial da moldura ${molduraEditando?.codigo || ''}`}
          />
        </div>
      </Dialog>
    </div>
  );
};

export default FotoMolduraField;
