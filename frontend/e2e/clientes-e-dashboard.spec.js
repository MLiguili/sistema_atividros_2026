import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos } from './helpers/auth';

test.describe('Atividros E2E — Dashboard e Gestão de Clientes', () => {
  test('exibe KPIs financeiros e navega pelos atalhos do Painel Geral', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await expect(page.getByText(/receita confirmada/i)).toBeVisible();
    await expect(page.getByText(/saldo a receber/i)).toBeVisible();
    await expect(page.getByText(/pedidos ativos/i)).toBeVisible();
    await expect(page.getByText(/orçamentos abertos/i)).toBeVisible();
    await expect(page.getByText(/prazos vencidos/i)).toBeVisible();
    await expect(page.getByText(/estoque crítico e rupturas/i)).toBeVisible();

    await page.getByRole('link', { name: /abrir calculadora/i }).click();
    await expect(page).toHaveURL(/\/calculadora/);

    await page.getByRole('navigation').getByRole('link', { name: /painel geral/i }).click();
    await page.getByRole('link', { name: /gerenciar pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos/);

    monitor.assertSemErros();
  });

  test('executa CRUD completo de Cliente com busca no servidor e limpeza', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    const sufixo = Date.now();
    const nome = `ClienteE2E${sufixo}`;

    await fazerLoginAdmin(page);
    await page.getByRole('navigation').getByRole('link', { name: /clientes/i }).click();
    await expect(page).toHaveURL(/\/clientes/);

    // Cria cliente
    await page.getByRole('button', { name: /adicionar cliente/i }).click();
    const dialogNovo = page.getByRole('dialog', { name: /novo cliente/i });
    await expect(dialogNovo).toBeVisible();
    await dialogNovo.getByLabel(/^nome/i).fill(nome);
    await dialogNovo.getByLabel(/sobrenome/i).fill('SilvaQA');
    await dialogNovo.getByLabel(/telefone/i).fill('(11) 98888-7777');
    await dialogNovo.getByLabel(/e-mail/i).fill(`qa.${sufixo}@exemplo.com`);
    await dialogNovo.getByRole('button', { name: /salvar cliente/i }).click();
    await expect(dialogNovo).toBeHidden();

    // Busca pelo cliente recém-criado
    await page.getByLabel(/buscar cliente/i).fill(nome);
    await expect(page.getByRole('heading', { name: new RegExp(`${nome} SilvaQA`) })).toBeVisible();

    // Edita telefone
    await page.getByRole('button', { name: new RegExp(`Editar ${nome}`, 'i') }).click();
    const dialogEdit = page.getByRole('dialog', { name: /editar cliente/i });
    await dialogEdit.getByLabel(/telefone/i).fill('(11) 97777-6666');
    await dialogEdit.getByRole('button', { name: /salvar cliente/i }).click();
    await expect(dialogEdit).toBeHidden();
    await expect(page.getByText(/97777-6666/)).toBeVisible();

    // Exclui cliente de teste (sem pedidos)
    await page.getByRole('button', { name: new RegExp(`Excluir ${nome}`, 'i') }).click();
    const confirmDel = page.getByRole('dialog', { name: /confirmar exclusão de cliente/i });
    await expect(confirmDel).toBeVisible();
    await confirmDel.getByRole('button', { name: /excluir cliente/i }).click();
    await expect(page.getByRole('heading', { name: new RegExp(`${nome} SilvaQA`) })).toHaveCount(0);

    monitor.assertSemErros();
  });
});
