import { expect, test, devices } from '@playwright/test';

test('login oferece recuperação por e-mail e permite redefinir a senha pelo link', async ({ page }) => {
  const password = 'nova-senha-de-teste-21';
  await page.route('**/auth/forgot-password', route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'aluno@example.test' });
    return route.fulfill({ status: 202, json: { message: 'Se o e-mail estiver cadastrado, você receberá um link.' } });
  });
  await page.route('**/auth/reset-password', route => {
    expect(route.request().postDataJSON()).toEqual({
      token: 'a'.repeat(43), password, passwordConfirmation: password,
    });
    return route.fulfill({ json: { message: 'Senha redefinida com sucesso.' } });
  });
  await page.goto('/entrar');
  await page.getByRole('link', { name: 'Esqueceu sua senha? Clique aqui.' }).click();
  await page.getByLabel('E-mail').fill('aluno@example.test');
  await page.getByRole('button', { name: 'Enviar link de recuperação' }).click();
  await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeFocused();
  await expect(page.getByRole('status')).toContainText('você receberá um link');
  await expect(page.getByRole('link', { name: 'Solicitar outro link' })).toBeVisible();
  await expect(page.getByLabel('E-mail', { exact: true })).toBeHidden();

  await page.goto('/recuperar-senha#token=' + 'a'.repeat(43));
  const newPassword = page.getByLabel('Nova senha', { exact: true });
  const confirmation = page.getByLabel('Confirme a nova senha', { exact: true });
  const reset = page.getByRole('button', { name: 'Redefinir senha' });
  await expect(newPassword).toHaveAttribute('minlength', '15');
  await newPassword.fill(password);
  await page.getByRole('button', { name: 'Mostrar nova senha', exact: true }).click();
  await expect(newPassword).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Ocultar nova senha', exact: true }).click();
  await expect(newPassword).toHaveAttribute('type', 'password');
  await confirmation.fill('outra-senha-de-teste-21');
  await reset.click();
  await expect(confirmation).toBeFocused();
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
  await confirmation.fill(password);
  await reset.click();
  await expect(page.getByRole('heading', { name: 'Senha redefinida' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Você já pode entrar com a nova senha.');
  await expect(page.getByRole('link', { name: 'Voltar ao login' })).toBeVisible();
  await expect(page).toHaveURL(/\/recuperar-senha$/);
});

test('confirma a troca de e-mail somente após ação explícita e remove o token da URL', async ({ page }) => {
  const token = 'a'.repeat(43);
  const message = 'Seu e-mail foi atualizado. Entre novamente com o novo endereço.';
  let confirmations = 0;
  await page.route('**/users/me/email-change/confirm', route => {
    confirmations += 1;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ token });
    return route.fulfill({ json: { message } });
  });
  await page.goto(`/confirmar-email#token=${token}`);
  const confirm = page.getByRole('button', { name: 'Confirmar meu e-mail' });
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(/\/confirmar-email$/);
  expect(confirmations).toBe(0);

  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'E-mail confirmado' })).toBeFocused();
  expect(confirmations).toBe(1);
  await expect(page.getByRole('status')).toHaveText(message);
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('link', { name: 'Ir para o login' })).toHaveAttribute('href', '/entrar');
});

test('link inválido de troca de e-mail não permite enviar a confirmação', async ({ page }) => {
  await page.goto('/confirmar-email#token=invalido');
  await expect(page).toHaveURL(/\/confirmar-email$/);
  await expect(page.getByRole('status')).toHaveText('Link inválido ou ausente.');
  await expect(page.getByRole('button', { name: 'Confirmar meu e-mail' })).toBeHidden();
});

