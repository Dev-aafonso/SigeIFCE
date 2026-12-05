import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const organizer = { sub: 'org-1', id: 'org-1', email: 'org@example.test', role: 'ORGANIZADOR' };
const events = [
  { id: 'ev-1', title: 'Feira de Tecnologia', startDate: '2099-05-01T12:00:00Z', endDate: '2099-05-01T17:00:00Z', status: 'PUBLICADO', organizer: { id: 'org-1', email: organizer.email }, actions: [], location: 'Cedro' },
  { id: 'ev-2', title: 'Feira de Tecnologia', startDate: '2099-06-01T12:00:00Z', endDate: '2099-06-01T17:00:00Z', status: 'PUBLICADO', organizer: { id: 'other', email: 'other@example.test' }, actions: [], location: 'Iguatu' },
];

test.beforeEach(async ({ page }) => {
  // Offline mode serves the real UI files through browser interception. API
  // responses below remain explicit fixtures in both offline and normal runs.
  if (process.env.SIGE_TEST_OFFLINE === '1') {
    const root = process.cwd();
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const name = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const file = path.resolve(root, `.${name}`);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return route.fulfill({ status: 404, json: {} });
      }
      const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });
  }
  await page.addInitScript(value => localStorage.setItem('sige_user', JSON.stringify(value)), organizer);
  await page.route('**/auth/me', route => route.fulfill({ json: organizer }));
  await page.route('**/events/manageable/drafts', route => route.fulfill({ json: [] }));
  await page.route('**/dashboard/filters', route => route.fulfill({ json: { events: [], actions: [] } }));
  await page.route('**/events/organizer/list?*', route => {
    const term = new URL(route.request().url()).searchParams.get('title')?.toLowerCase() || '';
    const data = events.filter(event => event.title.toLowerCase().includes(term));
    return route.fulfill({ json: { data, meta: { page: 1, pages: 1, total: data.length } } });
  });
  await page.route('**/events/manageable/search?*', route => {
    const term = new URL(route.request().url()).searchParams.get('title')?.toLowerCase() || '';
    return route.fulfill({ json: events.filter(event => event.title.toLowerCase().includes(term)) });
  });
  await page.route('**/events/*/manage', route => {
    const id = new URL(route.request().url()).pathname.split('/')[2];
    return route.fulfill({ json: events.find(event => event.id === id) || {} });
  });
  await page.route('**/registrations/me', route => route.fulfill({ json: { events, data: [] } }));
  await page.route('**/certificates/me', route => route.fulfill({ json: [] }));
  await page.route('**/reports/scans/list*', route => route.fulfill({ json: [] }));
  await page.route('**/dashboard/overview*', route => route.fulfill({ json: {} }));
});

test('minicards da pesquisa abrem o evento e identificam o proprietário', async ({ page }) => {
  await page.goto('/#/events');
  await expect(page.locator('.cartao-evento-publico').first()).toContainText('Seu evento');
  await page.getByTestId('search-events').fill('Feira');
  const suggestions = page.locator('#sugestoes-busca-eventos');
  await expect(suggestions.locator('button')).toHaveCount(2);
  const inputBox = await page.getByTestId('search-events').boundingBox();
  const suggestionsBox = await suggestions.boundingBox();
  expect(suggestionsBox!.y).toBeGreaterThanOrEqual(inputBox!.y + inputBox!.height);
  await suggestions.locator('button').first().click();
  await expect(page.locator('#dialog-detalhes-evento')).toBeVisible();
  await expect(page.locator('#titulo-modal-detalhes-evento')).toHaveText('Feira de Tecnologia');
});

