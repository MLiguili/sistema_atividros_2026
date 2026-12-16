import { describe, expect, it } from 'vitest';
import {
  VALIDADE_PADRAO_DIAS_UTEIS,
  adicionarDiasUteis,
  formatarDataIsoLocal,
  obterDataHojeIsoLocal,
  subtrairDiasUteis,
} from '../datas';

describe('Utilitários de datas em dias úteis (#26)', () => {
  it('soma dias úteis pulando sábados e domingos', () => {
    expect(VALIDADE_PADRAO_DIAS_UTEIS).toBe(5);
    expect(adicionarDiasUteis('2026-12-11', 0)).toBe('2026-12-11');
    expect(adicionarDiasUteis('2026-12-11', 1)).toBe('2026-12-14');
    expect(adicionarDiasUteis('2026-12-11', 5)).toBe('2026-12-18');
    expect(adicionarDiasUteis('2026-12-12', 1)).toBe('2026-12-14');
  });

  it('retorna string vazia para entradas inválidas', () => {
    expect(adicionarDiasUteis('', 5)).toBe('');
    expect(adicionarDiasUteis('2026-02-31', 2)).toBe('');
    expect(adicionarDiasUteis('2026-12-15', -1)).toBe('');
    expect(adicionarDiasUteis('2026-12-15', '2.5')).toBe('');
  });

  it('formata datas locais sem deslocamento UTC', () => {
    const dataLocal = new Date(2026, 0, 5);
    expect(formatarDataIsoLocal(dataLocal)).toBe('2026-01-05');
    expect(obterDataHojeIsoLocal(dataLocal)).toBe('2026-01-05');
  });

  it('subtrai dias úteis (seg–sex) espelhando o cálculo do backend (#46)', () => {
    expect(subtrairDiasUteis('2026-12-21', 3)).toBe('2026-12-16');
    expect(subtrairDiasUteis('2026-12-21', 1)).toBe('2026-12-18');
    expect(subtrairDiasUteis('2026-12-20', 1)).toBe('2026-12-18');
    expect(subtrairDiasUteis('2026-12-21', 0)).toBe('2026-12-21');
    expect(subtrairDiasUteis('', 3)).toBe('');
    expect(subtrairDiasUteis('2026-12-21', -1)).toBe('');
  });
});
