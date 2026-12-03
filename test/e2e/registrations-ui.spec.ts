import { test, expect } from '@playwright/test';
import { serveShellForSimulatedSession } from './support/simulated-session';

test('participante consulta sua posição e pode sair da fila pelo teclado', async ({ page }) => {
  const student = { id: 'aluno-1', email: 'aluno@example.test', role: 'ALUNO' };
  await page.addInitScript(user => localStorage.setItem('sige_user', JSON.stringify(user)), student);
  await page.route('**/auth/me', route => route.fulfill({ json: student }));
  await page.route('**/registrations/me?*', route => route.fulfill({ json: { data: [], events: [] } }));
  let status = 'WAITING';
  await page.route('**/registrations/waitlist/me?*', route => route.fulfill({ json: {
    data: [{ id: 'fila-1', actionId: 'acao-1', status, position: 2, action: { title: 'Oficina', event: { title: 'Semana IFCE' } } }],
    page: 1, pages: 1,
  } }));
  await page.route('**/registrations/actions/acao-1/waitlist', route => {
    expect(route.request().method()).toBe('DELETE');
    status = 'CANCELLED';
    return route.fulfill({ json: { status } });
  });

  await serveShellForSimulatedSession(page);
  await page.goto('/inscricoes');
  const table = page.getByRole('table', { name: 'Minhas solicitações na lista de espera' });
  await expect(table).toContainText('2º');
  await table.getByRole('button', { name: 'Sair da lista' }).press('Enter');
  await expect(table).toContainText('Solicitação cancelada');
  await expect(table.getByRole('button')).toHaveCount(0);
});

test('histórico de inscrições renderiza dados da API sem HTML injetado', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/auth/me', route => route.fulfill({ json: { id: 'aluno-1', role: 'ALUNO' } }));
  await page.route('**/registrations/me?**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      data: [{
        id: 'registration-1', actionId: 'action-1', status: 'ACTIVE',
        createdAt: '2026-10-25T12:00:00Z', presence: null, certificate: null,
        action: {
          id: 'action-1', title: '<img src=x onerror=alert(1)>', status: 'ATIVA',
          startDate: '2026-11-15T12:00:00Z', endDate: '2026-11-15T14:00:00Z',
          location: 'Auditório', event: { id: 'event-1', title: 'Semana do IFCE', status: 'PUBLICADO' },
        },
      }],
      total: 1, page: 1, limit: 10, pages: 1,
      summary: { active: 1, cancelled: 0, total: 1 },
      events: [{ id: 'event-1', title: 'Semana do IFCE' }],
    }),
  }));
  await page.goto('/#/registrations');
  await expect(page.getByTestId('registrations-module')).toBeVisible();
  await expect(page.locator('#total-inscricoes-ativas')).toHaveText('1');
  await expect(page.locator('#lista-minhas-inscricoes tr')).toHaveCount(1);
  await expect(page.locator('#lista-minhas-inscricoes')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#lista-minhas-inscricoes img')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = await page.locator('.cartao-resumo-inscricao').evaluateAll(cards => cards.every(card => card.scrollWidth <= card.clientWidth + 1));
  expect(fits).toBeTruthy();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#lista-minhas-inscricoes button').first().click();
  await expect(page.locator('#dialog-detalhes-inscricao')).toBeVisible();
  expect(errors).toEqual([]);
});