test('detalhes de evento lotado permitem entrar na lista de espera pelo teclado', async ({ page }) => {
  const action = {
    id: 'acao-lotada', title: 'Oficina lotada', status: 'ATIVA',
    startDate: '2099-05-01T13:00:00Z', endDate: '2099-05-01T14:00:00Z',
    capacity: 1, remaining: 0,
  };
  const full = { ...events[0], actions: [action] };
  await page.route('**/events/organizer/list?*', route =>
    route.fulfill({ json: { data: [full], meta: { page: 1, pages: 1, total: 1 } } }));
  await page.route('**/registrations/actions/acao-lotada/waitlist', route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ status: 201, json: { id: 'fila-1', status: 'WAITING', position: 2 } });
  });

  await page.goto('/#/events');
  const card = page.locator('.cartao-evento-publico').first();
  await expect(card).toContainText('Lotado');
  await card.getByRole('button', { name: /ver evento/i }).press('Enter');
  const dialog = page.getByRole('dialog');
  const join = dialog.getByRole('button', { name: 'Entrar na lista de espera' });
  await join.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Na lista de espera' })).toBeDisabled();
  await expect(dialog.getByRole('status')).toContainText('Posição: 2');
});

test('o botão da ação cabe em uma linha no desktop e ocupa a largura do cartão no celular', async ({ page }) => {
  const action = {
    id: 'acao-disponivel', title: 'Oficina de teste', status: 'ATIVA',
    startDate: '2099-05-01T13:00:00Z', endDate: '2099-05-01T14:00:00Z',
    capacity: 5, remaining: 5,
  };
  await page.route('**/events/organizer/list?*', route => route.fulfill({
    json: { data: [{ ...events[0], actions: [action] }], meta: { page: 1, pages: 1, total: 1 } },
  }));
  await page.goto('/eventos');
  await page.locator('.cartao-evento-publico').first().getByRole('button', { name: /ver evento/i }).click();
  const button = page.getByRole('dialog').getByRole('button', { name: 'Inscrever-se nesta ação' });
  await expect(button).toBeVisible();
  const lines = await button.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await button.boundingBox();
  const container = await button.locator('..').boundingBox();
  expect(mobile!.height).toBeGreaterThanOrEqual(44);
  expect(mobile!.width).toBeCloseTo(container!.width, 0);
});

