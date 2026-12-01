import { expect, test, devices } from '@playwright/test';

test('login oferece recuperação por e-mail e permite redefinir a senha pelo link', async ({ page }) => {
  await page.route('**/auth/forgot-password', route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'aluno@example.test' });
    return route.fulfill({ status: 202, json: { message: 'Se o e-mail estiver cadastrado, você receberá um link.' } });
  });
  await page.route('**/auth/reset-password', route => {
    expect(route.request().postDataJSON()).toEqual({
      token: 'a'.repeat(43), password: 'nova-senha-21', passwordConfirmation: 'nova-senha-21',
    });
    return route.fulfill({ json: { message: 'Senha redefinida com sucesso.' } });
  });
  await page.goto('/entrar');
  await page.getByRole('link', { name: 'Esqueceu sua senha? Clique aqui.' }).click();
  await page.getByLabel('E-mail').fill('aluno@example.test');
  await page.getByRole('button', { name: 'Enviar link de recuperação' }).click();
  await expect(page.getByRole('status')).toContainText('você receberá um link');
  await page.goto('/recuperar-senha#token=' + 'a'.repeat(43));
  await page.getByLabel('Nova senha', { exact: true }).fill('nova-senha-21');
  await page.getByLabel('Confirme a nova senha').fill('nova-senha-21');
  await page.getByRole('button', { name: 'Redefinir senha' }).click();
  await expect(page.getByRole('status')).toHaveText('Senha redefinida com sucesso.');
  await expect(page).toHaveURL(/\/recuperar-senha$/);
});

test('carrega e abre o VLibras sob demanda com a cor institucional', async ({ page }) => {
  let requests = 0;
  await page.route('https://vlibras.gov.br/app/vlibras-plugin.js', route => {
    requests += 1;
    return route.fulfill({
      contentType: 'text/javascript',
      body: [
        'const widgetButton = document.createElement("button");',
        'widgetButton.textContent = "Intérprete de teste";',
        'widgetButton.addEventListener("click", () => { widgetButton.textContent = "Intérprete aberto"; });',
        'document.body.append(widgetButton);',
        'window.VLibrasWidget = { initBtn: widgetButton };',
      ].join('\n'),
    });
  });
  await page.goto('/entrar');
  expect(requests).toBe(0);
  await page.getByRole('button', { name: 'VLibras', exact: true }).click();
  const official = page.getByRole('button', { name: 'Intérprete aberto' });
  await expect(official).toBeVisible();
  await expect(official).toHaveCSS('background-color', 'rgb(23, 107, 64)');
  expect(requests).toBe(1);
});

test.describe('celular deitado', () => {
  test.use({
    userAgent: devices['iPhone 13'].userAgent,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 844, height: 390 },
  });
  test('fecha o menu pressionando novamente os três traços e alterna a visibilidade da senha', async ({ page }) => {
    const student = { id: 'student', role: 'ALUNO', name: 'Aluno de teste', email: 'aluno@example.test' };
    await page.addInitScript(user => localStorage.setItem('sige_user', JSON.stringify(user)), student);
    await page.route('**/auth/me', route => route.fulfill({ json: student }));
    await page.route('**/events?*', route => route.fulfill({ json: { data: [], meta: { page: 1, pages: 1, total: 0 } } }));
    await page.goto('/eventos');
    const menu = page.getByRole('button', { name: 'Alternar menu lateral' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.tap();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await menu.tap();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.tap();
    await page.locator('[commandfor="modal-perfil"]').first().tap();
    await page.getByRole('button', { name: 'Alterar Senha' }).tap();
    const input = page.getByLabel('Senha atual *', { exact: true });
    const eye = page.getByRole('button', { name: 'Mostrar senha: Senha atual' });
    await expect(input).toHaveAttribute('type', 'password');
    await eye.tap();
    await expect(input).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ocultar senha: Senha atual' }).tap();
    await expect(input).toHaveAttribute('type', 'password');
  });
});
