import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function register(request: APIRequestContext) {
  const password = 'SenhaTemporáriaDoTesteDeFoto!9';
  const result = await request.post('/auth/register', {
    data: {
      name: 'Participante de teste',
      email: `avatar-${randomUUID()}@example.test`,
      password,
      passwordConfirmation: password,
    },
  });
  expect(result.ok()).toBeTruthy();
}

test('foto é salva, substituída e removida somente na própria conta', async ({ page, request }) => {
  test.skip(!process.env.SIGE_E2E_DATABASE_URL, 'Requer o banco local isolado configurado no Playwright.');
  await register(page.request);
  expect((await request.get('/users/me/avatar')).status()).toBe(401);
  await register(request);
  await page.goto('/configuracoes/perfil');
  const choose = page.getByRole('button', { name: 'Escolher foto' });
  await expect(choose).toBeVisible();
  const preview = page.locator('#config-foto-perfil');
  const sidebar = page.locator('#foto-usuario');
  await expect(sidebar).toBeHidden();
  const invalid = await page.request.patch('/users/me/avatar', {
    multipart: { avatar: { name: 'perfil.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('arquivo inválido') } },
  });
  expect(invalid.status()).toBe(400);

  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 320;
    const ctx = canvas.getContext('2d')!;
    return ['#187445', '#ae3241'].map(color => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 480, 320);
      return canvas.toDataURL('image/png').split(',')[1];
    });
  });
  const files = images.map(image => ({ name: 'perfil.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') }));
  const fileChooser = page.waitForEvent('filechooser');
  await choose.press('Enter');
  await (await fileChooser).setFiles(files[0]);
  await expect(preview).toBeVisible();
  await expect(sidebar).toBeHidden();
  await page.getByRole('button', { name: 'Salvar foto' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Foto do perfil salva.' })).toBeVisible();
  await expect(sidebar).toBeVisible();
  const saved = await page.request.get('/users/me/avatar');
  expect(saved.status()).toBe(200);
  expect(saved.headers()['content-type']).toBe('image/jpeg');
  expect(saved.headers()['cache-control']).toContain('no-store');
  expect((await request.get('/users/me/avatar')).status()).toBe(204);
  expect((await request.delete('/users/me/avatar')).status()).toBe(204);
  await page.reload();
  await expect(sidebar).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(256);
  const replaceChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Trocar foto' }).press('Enter');
  await (await replaceChooser).setFiles(files[1]);
  await page.getByRole('button', { name: 'Salvar foto' }).press('Enter');
  await expect(page.locator('#config-foto-feedback')).toHaveText('Foto do perfil salva.');
  const replaced = await page.request.get('/users/me/avatar');
  expect(replaced.status()).toBe(200);
  expect((await replaced.body()).equals(await saved.body())).toBe(false);
  await page.getByRole('button', { name: 'Remover foto' }).press('Enter');
  await expect(page.locator('#config-foto-feedback')).toHaveText('Foto do perfil removida.');
  await expect(sidebar).toBeHidden();
  await expect(preview).toBeHidden();
  expect((await page.request.get('/users/me/avatar')).status()).toBe(204);
});
