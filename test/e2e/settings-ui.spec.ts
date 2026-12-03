import { expect, test } from '@playwright/test';
import { serveShellForSimulatedSession } from './support/simulated-session';

const profile = { id: 'conta-qa', name: 'Conta QA', email: 'conta@example.test', campus: 'Fortaleza', course: 'Informática', enrollmentNumber: '12345' };
const allModules = ['dashboard', 'events', 'registrations', 'participants', 'certificates', 'reports', 'users', 'config'];
const permitted = {
  ADMIN: allModules,
  PROFESSOR: allModules.filter(module => module !== 'users'),
  ALUNO: ['dashboard', 'events', 'registrations', 'certificates', 'config'],
};

test.beforeEach(async ({ page }) => { await serveShellForSimulatedSession(page); });

for (const [role, modules] of Object.entries(permitted)) {
  test(`menu em desktop usa o perfil confirmado pelo servidor (${role})`, async ({ page }) => {
    await page.route('**/auth/me', route => route.fulfill({ json: { ...profile, role } }));
    await page.route('**/events?*', route => route.fulfill({ json: { data: [], meta: { page: 1, pages: 1, total: 0 } } }));
    await page.addInitScript(() => localStorage.setItem('sige_user', JSON.stringify({ role: 'ADMIN' })));
    await page.goto('/eventos');
    const menu = page.getByRole('navigation', { name: 'Menu Principal' });
    const toggle = page.getByRole('button', { name: 'Alternar menu lateral' });
    const sidebar = page.locator('#barra-lateral');
    await expect(menu.getByRole('button')).toHaveCount(modules.length);
    expect(await menu.getByRole('button').evaluateAll(items => items.map(item => item.getAttribute('data-module')))).toEqual(modules);
    if (role === 'ALUNO') await expect(menu.getByText('Administração')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.focus();
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(sidebar).toHaveClass(/recolhida/);
    await expect(sidebar).toHaveAttribute('inert', '');
    await expect(sidebar).toHaveCSS('width', '0px');
    await expect(page.locator('#painel-fundo-lateral')).not.toHaveClass(/mostrar/);
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(sidebar).not.toHaveAttribute('inert', '');
    if (role !== 'ADMIN') {
      await page.goto('/usuarios');
      await expect(page.getByRole('heading', { name: 'Área indisponível' })).toBeVisible();
    }
  });
}

test('o menu recebe as permissões do login sem recarregar a página', async ({ page }) => {
  await page.route('**/auth/me', route => route.fulfill({ status: 401, json: {} }));
  await page.route('**/auth/login', route => route.fulfill({ json: { user: { ...profile, role: 'PROFESSOR' } } }));
  await page.goto('/entrar');
  const navigationStart = await page.evaluate(() => performance.timeOrigin);
  await page.locator('#email-login').fill(profile.email);
  await page.locator('#senha-login').fill('senha-usada-apenas-no-teste');
  await page.getByTestId('login-form').locator('[type="submit"]').click();
  await expect(page).toHaveURL(/\/painel$/);
  const menu = page.getByRole('navigation', { name: 'Menu Principal' });
  await expect(menu.getByRole('button', { name: 'Configurações' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Usuários' })).toHaveCount(0);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigationStart);
});

test('Configurações aplica preferências, mostra vínculo e confirma ações sensíveis', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('sige-config-instituicao', JSON.stringify({ campus: 'Quixadá' })));
  await page.route('**/auth/me', route => route.fulfill({ json: { ...profile, role: 'PROFESSOR' } }));
  await page.route('**/users/me', route => route.fulfill({ json: { ...profile, role: 'PROFESSOR' } }));
  let signouts = 0;
  await page.route('**/auth/logout', route => {
    signouts++;
    return route.fulfill({ json: { message: 'Logout confirmado' } });
  });
  await page.goto('/configuracoes');
  const section = (name: string) => page.getByRole('tab', { name, exact: true });
  await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(section('Auditoria')).toHaveCount(0);
  await page.getByLabel('Fuso horário').selectOption('America/Manaus');
  await page.getByLabel('Formato da data').selectOption('long');
  await expect(page.locator('#config-previa-data')).toContainText(/ de /);
  await page.getByRole('button', { name: 'Salvar preferências' }).click();
  await section('Instituição').click();
  await expect(page.locator('#config-campus')).toHaveText(profile.campus);
  await expect(page.getByRole('link', { name: 'Editar dados do perfil' })).toBeVisible();
  await page.getByText('Referências deste navegador', { exact: true }).click();
  await expect(page.getByLabel('Campus de referência')).toHaveValue('Quixadá');
  await section('Segurança').click();
  await expect(page.getByRole('button', { name: 'Enviar link de confirmação' })).toBeVisible();
  const signout = page.getByRole('button', { name: 'Encerrar todas as sessões' });
  await signout.click();
  const confirm = page.getByRole('dialog', { name: 'Encerrar todas as sessões?' });
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).not.toBeVisible();
  await expect(signout).toBeFocused();
  expect(signouts).toBe(0);
  await section('Aparência').click();
  await page.getByLabel('Tamanho do texto').selectOption('ampliado');
  await page.getByLabel('Reduzir animações').check();
  await page.getByRole('radio', { name: 'Escuro' }).check();
  await expect(page.locator('html')).toHaveCSS('font-size', '18px');
  await expect(page.locator('html')).toHaveClass(/sige-movimento-reduzido/);
  await expect(page.locator('html')).toHaveAttribute('theme', 'dark');
  expect(await page.locator('.sige-config').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  await page.reload();
  await expect(section('Aparência')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('html')).toHaveCSS('font-size', '18px');
  await page.getByRole('button', { name: 'Restaurar aparência padrão' }).click();
  await expect(page.locator('html')).toHaveCSS('font-size', '16px');
  await expect(page.getByLabel('Reduzir animações')).not.toBeChecked();
  await section('Geral').click();
  await expect(page.getByLabel('Fuso horário')).toHaveValue('America/Manaus');
});

test('aluno edita o perfil e solicita os links de e-mail e senha separadamente', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const student = { ...profile, role: 'ALUNO' };
  const newEmail = 'novo@example.test';
  const currentPassword = 'senha-original-de-teste';
  const emailMessage = 'Link de confirmação enviado para o novo e-mail.';
  await page.route('**/auth/me', route => route.fulfill({ json: student }));
  await page.route('**/users/me', route => {
    if (route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON();
      expect(data).not.toHaveProperty('currentPassword');
      expect(data.email).toBe(student.email);
      return route.fulfill({ json: { ...student, ...data } });
    }
    return route.fulfill({ json: student });
  });
  await page.route('**/users/me/email-change', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ newEmail, currentPassword });
    return route.fulfill({ status: 202, json: { message: emailMessage } });
  });
  await page.route('**/auth/password-change/request', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postData()).toBeNull();
    return route.fulfill({ status: 202, json: { message: 'Link solicitado. Confira o e-mail cadastrado na sua conta.' } });
  });
  await page.goto('/configuracoes/perfil');
  const signout = page.getByRole('button', { name: 'Sair da conta' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#area-conteudo').evaluate(area => { area.scrollTop = area.scrollHeight; });
  await signout.click();
  const dialog = page.getByRole('dialog', { name: 'Sair da conta?' });
  await expect(dialog).toHaveCSS('animation-name', 'sige-dialog-aparecer');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(signout).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signout.press('Enter');
  await expect(dialog).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  const name = page.getByLabel('Nome completo', { exact: true });
  await expect(name).toHaveValue(student.name);
  const email = page.getByLabel('E-mail da conta', { exact: true });
  await expect(email).toHaveValue(student.email);
  await expect(email).not.toBeEditable();
  await expect(page.getByText('Alterar e-mail da conta', { exact: true })).toBeHidden();

  await name.fill('Conta QA atualizada');
  await page.getByRole('button', { name: 'Salvar dados do perfil' }).click();
  await expect(page.locator('#nome-usuario')).toHaveText('Conta QA atualizada');
  await page.getByRole('link', { name: 'Alterar senha' }).click();
  await expect(page).toHaveURL(/\/configuracoes\/seguranca$/);
  const password = page.getByLabel('Senha atual', { exact: true });
  await expect(password).toBeHidden();
  await page.getByText('Alterar e-mail da conta', { exact: true }).click();
  await page.getByLabel('Novo e-mail', { exact: true }).fill(newEmail);
  await expect(password).toHaveAttribute('required', '');
  await password.fill(currentPassword);
  await page.getByRole('button', { name: 'Enviar link para o novo e-mail' }).click();
  await expect(page.locator('#config-email-feedback')).toHaveText(emailMessage);
  await expect(password).toHaveValue('');
  await page.getByRole('button', { name: 'Enviar link de confirmação' }).click();
  await expect(page.locator('#config-senha-feedback')).toContainText('Link solicitado');
});

