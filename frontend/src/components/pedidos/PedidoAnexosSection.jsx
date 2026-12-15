import React, { useRef, useState } from 'react';
import { ImageOff, Paperclip, Play, Plus, Star, Trash2, UploadCloud } from 'lucide-react';
import api from '../../api/config';
import Button from '../ui/Button';
import Callout from '../ui/Callout';
import ConfirmDialog from '../ui/ConfirmDialog';
import ModalVisualizarAnexo from './ModalVisualizarAnexo';
import { formatarTamanhoArquivo, resolverUrlMidia } from '../../utils/formatadores';

export const LIMITE_ANEXOS_PEDIDO = 10;
export const LIMITE_IMAGEM_BYTES = 10 * 1024 * 1024;
export const LIMITE_VIDEO_BYTES = 30 * 1024 * 1024;

const STATUS_EDITAVEIS = new Set(['rascunho', 'confirmado']);
const EXTENSOES_IMAGEM = new Set(['jpg', 'jpeg', 'png', 'webp']);
const EXTENSOES_VIDEO = new Set(['mp4', 'mov', 'webm']);
const MIMES_IMAGEM = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIMES_VIDEO = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

/**
 * Classifica um arquivo selecionado no cliente em imagem ou vídeo antes do envio ao servidor.
 *
 * @param {File} arquivo Arquivo selecionado via input ou drag-and-drop.
 * @returns {'imagem' | 'video' | null} Categoria reconhecida ou null se não suportado.
 */
function classificarArquivoSelecionado(arquivo) {
  const mime = (arquivo?.type || '').toLowerCase();
  const extensao = (arquivo?.name || '').split('.').pop()?.toLowerCase() || '';

  if (MIMES_IMAGEM.has(mime) || EXTENSOES_IMAGEM.has(extensao)) return 'imagem';
  if (MIMES_VIDEO.has(mime) || EXTENSOES_VIDEO.has(extensao)) return 'video';
  return null;
}

/**
 * Extrai a extensão curta em caixa alta para exibir no selo de cards de vídeo.
 *
 * @param {object} anexo Metadados do anexo.
 * @returns {string} Extensão formatada (MP4, MOV ou WEBM).
 */
function extrairExtensaoVideo(anexo) {
  const extNome = (anexo?.nome_original || '').split('.').pop()?.trim().toUpperCase();
  if (extNome && ['MP4', 'MOV', 'WEBM'].includes(extNome)) return extNome;
  if (anexo?.mime_type === 'video/quicktime') return 'MOV';
  if (anexo?.mime_type === 'video/webm') return 'WEBM';
  return 'MP4';
}

/**
 * Seção de galeria, upload, definição de capa e exclusão de anexos (fotos e vídeos) do pedido.
 *
 * @param {{
 *   pedidoId: number,
 *   statusGeral: string,
 *   anexos?: Array<object>,
 *   onAnexosAtualizados: (anexos: Array<object>) => void,
 *   onNotificar?: (msg: string, tipo?: 'success' | 'danger' | 'warning' | 'info') => void
 * }} props Propriedades da seção de anexos.
 * @returns {JSX.Element} Card de fotos e vídeos do pedido.
 */
