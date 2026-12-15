import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos } from './helpers/auth';

test.describe('Atividros E2E — Estoque e Tabelas de Preço', () => {
  test('executa filtro crítico, busca e CRUD completo de suplemento e moldura no Estoque', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    const sufixo = Date.now();
    const codigoMoldura = `MLD-E2E-${sufixo}`;
    const nomeSuplemento = `Cola QA ${sufixo}`;

    await fazerLoginAdmin(page);
    await page.getByRole('navigation').getByRole('link', { name: /estoque/i }).click();
    await expect(page).toHaveURL(/\/estoque/);

    // Filtro Somente críticos na aba Molduras
    await page.getByRole('button', { name: /somente críticos/i }).click();
    await expect(page.getByRole('cell', { name: /MLD-CAIXA-5CM/i })).toBeVisible();
    await page.getByRole('button', { name: /somente críticos/i }).click();

    // Cria nova moldura e depois exclui
    await page.getByRole('button', { name: /novo item/i }).click();
    const dialogNovo = page.getByRole('dialog', { name: /novo item em molduras/i });
    await expect(dialogNovo).toBeVisible();

    await dialogNovo.locator('#est-cod').fill(codigoMoldura);
    await dialogNovo.locator('#est-cor').fill('Preto Teste');
    await dialogNovo.locator('#est-custo').fill('20');
    await dialogNovo.locator('#est-venda').fill('60');
    await dialogNovo.getByRole('button', { name: /salvar/i }).click();
    await expect(dialogNovo).toBeHidden();

    // Busca pela moldura criada
    await page.getByLabel(/buscar no estoque/i).fill(codigoMoldura);
    const linhaMoldura = page.getByRole('row', { name: new RegExp(codigoMoldura) });
    await expect(linhaMoldura).toBeVisible();

    // Exclui moldura de teste
    await linhaMoldura.getByRole('button', { name: /excluir item/i }).click();
    const confirmDel = page.getByRole('dialog');
    await confirmDel.getByRole('button', { name: /excluir/i }).click();
    await expect(page.getByRole('row', { name: new RegExp(codigoMoldura) })).toHaveCount(0);
    await page.getByLabel(/buscar no estoque/i).fill('');

    // Aba Vidros: abre modais + Chapas e Ajustar m² (sem alterar saldo permanente)
    await page.getByRole('tab', { name: /vidros/i }).click();
    const primeiraLinhaVidro = page.locator('tbody tr').first();
    await primeiraLinhaVidro.getByRole('button', { name: /\+ chapas/i }).click();
    await expect(page.getByRole('dialog', { name: /entrada por chapas/i })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: /cancelar/i }).click();

    await primeiraLinhaVidro.getByRole('button', { name: /ajustar m²/i }).click();
    await expect(page.getByRole('dialog', { name: /ajuste manual \(m²\)/i })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: /cancelar/i }).click();

    // Aba Suplementos: cria, edita e exclui
    await page.getByRole('tab', { name: /suplementos/i }).click();
    await page.getByRole('button', { name: /novo item/i }).click();
    const dialogSup = page.getByRole('dialog', { name: /novo item em suplementos/i });
    await dialogSup.getByLabel(/nome/i).fill(nomeSuplemento);
    await dialogSup.getByLabel(/quantidade/i).fill('12');
    await dialogSup.getByRole('button', { name: /salvar/i }).click();
    await expect(dialogSup).toBeHidden();

    const linhaSup = page.getByRole('row', { name: new RegExp(nomeSuplemento) });
    await expect(linhaSup).toBeVisible();
    await linhaSup.getByRole('button', { name: /excluir item/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /excluir/i }).click();
    await expect(page.getByRole('row', { name: new RegExp(nomeSuplemento) })).toHaveCount(0);

    monitor.assertSemErros();
  });

  test('cria, edita e exclui faixa de preço na aba Paspatour em Tabelas de Preço', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    const descPasp = `Paspatour QA ${Date.now()}`;

    await fazerLoginAdmin(page);
    await page.getByRole('navigation').getByRole('link', { name: /tabelas de preço/i }).click();
    await expect(page).toHaveURL(/\/precos/);

    await page.getByRole('tab', { name: /paspatour/i }).click();
    await page.getByRole('button', { name: /novo material/i }).click();

    const dialogNovo = page.getByRole('dialog', { name: /novo material/i });
    await expect(dialogNovo).toBeVisible();
    await dialogNovo.getByLabel(/descrição/i).fill(descPasp);
    await dialogNovo.getByLabel(/preço por m²/i).fill('135');
    await dialogNovo.getByRole('button', { name: /salvar/i }).click();
    await expect(dialogNovo).toBeHidden();

    const linha = page.getByRole('row', { name: new RegExp(descPasp) });
    await expect(linha).toBeVisible();

    await linha.getByRole('button', { name: /editar registro/i }).click();
    const dialogEdit = page.getByRole('dialog', { name: /editar material/i });
    await dialogEdit.getByLabel(/preço por m²/i).fill('145');
    await dialogEdit.getByRole('button', { name: /salvar/i }).click();
    await expect(dialogEdit).toBeHidden();
    await expect(linha).toContainText(/145,00/);

    await linha.getByRole('button', { name: /excluir registro/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /excluir/i }).click();
    await expect(page.getByRole('row', { name: new RegExp(descPasp) })).toHaveCount(0);

    monitor.assertSemErros();
  });
});