test('central de avisos atualiza o estado de leitura e auditoria filtra por período', async ({ page }) => {
  await page.route('**/auth/me', route => route.fulfill({ json: { ...profile, role: 'ADMIN' } }));
  const items = [
    { key: 'registration-created:1', message: 'Inscrição confirmada', date: '2026-11-19T17:30:00Z', read: false },
    { key: 'certificate:2', message: 'Certificado disponível', date: '2026-11-18T17:30:00Z', read: false },
  ];
  await page.route('**/notifications/read', route => {
    expect(route.request().method()).toBe('PATCH');
    for (const item of items) item.read = true;
    return route.fulfill({ json: { count: items.length } });
  });
  await page.route('**/notifications', route => route.fulfill({ json: items }));
  await page.route('**/audit-logs?*', route => route.fulfill({
    json: {
      data: [{ id: 'op', actorRole: 'ADMIN', actorId: 'conta-qa', route: '/events', method: 'POST', targetId: 'evento-qa', outcome: 'success', statusCode: 201, createdAt: '2026-11-19T17:30:00Z', durationMs: 183 }],
      total: 1, page: 1, pages: 1,
    },
  }));
  await page.goto('/configuracoes');
  await page.getByRole('tab', { name: 'Notificações' }).click();
  await page.getByLabel('Categoria').selectOption('certificate');
  const list = page.getByRole('list', { name: 'Avisos da conta' });
  await expect(list.getByText('Certificado disponível')).toBeVisible();
  await expect(list.getByText('Inscrição confirmada')).toBeHidden();
  await page.getByLabel('Leitura').selectOption('unread');
  await page.getByRole('button', { name: 'Marcar todos como lidos' }).click();
  await expect(page.locator('#config-notificacoes-status')).toHaveText('Nenhum aviso corresponde aos filtros.');
  await expect(page.getByRole('button', { name: 'Marcar todos como lidos' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Auditoria' }).click();
  await expect(page.getByRole('cell', { name: 'Criar evento' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /14:30:00/ })).toBeVisible();
  await page.getByLabel('Período').selectOption('7');
  await page.getByLabel('Registros por página').selectOption('50');
  const request = page.waitForRequest(url => url.url().includes('/audit-logs?') && new URL(url.url()).searchParams.has('from'));
  await page.getByRole('button', { name: 'Filtrar registros' }).click();
  const filter = new URL((await request).url()).searchParams;
  expect(filter.get('limit')).toBe('50');
  expect(Number.isNaN(Date.parse(filter.get('from') ?? ''))).toBe(false);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByLabel('Período')).toHaveValue('');
});
