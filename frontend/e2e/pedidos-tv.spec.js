import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos } from './helpers/auth';

test.describe('Atividros E2E — Modo TV em Tela Cheia (/pedidos/tv | #39)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('botão Modo TV abre nova guia /pedidos/tv sem sidebar, sem R$, sem botões nos cards e sem overflow em 1920x1080', async ({ page, context }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos$/);

    const linkModoTv = page.getByRole('link', { name: /modo tv/i });
    await expect(linkModoTv).toBeVisible();
    await expect(linkModoTv).toHaveAttribute('href', '/pedidos/tv');
    await expect(linkModoTv).toHaveAttribute('target', '_blank');
    await expect(linkModoTv).toHaveAttribute('rel', 'noopener noreferrer');

    const [paginaTv] = await Promise.all([
      context.waitForEvent('page'),
      linkModoTv.click(),
    ]);
    const monitorTv = monitorarErrosCriticos(paginaTv);

    await paginaTv.waitForLoadState('domcontentloaded');
    await expect(paginaTv).toHaveURL(/\/pedidos\/tv/);
    await expect(paginaTv.getByRole('heading', { name: /produção em andamento/i })).toBeVisible();

    // Rota fora do <Layout>: sem sidebar
    await expect(paginaTv.locator('#at-sidebar-nav')).toHaveCount(0);

    // 3 raias financeiras e cabeçalho das 6 colunas sincronizado
    await expect(paginaTv.getByRole('region', { name: /Raia Sem Pagamento/i })).toBeVisible();
    await expect(paginaTv.getByRole('region', { name: /Raia Pgto\. Parcial/i })).toBeVisible();
    await expect(paginaTv.getByRole('region', { name: /Raia Pago Total/i })).toBeVisible();
    await expect(paginaTv.locator('.at-tv-board__header-row')).toBeVisible();

    // Alinhamento horizontal entre cabeçalho e células da primeira raia com pedidos
    const headBox = await paginaTv.locator('.at-tv-col-head').first().boundingBox();
    const cellBox = await paginaTv.locator('.at-tv-lane__grid .at-tv-cell').first().boundingBox();
    expect(headBox).not.toBeNull();
    expect(cellBox).not.toBeNull();
    expect(Math.abs(headBox.x - cellBox.x)).toBeLessThanOrEqual(2);

    // Sem scroll horizontal em 1920x1080
    const semScrollHorizontal = await paginaTv.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(semScrollHorizontal).toBe(true);

    // Privacidade e read-only: zero "R$" na página e zero botões/links dentro dos cards
    const textoPagina = await paginaTv.locator('.at-tv-page').innerText();
    expect(textoPagina).not.toMatch(/R\$/);
    await expect(paginaTv.locator('.at-tv-card button, .at-tv-card a')).toHaveCount(0);

    // Botão Tela Cheia e Voltar presentes no header compacto
    await expect(paginaTv.getByRole('button', { name: /tela cheia/i })).toBeVisible();
    await expect(paginaTv.getByRole('link', { name: /voltar/i })).toBeVisible();

    await paginaTv.close();
    monitorTv.assertSemErros();
    monitor.assertSemErros();
  });

  test('polling a cada 30s preserva o quadro em falha de rede e exibe aviso de reconexão', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page, {
      ignorarStatus500Urls: [/\/api\/pedidos\/paginado/],
    });
    await fazerLoginAdmin(page);

    await page.clock.install();
    await page.goto('/pedidos/tv');

    await expect(page.getByRole('heading', { name: /produção em andamento/i })).toBeVisible();
    await expect(page.getByText(/atualizado às/i)).toBeVisible();
    const qtdCardsInicial = await page.locator('.at-tv-card').count();
    expect(qtdCardsInicial).toBeGreaterThan(0);

    // Simula falha transitória na próxima chamada de polling (30s)
    const rotaFalha = async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Erro simulado de rede' }),
      });
    };
    await page.route('**/api/pedidos/paginado*', rotaFalha);

    await page.clock.runFor(30000);
    await expect(page.getByText(/reconectando · último sync às/i)).toBeVisible();
    await expect(page.locator('.at-tv-card')).toHaveCount(qtdCardsInicial);

    // Restaura rede e confirma recuperação automática no ciclo seguinte (30s)
    await page.unroute('**/api/pedidos/paginado*', rotaFalha);
    await page.clock.runFor(30000);
    await expect(page.getByText(/atualizado às/i)).toBeVisible();

    monitor.assertSemErros();
  });

  test('redireciona visitante sem sessão de /pedidos/tv para /login?redirect=... e retorna após login', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await page.goto('/pedidos/tv');

    await expect(page).toHaveURL(/\/login\?redirect=%2Fpedidos%2Ftv/);
    await page.getByLabel(/usuário/i).fill(process.env.E2E_USER || 'admin');
    await page.getByLabel(/senha/i).fill(process.env.E2E_PASS || 'admin123');
    await page.getByRole('button', { name: /entrar/i }).click();

    await expect(page).toHaveURL(/\/pedidos\/tv/);
    await expect(page.getByRole('heading', { name: /produção em andamento/i })).toBeVisible();

    monitor.assertSemErros();
  });
});
