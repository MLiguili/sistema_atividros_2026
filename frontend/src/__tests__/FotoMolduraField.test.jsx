import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import FotoMolduraField, { LIMITE_FOTO_MOLDURA_BYTES } from '../components/estoque/FotoMolduraField';
import { ProvedorToast } from '../context/ContextoToast';
import ToastRegion from '../components/ui/ToastRegion';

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

describe('FotoMolduraField — Foto Oficial da Moldura (#45)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:moldura-preview');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:moldura-preview');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('valida tipo e tamanho > 10 MB exibindo Callout com role=alert e gerencia arquivo pendente na criação', async () => {
    const user = userEvent.setup();
    const onArquivoPendenteChange = vi.fn();

    const { rerender } = render(
      <ProvedorToast>
        <FotoMolduraField
          molduraEditando={null}
          arquivoPendente={null}
          onArquivoPendenteChange={onArquivoPendenteChange}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    const input = screen.getByLabelText('Selecionar foto oficial da moldura');

    const arquivoVideo = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.change(input, { target: { files: [arquivoVideo] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Formato de imagem não suportado/i);

    const imgGrande = new File(['x'], 'enorme.png', { type: 'image/png' });
    Object.defineProperty(imgGrande, 'size', { value: LIMITE_FOTO_MOLDURA_BYTES + 1 });
    fireEvent.change(input, { target: { files: [imgGrande] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/excede o limite máximo de 10 MB/i);

    const imgValida = new File(['png'], 'dourada.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [imgValida] } });
    expect(onArquivoPendenteChange).toHaveBeenCalledWith(imgValida);

    rerender(
      <ProvedorToast>
        <FotoMolduraField
          molduraEditando={null}
          arquivoPendente={imgValida}
          onArquivoPendenteChange={onArquivoPendenteChange}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(screen.getByText('Selecionada: dourada.png')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(onArquivoPendenteChange).toHaveBeenCalledWith(null);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('faz upload imediato e remove foto em edição protegida por ConfirmDialog com foco em Cancelar', async () => {
    const user = userEvent.setup();
    const molduraComFoto = {
      id: 7,
      codigo: 'MLD-07',
      possui_foto: true,
      url_foto: '/estoque/molduras/7/foto',
      url_miniatura: '/estoque/molduras/7/miniatura',
    };
    const molduraSemFoto = {
      id: 7,
      codigo: 'MLD-07',
      possui_foto: false,
      url_foto: null,
      url_miniatura: null,
    };

    api.post.mockResolvedValueOnce({ data: molduraComFoto });
    api.delete.mockResolvedValueOnce({ data: molduraSemFoto });
    const onMolduraAtualizada = vi.fn();

    const { rerender } = render(
      <ProvedorToast>
        <FotoMolduraField
          molduraEditando={molduraSemFoto}
          arquivoPendente={null}
          onArquivoPendenteChange={vi.fn()}
          onMolduraAtualizada={onMolduraAtualizada}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    const input = screen.getByLabelText('Selecionar foto oficial da moldura');
    const arquivo = new File(['img'], 'perfil.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [arquivo] } });

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/estoque/molduras/7/foto',
        expect.any(FormData),
        { headers: { 'Content-Type': undefined } },
      ),
    );
    expect(onMolduraAtualizada).toHaveBeenCalledWith(molduraComFoto);

    rerender(
      <ProvedorToast>
        <FotoMolduraField
          molduraEditando={molduraComFoto}
          arquivoPendente={null}
          onArquivoPendenteChange={vi.fn()}
          onMolduraAtualizada={onMolduraAtualizada}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    await user.click(screen.getByRole('button', { name: 'Remover foto' }));
    const confirmDialog = await screen.findByRole('dialog');
    const btnCancelar = within(confirmDialog).getByRole('button', { name: 'Cancelar' });
    expect(document.activeElement).toBe(btnCancelar);

    await user.click(within(confirmDialog).getByRole('button', { name: 'Remover foto' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/estoque/molduras/7/foto'));
    expect(onMolduraAtualizada).toHaveBeenCalledWith(molduraSemFoto);
  });
});