const PedidoAnexosSection = ({
  pedidoId,
  statusGeral,
  anexos = [],
  onAnexosAtualizados,
  onNotificar,
}) => {
  const inputArquivoRef = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [nomeEnvio, setNomeEnvio] = useState('');
  const [erro, setErro] = useState('');
  const [dragAtivo, setDragAtivo] = useState(false);
  const [definindoCapaId, setDefinindoCapaId] = useState(null);
  const [anexoParaExcluir, setAnexoParaExcluir] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const [anexoAtivoId, setAnexoAtivoId] = useState(null);
  const [thumbsComErro, setThumbsComErro] = useState({});

  const podeEditar = STATUS_EDITAVEIS.has(statusGeral);
  const atingiuLimite = anexos.length >= LIMITE_ANEXOS_PEDIDO;
  const anexoAtivo = anexos.find((item) => item.id === anexoAtivoId) || null;

  const processarArquivos = async (listaArquivos) => {
    if (!podeEditar || enviando) return;
    const arquivos = Array.from(listaArquivos || []);
    if (arquivos.length === 0) return;

    if (anexos.length + arquivos.length > LIMITE_ANEXOS_PEDIDO) {
      setErro(`Este pedido já atingiu o limite máximo de ${LIMITE_ANEXOS_PEDIDO} anexos.`);
      return;
    }

    for (const arquivo of arquivos) {
      const tipo = classificarArquivoSelecionado(arquivo);
      if (!tipo) {
        setErro('Formato não suportado. Use JPG, PNG, WebP (imagens) ou MP4, MOV, WebM (vídeos).');
        return;
      }
      if (tipo === 'imagem' && arquivo.size > LIMITE_IMAGEM_BYTES) {
        setErro('A imagem excede o limite de 10 MB.');
        return;
      }
      if (tipo === 'video' && arquivo.size > LIMITE_VIDEO_BYTES) {
        setErro('O vídeo excede o limite de 30 MB.');
        return;
      }
    }

    setErro('');
    setEnviando(true);
    let listaAtual = [...anexos];

    try {
      for (const arquivo of arquivos) {
        setNomeEnvio(arquivo.name);
        setProgresso(0);

        const formData = new FormData();
        formData.append('arquivo', arquivo);

        const resp = await api.post(`/pedidos/${pedidoId}/anexos`, formData, {
          headers: { 'Content-Type': undefined },
          onUploadProgress: (evento) => {
            if (evento.total && evento.total > 0) {
              const pct = Math.min(100, Math.round((evento.loaded * 100) / evento.total));
              setProgresso(pct);
            }
          },
        });

        listaAtual = [...listaAtual, resp.data];
        onAnexosAtualizados(listaAtual);
      }
      onNotificar?.(
        arquivos.length === 1
          ? 'Anexo enviado com sucesso.'
          : `${arquivos.length} anexos enviados com sucesso.`,
      );
    } catch (err) {
      const mensagem =
        err.response?.data?.detail ||
        'Não foi possível enviar o arquivo. Verifique o formato e o tamanho.';
      setErro(mensagem);
    } finally {
      setEnviando(false);
      setProgresso(0);
      setNomeEnvio('');
    }
  };

  const aoSelecionarArquivo = async (evento) => {
    const arquivos = evento.target.files;
    await processarArquivos(arquivos);
    evento.target.value = '';
  };

  const aoSoltarArquivo = async (evento) => {
    evento.preventDefault();
    setDragAtivo(false);
    if (!podeEditar || atingiuLimite || enviando) return;
    await processarArquivos(evento.dataTransfer?.files);
  };

  const aoDefinirCapa = async (anexo) => {
    if (!podeEditar || definindoCapaId !== null) return;
    setErro('');
    setDefinindoCapaId(anexo.id);
    try {
      const resp = await api.patch(`/pedidos/${pedidoId}/anexos/${anexo.id}/capa`);
      const atualizado = resp.data;
      const novaLista = anexos.map((item) => ({
        ...item,
        eh_capa: item.id === atualizado.id,
      }));
      onAnexosAtualizados(novaLista);
      onNotificar?.('Imagem definida como capa do pedido.');
    } catch (err) {
      setErro(err.response?.data?.detail || 'Não foi possível definir a imagem de capa.');
    } finally {
      setDefinindoCapaId(null);
    }
  };

  const confirmarExclusao = async () => {
    if (!anexoParaExcluir || excluindo) return;
    setErro('');
    setExcluindo(true);
    try {
      await api.delete(`/pedidos/${pedidoId}/anexos/${anexoParaExcluir.id}`);
      const respLista = await api.get(`/pedidos/${pedidoId}/anexos`);
      onAnexosAtualizados(Array.isArray(respLista.data) ? respLista.data : []);
      if (anexoAtivoId === anexoParaExcluir.id) {
        setAnexoAtivoId(null);
      }
      setAnexoParaExcluir(null);
      onNotificar?.('Anexo excluído com sucesso.');
    } catch (err) {
      setErro(err.response?.data?.detail || 'Não foi possível excluir o anexo.');
      setAnexoParaExcluir(null);
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <section className="at-card at-anexos-section" aria-label="Fotos e Vídeos do pedido">
      <div className="at-anexos-header">
        <div className="at-anexos-header__titulo">
          <Paperclip size={18} aria-hidden="true" />
          <h3>Fotos e Vídeos</h3>
          <span className="at-badge at-num">
            {anexos.length}/{LIMITE_ANEXOS_PEDIDO}
          </span>
        </div>

        {podeEditar ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={atingiuLimite || enviando}
            onClick={() => inputArquivoRef.current?.click()}
          >
            <Plus size={14} aria-hidden="true" /> Adicionar foto ou vídeo
          </Button>
        ) : (
          <span className="at-muted at-meta-xs">
            Anexos em modo somente leitura para este status.
          </span>
        )}
      </div>

      {podeEditar && (
        <>
          <input
            ref={inputArquivoRef}
            type="file"
            accept="image/*,video/*"
            multiple
            className="at-sr-only"
            aria-label="Selecionar foto ou vídeo"
            onChange={aoSelecionarArquivo}
          />

          <div
            className={`at-anexos-dropzone ${dragAtivo ? 'at-anexos-dropzone--ativo' : ''}`.trim()}
            onDragOver={(evento) => {
              evento.preventDefault();
              if (!atingiuLimite && !enviando) setDragAtivo(true);
            }}
            onDragLeave={() => setDragAtivo(false)}
            onDrop={aoSoltarArquivo}
          >
            <div className="at-anexos-dropzone__texto">
              <UploadCloud size={18} aria-hidden="true" />
              <span className="at-anexos-dropzone__hint at-muted at-meta-xs">
                {atingiuLimite
                  ? 'Limite de 10 anexos atingido. Exclua um item para enviar outro.'
                  : 'Arraste imagens/vídeos aqui ou clique em Adicionar — JPG, PNG ou WebP até 10 MB · MP4, MOV ou WebM até 30 MB · Máx. 10 anexos'}
              </span>
            </div>
          </div>
        </>
      )}

      {erro && (
        <div style={{ marginBottom: 'var(--at-space-3)' }}>
          <Callout variant="danger" role="alert">
            {erro}
          </Callout>
        </div>
      )}

      {enviando && (
        <div className="at-anexos-progresso">
          <div className="at-pedido-card__top">
            <span className="at-meta-xs">
              {progresso >= 100
                ? 'Processando miniatura...'
                : `Enviando ${nomeEnvio}... ${progresso}%`}
            </span>
          </div>
          <div
            className="at-anexos-progresso__trilha"
            role="progressbar"
            aria-valuenow={progresso}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso do envio de anexo"
          >
            <div className="at-anexos-progresso__barra" style={{ width: `${progresso}%` }} />
          </div>
        </div>
      )}

      {anexos.length === 0 ? (
        <p className="at-muted at-meta-xs">Nenhuma foto ou vídeo anexado a este pedido.</p>
      ) : (
        <div className="at-anexos-grid">
          {anexos.map((anexo) => {
            const urlMiniatura = resolverUrlMidia(anexo.url_miniatura);
            const falhouThumb = Boolean(thumbsComErro[anexo.id]);

            return (
              <article
                key={anexo.id}
                className={`at-anexo-card ${anexo.eh_capa ? 'at-anexo-card--capa' : ''}`.trim()}
              >
                <button
                  type="button"
                  className="at-anexo-card__preview"
                  onClick={() => setAnexoAtivoId(anexo.id)}
                  aria-label={`Visualizar anexo ${anexo.nome_original}`}
                >
                  {anexo.tipo === 'imagem' ? (
                    falhouThumb || !urlMiniatura ? (
                      <div className="at-anexo-card__video-thumb">
                        <ImageOff size={24} aria-hidden="true" />
                        <span className="at-meta-xs">Prévia indisponível</span>
                      </div>
                    ) : (
                      <img
                        src={urlMiniatura}
                        alt={anexo.nome_original}
                        loading="lazy"
                        onError={() =>
                          setThumbsComErro((atual) => ({ ...atual, [anexo.id]: true }))
                        }
                      />
                    )
                  ) : (
                    <div className="at-anexo-card__video-thumb">
                      <span className="at-anexo-card__play-circle" aria-hidden="true">
                        <Play size={20} fill="currentColor" />
                      </span>
                      <span className="at-anexo-card__video-pill">
                        Vídeo · {extrairExtensaoVideo(anexo)}
                      </span>
                    </div>
                  )}

                  {anexo.eh_capa && (
                    <span className="at-anexo-card__capa-badge">
                      <Star size={12} fill="currentColor" aria-hidden="true" /> Capa
                    </span>
                  )}
                </button>

                <div className="at-anexo-card__body">
                  <div className="at-anexo-card__meta">
                    <span className="at-anexo-card__nome" title={anexo.nome_original}>
                      {anexo.nome_original}
                    </span>
                    <span className="at-muted at-num at-meta-xs">
                      {formatarTamanhoArquivo(anexo.tamanho_bytes)}
                    </span>
                  </div>

                  {podeEditar && (
                    <div className="at-anexo-card__acoes">
                      {anexo.tipo === 'imagem' && !anexo.eh_capa ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={definindoCapaId === anexo.id}
                          disabled={definindoCapaId !== null}
                          onClick={() => aoDefinirCapa(anexo)}
                        >
                          Definir como capa
                        </Button>
                      ) : (
                        <span />
                      )}

                      <Button
                        type="button"
                        variant="icon"
                        size="sm"
                        aria-label={`Excluir anexo ${anexo.nome_original}`}
                        disabled={excluindo}
                        onClick={() => setAnexoParaExcluir(anexo)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ModalVisualizarAnexo
        open={Boolean(anexoAtivo)}
        anexoAtivo={anexoAtivo}
        anexos={anexos}
        podeEditar={podeEditar}
        definindoCapaId={definindoCapaId}
        onClose={() => setAnexoAtivoId(null)}
        onSelecionarAnexo={setAnexoAtivoId}
        onDefinirCapa={aoDefinirCapa}
      />

      <ConfirmDialog
        open={Boolean(anexoParaExcluir)}
        onClose={() => setAnexoParaExcluir(null)}
        onConfirm={confirmarExclusao}
        title="Excluir anexo?"
        confirmLabel="Excluir anexo"
        loading={excluindo}
      >
        <p>
          Tem certeza que deseja excluir <strong>{anexoParaExcluir?.nome_original}</strong>? Esta
          ação remove o arquivo permanentemente do pedido.
        </p>
        {anexoParaExcluir?.eh_capa && (
          <p style={{ marginTop: 'var(--at-space-2)' }} className="at-muted at-meta-xs">
            Esta imagem é a capa atual do pedido. Se houver outra foto, ela passará a ser a capa
            automaticamente.
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
};

export default PedidoAnexosSection;
