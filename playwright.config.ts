import { defineConfig } from '@playwright/test';

const qaDatabase = process.env.SIGE_E2E_DATABASE_URL;
if (qaDatabase) {
  const url = new URL(qaDatabase);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !/^\/sige_(?:e2e|qa)_[a-z0-9_]+$/i.test(url.pathname)) {
    throw new Error('Os testes de navegador exigem um banco PostgreSQL local exclusivo de QA.');
  }
}
const port = qaDatabase ? 55440 : 3000;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  outputDir: 'test-results',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.SIGE_E2E_BROWSER_CHANNEL || undefined,
    headless: true,
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  // Inicia a aplicacao caso nao exista um servidor local. Reutiliza a instancia
  // ja iniciada durante o desenvolvimento, mas cria uma instancia nova no CI.
  webServer: {
    command: qaDatabase ? 'node dist/src/main.js' : 'npm run start:dev',
    url: baseURL,
    reuseExistingServer: !qaDatabase && !process.env.CI,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    ...(qaDatabase ? { env: {
      PORT: String(port),
      DATABASE_URL: qaDatabase,
      DATABASE_URL_UNPOOLED: qaDatabase,
      DOTENV_CONFIG_PATH: '__sige_e2e_no_dotenv__.missing',
      MOCK_MODE: 'false',
      NODE_ENV: 'test',
      COOKIE_SECURE: 'false',
      JWT_SECRET: 'isolated-browser-test-only-secret-32-characters',
    } } : {}),
  },
});
