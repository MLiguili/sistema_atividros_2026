import { expect } from '@playwright/test';

/**
 * Realiza login completo no sistema pela interface semântica de /login usando credenciais admin.
 *
 * @param {import('@playwright/test').Page} page Página ativa do Playwright.
 * @param {{ usuario?: string, senha?: string }} [credenciais] Credenciais opcionais.
 * @returns {Promise<void>}
 */
export async function fazerLoginAdmin(page, credenciais = {}) {
  const usuario = credenciais.usuario || process.env.E2E_USER || 'admin';
  const senha = credenciais.senha || process.env.E2E_PASS || 'admin123';

  await page.goto('/login');
  await page.getByLabel(/usuário/i).fill(usuario);
  await page.getByLabel(/senha/i).fill(senha);
  await expect(page.getByRole('button', { name: /entrar/i })).toBeVisible();
  await page.getByRole('button', { name: /entrar/i }).click();

  const isMobile = (page.viewportSize()?.width ?? 1280) <= 767;
  if (isMobile) {
    await expect(page).toHaveURL(/\/calculadora/);
    await expect(page.getByRole('heading', { name: /calculadora unificada/i })).toBeVisible();
  } else {
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /painel geral|dashboard|visão geral/i })).toBeVisible();
  }
}

/**
 * Obtém um token Bearer de autenticação diretamente via API para setup e limpeza em testes E2E.
 *
 * @param {import('@playwright/test').APIRequestContext} request Contexto de requisição do Playwright.
 * @param {{ usuario?: string, senha?: string }} [credenciais] Credenciais opcionais.
 * @returns {Promise<string>} Token JWT de acesso.
 */
export async function obterTokenAdminAPI(request, credenciais = {}) {
  const usuario = credenciais.usuario || process.env.E2E_USER || 'admin';
  const senha = credenciais.senha || process.env.E2E_PASS || 'admin123';

  const resp = await request.post('/api/autenticacao/entrar', {
    form: {
      username: usuario,
      password: senha,
    },
  });
  expect(resp.ok()).toBeTruthy();
  const data = await resp.json();
  return data.token_acesso;
}

/**
 * Navega para uma rota usando o menu lateral (abrindo o drawer caso esteja em viewport mobile).
 *
 * @param {import('@playwright/test').Page} page Página ativa do Playwright.
 * @param {RegExp | string} nomeLink Nome acessível do link de navegação.
 * @returns {Promise<void>}
 */
export async function navegarPeloMenu(page, nomeLink) {
  const btnMenu = page.getByRole('button', { name: /abrir menu/i });
  if (await btnMenu.isVisible()) {
    await btnMenu.click();
  }
  await page.getByRole('navigation', { name: /menu principal/i }).getByRole('link', { name: nomeLink }).click();
}

/**
 * Registra listeners de erros não tratados de runtime e respostas HTTP >= 500 durante o teste E2E.
 *
 * @param {import('@playwright/test').Page} page Página ativa do Playwright.
 * @param {{ ignorarStatus500Urls?: RegExp[] }} [opcoes] URLs com erro 500 esperado/simulado pelo teste.
 * @returns {{ assertSemErros: () => void }} Verificador para chamar ao final do cenário.
 */
export function monitorarErrosCriticos(page, opcoes = {}) {
  const { ignorarStatus500Urls = [] } = opcoes;
  const falhas = [];
  page.on('pageerror', (err) => falhas.push(`pageerror: ${err.message}`));
  page.on('response', (resp) => {
    if (resp.status() >= 500) {
      const ignorada = ignorarStatus500Urls.some((re) => re.test(resp.url()));
      if (!ignorada) {
        falhas.push(`HTTP ${resp.status()} em ${resp.url()}`);
      }
    }
  });

  return {
    assertSemErros: () => {
      expect(falhas, `Erros detectados durante navegação E2E:\n${falhas.join('\n')}`).toEqual([]);
    },
  };
}
