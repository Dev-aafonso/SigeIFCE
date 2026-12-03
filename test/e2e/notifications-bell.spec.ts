import { expect, test } from '@playwright/test';

const account = { id: 'aluno-qa', name: 'Aluno QA', email: 'aluno@example.test', role: 'ALUNO' };

test('o sino atualiza o contador e permite marcar avisos pelo teclado', async ({ page }) => {
  const items = [
    { key: 'registration-created:1', message: 'Inscrição confirmada: Oficina de robótica educacional', date: '2026-11-19T17:30:00Z', read: false },
    { key: 'certificate:2', message: 'Certificado disponível', date: '2026-11-18T17:30:00Z', read: false },
  ];
  await page.route('**/auth/me', route => route.fulfill({ json: account }));
  await page.route('**/notifications', route => route.fulfill({ json: items }));
  await page.route('**/notifications/*/read', route => {
    expect(route.request().method()).toBe('PATCH');
    items[0].read = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/notifications/read', route => {
    expect(route.request().method()).toBe('PATCH');
    items[1].read = true;
    return route.fulfill({ json: { count: 1 } });
  });
  await page.goto('/eventos');
  const bell = page.locator('#botao-notificacoes');
  const panel = page.getByRole('region', { name: 'Notificações' });
  await expect(bell).toHaveAccessibleName('Notificações 2 não lidas');
  await bell.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Notificações' })).toBeFocused();
  await expect(bell).toHaveAttribute('aria-expanded', 'true');
  const notice = panel.getByRole('link', { name: items[0].message });
  await expect(panel.getByText('Inscrição confirmada', { exact: true })).toBeVisible();
  await expect(notice).toHaveText('Oficina de robótica educacional');
  await panel.getByLabel('Somente não lidas').check();
  await panel.getByRole('button', { name: 'Marcar como lida', exact: true }).first().press('Space');
  await expect(bell).toHaveAccessibleName('Notificações 1 não lida');
  await expect(notice).toBeHidden();
  await expect(panel.getByRole('link', { name: 'Certificado disponível' })).toHaveAttribute('href', '/certificados');
  await panel.getByRole('button', { name: 'Marcar todas como lidas' }).press('Enter');
  await expect(bell).toHaveAccessibleName('Notificações');
  await expect(panel.getByRole('status')).toHaveText('Você está em dia com suas notificações.');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();
  await bell.click();
  await panel.getByRole('link', { name: 'Ver central de notificações' }).click();
  await expect(page).toHaveURL(/\/configuracoes\/notificacoes$/);
  await expect(panel).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Notificações' })).toHaveAttribute('aria-selected', 'true');
});

test.describe('sino em celular', () => {
  test.use({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true });

  test('o painel cabe na tela e permite tentar novamente quando a consulta falha', async ({ page }) => {
    let available = false;
    await page.route('**/auth/me', route => route.fulfill({ json: account }));
    await page.route('**/notifications', route => route.fulfill(available ? { json: [] } : { status: 503, json: {} }));
    await page.goto('/eventos');
    await page.locator('#botao-notificacoes').tap();
    const panel = page.getByRole('region', { name: 'Notificações' });
    const retry = panel.getByRole('button', { name: 'Tentar novamente' });
    await expect(retry).toBeVisible();
    const bounds = await panel.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(360);
    available = true;
    await retry.tap();
    await expect(panel.getByRole('status')).toHaveText('Você ainda não tem notificações.');
    await panel.getByRole('button', { name: 'Fechar notificações' }).tap();
    await expect(panel).toBeHidden();
  });
});