test('compacta uma capa JPEG grande preservando a proporção', async ({ page }) => {
  await page.goto('/eventos');
  const sizes = await page.evaluate(async () => {
    const modulePath = '/web/shared/core/progressive-cover.mjs';
    const { compactJpegCover } = await import(modulePath);
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(canvas.width, canvas.height);
    let seed = 42;
    for (let offset = 0; offset < image.data.length; offset += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      image.data[offset] = image.data[offset + 1] = image.data[offset + 2] = seed >>> 24;
      image.data[offset + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    const jpeg = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/jpeg', .96));
    const original = new File([jpeg], 'capa.jpg', { type: 'image/jpeg' });
    const compact = await compactJpegCover(original);
    const bitmap = await createImageBitmap(compact);
    const result = { original: original.size, compact: compact.size, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return result;
  });
  expect(sizes.original).toBeGreaterThan(256 * 1024);
  expect(sizes.compact).toBeLessThan(sizes.original);
  expect([sizes.width, sizes.height]).toEqual([1600, 800]);
});

test('capas de eventos preenchem minicards e diálogos sem depender da dimensão original', async ({ page }) => {
  const covers = [
    { id: 'quadrada', width: 512, height: 512 },
    { id: 'horizontal', width: 1600, height: 900 },
    { id: 'panoramica', width: 4000, height: 400 },
    { id: 'vertical', width: 400, height: 3000 },
    { id: 'pequena', width: 40, height: 32 },
  ];
  const eventsWithCovers = covers.map(({ id }) => ({
    ...events[0],
    id,
    title: 'Evento com capa ' + id,
    coverImageUrl: '/capas-de-teste/' + id + '.svg',
  }));
  await page.route('**/events/organizer/list?*', route => route.fulfill({
    json: { data: eventsWithCovers, meta: { page: 1, pages: 1, total: covers.length } },
  }));
  await page.route('**/capas-de-teste/*.svg', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop()?.replace('.svg', '');
    const cover = covers.find(item => item.id === id)!;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="' + cover.width + '" height="' + cover.height +
        '"><rect width="100%" height="100%" fill="#006f52"/></svg>',
    });
  });

  const checkCover = async (image: ReturnType<typeof page.locator>, width: number, height: number) => {
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => [
      element.naturalWidth, element.naturalHeight,
    ])).toEqual([width, height]);
    return image.evaluate(element => {
      const frame = element.parentElement!;
      const mediaBox = element.getBoundingClientRect();
      const frameBox = frame.getBoundingClientRect();
      return {
        fit: getComputedStyle(element).objectFit,
        position: getComputedStyle(element).objectPosition,
        clips: getComputedStyle(frame).overflow,
        corner: parseFloat(getComputedStyle(frame).borderTopLeftRadius),
        edgeDelta: Math.max(
          Math.abs(mediaBox.left - frameBox.left),
          Math.abs(mediaBox.top - frameBox.top),
          Math.abs(mediaBox.right - frameBox.right),
          Math.abs(mediaBox.bottom - frameBox.bottom),
        ),
        height: frame.clientHeight,
      };
    });
  };

  const viewports = [
    { width: 1366, height: 900 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/#/events');
    const dialog = page.getByRole('dialog');
    const expectedCrop = { fit: 'cover', position: '50% 20%', clips: 'hidden' };
    const cardHeights = new Set<number>();
    const dialogHeights = new Set<number>();
    for (const { id, width, height } of covers) {
      const card = page.locator('.cartao-evento-publico').filter({ hasText: 'Evento com capa ' + id });
      const cardImage = card.locator('.capa-evento .blur-load > img');
      await cardImage.scrollIntoViewIfNeeded();
      const small = await checkCover(cardImage, width, height);
      expect(small).toMatchObject(expectedCrop);
      expect(small.edgeDelta).toBeLessThanOrEqual(0.5);
      expect(small.corner).toBeGreaterThan(0);
      cardHeights.add(small.height);

      await card.getByRole('button', { name: /ver evento/i }).click();
      await expect(dialog.getByRole('heading', { name: 'Evento com capa ' + id })).toBeVisible();
      const modal = await checkCover(dialog.locator('#imagem-modal-evento'), width, height);
      expect(modal).toMatchObject(expectedCrop);
      expect(modal.edgeDelta).toBeLessThanOrEqual(0.5);
      expect(modal.corner).toBeGreaterThan(0);
      expect(modal.height).toBeLessThanOrEqual(viewport.height * 0.42 + 1);
      dialogHeights.add(Math.round(modal.height));
      await dialog.getByRole('button', { name: 'Fechar detalhes do evento' }).click();
      await expect(dialog).toBeHidden();
    }
    expect(cardHeights.size).toBe(1);
    expect(dialogHeights.size).toBe(1);
  }
});

test('usa a miniatura e o pulso enquanto a capa está pendente e revela a imagem no card e no diálogo', async ({ page }) => {
  let release!: () => void;
  const waitForImage = new Promise<void>(resolve => { release = resolve; });
  const target = {
    ...events[0],
    coverImageUrl: '/capa-progressiva-de-teste.png',
    coverPlaceholderUrl: '/miniatura-progressiva-de-teste.png',
  };
  const image = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#176b40"/></svg>';
  await page.route('**/events/organizer/list?*', route => route.fulfill({
    json: { data: [target], meta: { page: 1, pages: 1, total: 1 } },
  }));
  await page.route('**/miniatura-progressiva-de-teste.png', route => route.fulfill({
    contentType: 'image/svg+xml', body: image,
  }));
  await page.route('**/capa-progressiva-de-teste.png', async route => {
    await waitForImage;
    await route.fulfill({ contentType: 'image/svg+xml', body: image });
  });

  try {
    await page.goto('/#/events');
    const card = page.locator('.cartao-evento-publico');
    const frame = card.locator('.blur-load');
    await expect(frame).toHaveClass(/loading/);
    await expect(frame).toHaveCSS('background-image', /miniatura-progressiva-de-teste/);
    await expect(frame.locator('img')).toHaveAttribute('loading', 'lazy');
    await expect(frame.locator('img')).toHaveCSS('opacity', '0');
    await expect.poll(() => frame.evaluate(element => getComputedStyle(element, '::before').animationName))
      .toBe('pulso-capa-evento');
    await card.getByRole('button', { name: /ver evento/i }).click();
    const modal = page.getByRole('dialog').locator('.blur-load');
    await expect(modal).toHaveClass(/loading/);
    await expect(modal).toHaveCSS('background-image', /miniatura-progressiva-de-teste/);
    release();
    await expect(modal.locator('img')).toHaveCSS('opacity', '1');
    await expect(modal).toHaveClass(/loaded/);
    await expect(frame).toHaveClass(/loaded/);
  } finally {
    release();
  }
});

