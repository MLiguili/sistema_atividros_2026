import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import PedidoAnexosSection, {
  LIMITE_IMAGEM_BYTES,
  LIMITE_VIDEO_BYTES,
} from '../components/pedidos/PedidoAnexosSection';
import { ProvedorAutenticacao, useAutenticacao } from '../context/ContextoAutenticacao';

vi.mock('../api/config', () => ({
  default: {
    defaults: { baseURL: '/api' },
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('PedidoAnexosSection e logout de mídia (#41)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('valida limites de tamanho, quantidade e formato exibindo Callout com role=alert', async () => {
    const onAnexosAtualizados = vi.fn();
    render(
      <PedidoAnexosSection
        pedidoId={10}
        statusGeral="rascunho"
        anexos={[]}
        onAnexosAtualizados={onAnexosAtualizados}
      />,
    );

    const input = screen.getByLabelText('Selecionar foto ou vídeo');

    const imgGrande = new File(['x'], 'enorme.jpg', { type: 'image/jpeg' });
    Object.defineProperty(imgGrande, 'size', { value: LIMITE_IMAGEM_BYTES + 1 });
    fireEvent.change(input, { target: { files: [imgGrande] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('A imagem excede o limite de 10 MB.');

    const videoGrande = new File(['x'], 'pesado.mp4', { type: 'video/mp4' });
    Object.defineProperty(videoGrande, 'size', { value: LIMITE_VIDEO_BYTES + 1 });
    fireEvent.change(input, { target: { files: [videoGrande] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('O vídeo excede o limite de 30 MB.');

    const tipoInvalido = new File(['abc'], 'documento.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [tipoInvalido] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Formato não suportado/i);
    expect(api.post).not.toHaveBeenCalled();

    const dezAnexos = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      pedido_id: 10,
      tipo: 'imagem',
      nome_original: `foto_${idx + 1}.jpg`,
      mime_type: 'image/jpeg',
      tamanho_bytes: 1024,
      eh_capa: idx === 0,
      url_arquivo: `/pedidos/10/anexos/${idx + 1}/arquivo`,
      url_miniatura: `/pedidos/10/anexos/${idx + 1}/miniatura`,
      criado_em: '2026-12-15T10:00:00Z',
    }));

    const { rerender } = render(
      <PedidoAnexosSection
        pedidoId={10}
        statusGeral="rascunho"
        anexos={dezAnexos}
        onAnexosAtualizados={onAnexosAtualizados}
      />,
    );

    expect(screen.getByText('10/10')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Adicionar foto ou vídeo/i })[1]).toBeDisabled();
    rerender(
      <PedidoAnexosSection
        pedidoId={10}
        statusGeral="rascunho"
        anexos={dezAnexos}
        onAnexosAtualizados={onAnexosAtualizados}
      />,
    );
  });

  it('oculta controles de mutação em pedido entregue e mantém abertura do player de vídeo', async () => {
    const user = userEvent.setup();
    const anexos = [
      {
        id: 1,
        pedido_id: 22,
        tipo: 'imagem',
        nome_original: 'obra_capa.jpg',
        mime_type: 'image/jpeg',
        tamanho_bytes: 204800,
        largura: 1200,
        altura: 800,
        eh_capa: true,
        url_arquivo: '/pedidos/22/anexos/1/arquivo',
        url_miniatura: '/pedidos/22/anexos/1/miniatura',
        criado_em: '2026-12-15T10:00:00Z',
      },
      {
        id: 2,
        pedido_id: 22,
        tipo: 'video',
        nome_original: 'acabamento.mp4',
        mime_type: 'video/mp4',
        tamanho_bytes: 2048000,
        eh_capa: false,
        url_arquivo: '/pedidos/22/anexos/2/arquivo',
        url_miniatura: null,
        criado_em: '2026-12-15T10:01:00Z',
      },
    ];

    render(
      <PedidoAnexosSection
        pedidoId={22}
        statusGeral="entregue"
        anexos={anexos}
        onAnexosAtualizados={vi.fn()}
      />,
    );

    expect(screen.getByText(/Anexos em modo somente leitura para este status/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Adicionar foto ou vídeo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Definir como capa/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Excluir anexo/i })).not.toBeInTheDocument();
    expect(screen.getByText('Capa')).toBeInTheDocument();
    expect(screen.getByText('Vídeo · MP4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Visualizar anexo acabamento.mp4' }));
    const dialog = await screen.findByRole('dialog');
    const videoEl = dialog.querySelector('video');
    expect(videoEl).not.toBeNull();
    expect(videoEl.getAttribute('src')).toBe('/api/pedidos/22/anexos/2/arquivo');
  });

  it('mantém foco inicial no botão Cancelar no ConfirmDialog e exclui anexo após confirmação', async () => {
    const user = userEvent.setup();
    const anexos = [
      {
        id: 5,
        pedido_id: 30,
        tipo: 'imagem',
        nome_original: 'capa_atual.png',
        mime_type: 'image/png',
        tamanho_bytes: 512000,
        eh_capa: true,
        url_arquivo: '/pedidos/30/anexos/5/arquivo',
        url_miniatura: '/pedidos/30/anexos/5/miniatura',
        criado_em: '2026-12-15T10:00:00Z',
      },
    ];
    api.delete.mockResolvedValueOnce({ status: 204 });
    api.get.mockResolvedValueOnce({ data: [] });
    const onAnexosAtualizados = vi.fn();

    render(
      <PedidoAnexosSection
        pedidoId={30}
        statusGeral="confirmado"
        anexos={anexos}
        onAnexosAtualizados={onAnexosAtualizados}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Excluir anexo capa_atual.png' }));
    const confirmDialog = await screen.findByRole('dialog');
    expect(within(confirmDialog).getByText(/Esta imagem é a capa atual do pedido/i)).toBeInTheDocument();

    const btnCancelar = within(confirmDialog).getByRole('button', { name: 'Cancelar' });
    expect(document.activeElement).toBe(btnCancelar);

    await user.click(within(confirmDialog).getByRole('button', { name: 'Excluir anexo' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/pedidos/30/anexos/5'));
    expect(onAnexosAtualizados).toHaveBeenCalledWith([]);
  });

  it('logout dispara POST /autenticacao/sair para limpar cookie de mídia', async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValueOnce({ status: 204 });

    const BotaoLogout = () => {
      const { logout } = useAutenticacao();
      return (
        <button type="button" onClick={logout}>
          Encerrar
        </button>
      );
    };

    render(
      <ProvedorAutenticacao>
        <BotaoLogout />
      </ProvedorAutenticacao>,
    );

    await user.click(await screen.findByRole('button', { name: 'Encerrar' }));
    expect(api.post).toHaveBeenCalledWith('/autenticacao/sair');
  });
});