test('usa a grade do login na recuperação e adapta o formulário em telas pequenas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/entrar');
  const loginCard = page.locator('.cartao-autenticacao');
  await expect(loginCard.getByRole('heading', { name: 'Faça seu Login' })).toBeVisible();
  const loginBounds = await loginCard.boundingBox();

  await page.goto('/recuperar-senha');
  const card = page.getByRole('region', { name: 'Recuperar senha' });
  await expect(card).toBeVisible();
  const bounds = await card.boundingBox();
  expect(Math.abs(bounds!.x - loginBounds!.x)).toBeLessThan(2);
  expect(Math.abs(bounds!.width - loginBounds!.width)).toBeLessThan(2);
  const intro = page.locator('sige-auth-intro');
  await expect(intro.getByText('SIGE IFCE', { exact: true })).toBeVisible();
  await expect(intro.getByText('Certificados', { exact: true })).toBeVisible();
  await expect(page.locator('.vetor-fundo')).toBeVisible();
  await expect(page.locator('.quadros-fundo')).toBeVisible();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/entrar');
  const passwordToggle = page.getByRole('button', { name: 'Mostrar ou ocultar senha' });
  await expect(passwordToggle).toBeVisible();
  const toggleBounds = await passwordToggle.boundingBox();
  expect(toggleBounds?.width).toBeGreaterThanOrEqual(44);
  expect(toggleBounds?.height).toBeGreaterThanOrEqual(44);

  await page.goto('/recuperar-senha#token=invalido');
  await expect(page.getByRole('heading', { name: 'Link inválido' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Redefinir senha' })).toBeHidden();
  await page.getByRole('link', { name: 'Solicitar novo link' }).click();
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(intro.getByText('SIGE IFCE', { exact: true })).toBeVisible();
  await expect(intro.getByText('Certificados', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Enviar link de recuperação' })).toBeInViewport();

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/recuperar-senha#token=' + 'b'.repeat(43));
  await expect(page.locator('html')).toHaveAttribute('theme', 'dark');
  const returnLink = page.getByRole('link', { name: 'Voltar ao login' });
  await returnLink.scrollIntoViewIfNeeded();
  await expect(returnLink).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(844);
});

test('recuperação indisponível explica a falha e preserva o e-mail digitado', async ({ page }) => {
  await page.route('**/auth/forgot-password', route =>
    route.fulfill({ status: 503, json: { message: 'Erro interno do servidor.' } }));
  await page.goto('/recuperar-senha');
  const email = page.getByLabel('E-mail');
  await email.fill('aluno@example.test');
  const send = page.getByRole('button', { name: 'Enviar link de recuperação' });
  await send.click();
  await expect(page.getByRole('status')).toContainText('temporariamente indisponível');
  await expect(email).toHaveValue('aluno@example.test');
  await expect(send).toBeEnabled();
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
        'widgetButton.addEventListener("click", () => {',
        '  const panel = document.createElement("div");',
        '  panel.id = "vlibras-app-root";',
        '  panel.dataset.active = "true";',
        '  document.body.append(panel);',
        '  widgetButton.textContent = "Intérprete aberto";',
        '});',
        'document.body.append(widgetButton);',
        'window.VLibrasWidget = { initBtn: widgetButton };',
      ].join('\n'),
    });
  });
  await page.goto('/entrar');
  expect(requests).toBe(0);
  const trigger = page.getByRole('button', { name: 'VLibras', exact: true });
  await expect(trigger.locator('svg')).toBeVisible();
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await trigger.focus();
  await trigger.press('Enter');
  await expect(trigger).toBeHidden();
  const official = page.getByRole('button', { name: 'Intérprete aberto' });
  await expect(official).toBeVisible();
  await expect(official).toHaveCSS('background-color', 'rgb(23, 107, 64)');
  expect(requests).toBe(1);
});

test('VLibras oferece nova tentativa quando o script oficial falha', async ({ page }) => {
  await page.route('https://vlibras.gov.br/app/vlibras-plugin.js', route => route.abort());
  await page.goto('/entrar');
  await expect(page.getByRole('heading', { name: 'Faça seu Login' })).toBeVisible();
  const trigger = page.getByRole('button', { name: 'VLibras', exact: true });
  await trigger.click();
  await expect(page.locator('#sige-vlibras-status')).toContainText('Tente novamente');
  await expect(trigger).toBeEnabled();
});

test.describe('celular deitado', () => {
  test.use({
    userAgent: devices['iPhone 13'].userAgent,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 844, height: 390 },
  });
  test('fecha o menu pelos três traços e abre o perfil do aluno nas configurações', async ({ page }) => {
    const student = { id: 'student', role: 'ALUNO', name: 'Aluno de teste', email: 'aluno@example.test' };
    await page.addInitScript(user => localStorage.setItem('sige_user', JSON.stringify(user)), student);
    await page.route('**/auth/me', route => route.fulfill({ json: student }));
    await page.route('**/users/me', route => route.fulfill({ json: student }));
    await page.route('**/events?*', route => route.fulfill({ json: { data: [], meta: { page: 1, pages: 1, total: 0 } } }));
    await page.goto('/eventos');
    const menu = page.getByRole('button', { name: 'Alternar menu lateral' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.tap();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await menu.tap();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.tap();
    await page.getByRole('link', { name: 'Abrir perfil do usuário' }).tap();
    await expect(page).toHaveURL(/\/configuracoes\/perfil$/);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByLabel('Nome completo')).toHaveValue(student.name);
  });
});