test('gera uma miniatura na seleção, no arraste e na importação de capa por URL', async ({ page }) => {
  await page.goto('/#/events');
  await page.locator('#novo-evento').click();
  const form = page.locator('#form-criar-evento');
  const preview = form.locator('.preview-capa-evento');
  const file = form.locator('input[name="coverImage"]');
  const rawImage = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#00804a';
    context.fillRect(0, 0, 160, 90);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const data = Buffer.from(rawImage, 'base64');
  await file.setInputFiles({ name: 'selecionada.png', mimeType: 'image/png', buffer: data });
  await expect(preview).toHaveClass(/loaded/);
  await expect(preview).toHaveCSS('background-image', /data:image\/jpeg;base64,/);

  const files = await page.evaluateHandle(raw => {
    const contents = Uint8Array.from(atob(raw), char => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([contents], 'arrastada.png', { type: 'image/png' }));
    return transfer;
  }, rawImage);
  await form.locator('[data-cover-drop]').dispatchEvent('drop', { dataTransfer: files });
  await expect.poll(() => file.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe('arrastada.png');
  await expect(preview).toHaveClass(/loaded/);
  await files.dispose();

  await page.route('**/capa-importada-de-teste.png', route => route.fulfill({
    contentType: 'image/png', body: data,
  }));
  const imageUrl = new URL('/capa-importada-de-teste.png', page.url()).href;
  await form.getByLabel('Ou importe a capa por URL').fill(imageUrl);
  await form.getByRole('button', { name: 'Usar imagem da URL' }).click();
  await expect.poll(() => file.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe('capa-importada.png');
  await expect(preview).toHaveClass(/loaded/);
});

test('participantes seleciona o evento correto quando há nomes repetidos', async ({ page }) => {
  await page.goto('/#/participants');
  await expect(page.locator('.modulo-participantes')).toHaveAttribute('data-initialized', 'true');
  await page.getByTestId('attendance-event-id').fill('Feira');
  const suggestions = page.locator('#eventos-participantes');
  await expect(suggestions.locator('button')).toHaveCount(2);
  await suggestions.locator('button').nth(1).click();
  const request = page.waitForRequest('**/events/ev-2/manage');
  await page.getByTestId('load-attendance-event').click();
  await request;
  await expect(page.locator('#resumo-evento-participantes')).toContainText('Feira de Tecnologia');
});

test('certificados e digitalização permitem escolher eventos por minicards', async ({ page }) => {
  await page.route('**/certificates/events/ev-2/eligibility', route => route.fulfill({ json: { eligible: false, attendancePercent: 50, minAttendancePercent: 75, attendedMinutes: 30, reason: 'LOW_ATTENDANCE' } }));
  await page.goto('/#/certificates');
  await page.locator('#id-evento-elegibilidade').fill('Feira');
  const personal = page.locator('#eventos-elegibilidade');
  await expect(personal.locator('button')).toHaveCount(2);
  await personal.locator('button').nth(1).click();
  const request = page.waitForRequest('**/certificates/events/ev-2/eligibility');
  await page.locator('#form-elegibilidade-pessoal button[type=submit]').click();
  await request;
  await expect(page.locator('#estado-elegibilidade-pessoal')).toContainText('50%');

  await page.goto('/#/reports');
  const reportInput = page.locator('#busca-evento-digitalizacao');
  await expect(reportInput).toHaveAttribute('aria-controls', 'sugestoes-evento-digitalizacao');
  await reportInput.fill('Feira');
  const reportSuggestions = page.locator('#sugestoes-evento-digitalizacao');
  await expect(reportSuggestions.locator('button')).toHaveCount(2);
  await reportSuggestions.locator('button').nth(1).click();
  await expect(page.locator('#evento-digitalizacao')).toHaveValue('ev-2');
});

test('gestão de certificados identifica o evento escolhido entre nomes iguais', async ({ page }) => {
  await page.route('**/certificates/events/ev-2/candidates', route => route.fulfill({ json: { candidates: [] } }));
  await page.goto('/#/certificates');
  await page.locator('#id-evento-certificados').fill('Feira');
  const suggestions = page.locator('#eventos-gestao-certificados');
  await expect(suggestions.locator('button')).toHaveCount(2);
  await suggestions.locator('button').nth(1).click();
  const request = page.waitForRequest('**/certificates/events/ev-2/candidates');
  await page.getByTestId('load-certificate-event').click();
  await request;
  await expect(page.locator('#nome-evento-certificados')).toHaveText('Feira de Tecnologia');
});

test('buscas rápidas descartam respostas antigas e permitem fechar as sugestões', async ({ page }) => {
  await page.route('**/events/organizer/list?*', async route => {
    const term = new URL(route.request().url()).searchParams.get('title') || '';
    if (term === 'antigo') await new Promise(resolve => setTimeout(resolve, 650));
    const data = term === 'antigo' ? [{ ...events[0], title: 'Evento antigo' }]
      : term === 'novo' ? [{ ...events[0], title: 'Evento novo' }] : [];
    return route.fulfill({ json: { data, meta: { page: 1, pages: 1, total: data.length } } });
  });
  await page.goto('/#/events');
  const input = page.getByTestId('search-events');
  const first = page.waitForRequest(request => request.url().includes('title=antigo'));
  await input.fill('antigo');
  await first;
  await input.fill('novo');
  await expect(page.locator('#sugestoes-busca-eventos')).toContainText('Evento novo');
  await page.waitForTimeout(500);
  await expect(page.locator('#sugestoes-busca-eventos')).not.toContainText('Evento antigo');
  await input.press('ArrowDown');
  await expect(page.locator('#sugestoes-busca-eventos .sugestao-evento').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sugestoes-busca-eventos')).toBeHidden();
  await expect(input).toBeFocused();
  await input.fill('sem resultados');
  await expect(page.locator('#sugestoes-busca-eventos')).toContainText('Nenhum evento encontrado');
});

for (const width of [1440, 390]) {
  test(`campos e botões mantêm alinhamento na largura ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [route, field, button] of [
      ['participants', '#id-evento-participantes', '#form-evento-participantes button[type=submit]'],
      ['certificates', '#id-evento-elegibilidade', '#form-elegibilidade-pessoal button[type=submit]'],
      ['reports', '#busca-evento-digitalizacao', '#form-digitalizar-relatorio button[type=submit]'],
    ]) {
      await page.goto(`/#/${route}`);
      const input = page.locator(field), submit = page.locator(button);
      await expect(input).toBeVisible();
      await expect(submit).toBeVisible();
      // Measure both elements in one frame while the module's fade-in runs.
      const boxes = await input.evaluate((element, selector) => {
        const fieldRect = element.getBoundingClientRect();
        const buttonRect = document.querySelector(selector)!.getBoundingClientRect();
        return { fieldX: fieldRect.x, fieldRight: fieldRect.right, fieldY: fieldRect.y, fieldBottom: fieldRect.bottom,
          buttonRight: buttonRect.right, buttonY: buttonRect.y, buttonBottom: buttonRect.bottom };
      }, button);
      expect(boxes.fieldX).toBeGreaterThanOrEqual(0);
      expect(boxes.fieldRight).toBeLessThanOrEqual(width + 1);
      expect(boxes.buttonRight).toBeLessThanOrEqual(width + 1);
      if (width > 720 && Math.abs(boxes.fieldY - boxes.buttonY) < 50) {
        expect(Math.abs(boxes.fieldBottom - boxes.buttonBottom)).toBeLessThanOrEqual(2);
      }
    }
  });
}

test('busca no histórico abre detalhes e mantém o cancelamento pendente até a resposta', async ({ page }) => {
  const registration = {
    id: 'reg-1', actionId: 'activity-1', status: 'ACTIVE', createdAt: '2026-10-01T12:00:00Z',
    action: { id: 'activity-1', title: 'Oficina de redes', status: 'ATIVA', location: 'Cedro',
      startDate: events[0].startDate, endDate: events[0].endDate, event: events[0] },
  };
  await page.route('**/registrations/me?*', route => route.fulfill({ json: {
    data: [registration], events, summary: { total: 1, active: 1 }, total: 1, pages: 1,
  } }));
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  await page.route('**/registrations/actions/activity-1', async route => {
    await pending;
    await route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/registrations');
  const input = page.getByTestId('search-registrations');
  await input.fill('redes');
  const menu = page.locator('#sugestoes-inscricoes');
  await expect(menu.getByRole('button')).toContainText('Oficina de redes');
  await input.press('ArrowDown');
  await page.keyboard.press('Enter');
  const details = page.locator('#dialog-detalhes-inscricao');
  await expect(details).toContainText('Feira de Tecnologia');
  await expect(details).toContainText('Oficina de redes');
  await details.getByRole('button').click();
  await page.locator('#lista-minhas-inscricoes').getByRole('button', { name: 'Cancelar', exact: true }).click();
  const cancel = page.getByTestId('confirm-cancellation');
  await cancel.click();
  await expect(cancel).toHaveAttribute('aria-busy', 'true');
  await expect(cancel).toBeDisabled();
  finish();
  await expect(page.locator('#dialog-cancelar-inscricao')).toBeHidden();
});

test('seleciona o evento pelo nome e carrega as atividades pelo identificador', async ({ page }) => {
  await page.route('**/registrations/me?*', route => route.fulfill({ json: { data: [], events: [] } }));
  await page.route('**/events/registration/options?*', route => route.fulfill({ json: events }));
  await page.route('**/events/ev-2/actions', route => route.fulfill({ json: [
    { id: 'activity-2', title: 'Oficina de programação', status: 'ATIVA', startDate: events[1].startDate, capacity: 30 },
  ] }));
  await page.goto('/#/registrations');
  await page.getByRole('button', { name: 'Inscrever-se em eventos' }).click();
  await page.locator('#busca-evento-inscricao').fill('Feira');
  await page.locator('#sugestoes-seletor').getByRole('button', { name: /Iguatu/ }).click();
  await page.getByRole('checkbox', { name: /Oficina de programação/ }).check();
  await expect(page.getByTestId('confirm-registration')).toBeEnabled();
});

test('cadastro de professor solicita o código do perfil e envia o campo à API', async ({ page }) => {
  await page.route('**/auth/me', route => route.fulfill({ status: 401, json: {} }));
  await page.route('**/auth/register', route => route.fulfill({ status: 403, json: { message: 'Código de professor inválido ou não configurado.' } }));
  await page.goto('/#/auth/selecao-funcao');
  await page.getByTestId('signup-role-professor').click();
  const code = page.getByLabel('Código de acesso de professor');
  await expect(code).toBeVisible();
  await expect(code).toHaveAttribute('required', '');
  await page.getByTestId('signup-name').fill('Docente de teste');
  await page.getByTestId('signup-email').fill('docente@example.test');
  const password = page.getByTestId('signup-password');
  await expect(password).toHaveAttribute('minlength', '15');
  await password.fill('senha-de-teste-docente');
  await code.fill('codigo-de-teste');
  const request = page.waitForRequest('**/auth/register');
  await page.getByTestId('signup-submit').click();
  expect((await request).postDataJSON()).toMatchObject({ role: 'PROFESSOR', professorCode: 'codigo-de-teste' });
  await expect(page.locator('#mensagem-cadastro')).toContainText('Código de professor inválido');
});
