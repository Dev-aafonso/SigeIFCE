import type { Page } from '@playwright/test';

// UI tests mock /auth/me. Serve the shell on document requests while the
// separate HTTP tests exercise cookie enforcement on real private routes.
export async function serveShellForSimulatedSession(page: Page) {
  await page.route(url => /^\/(?:configuracoes(?:\/[a-z]+)?|inscricoes|usuarios)$/.test(url.pathname), async route => {
    if (!route.request().isNavigationRequest()) return route.continue();
    const shell = await page.request.get(new URL('/', route.request().url()).href);
    await route.fulfill({ response: shell });
  });
}
