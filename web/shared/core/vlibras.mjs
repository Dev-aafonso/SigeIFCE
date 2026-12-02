const widget = document.querySelector('[data-sige-vlibras]');
const button = widget?.querySelector('button');
const status = widget?.querySelector('[role="status"]');
const loadTimeoutMs = 15_000;

function widgetButton() {
  const official = window.VLibrasWidget?.initBtn;
  return official instanceof HTMLElement && official.isConnected ? official : null;
}

async function waitFor(find, failed = () => false) {
  const deadline = performance.now() + loadTimeoutMs;
  while (!failed() && performance.now() < deadline) {
    const result = find();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return null;
}

async function loadButton() {
  const existing = widgetButton();
  if (existing) return existing;

  const script = document.createElement('script');
  script.src = 'https://vlibras.gov.br/app/vlibras-plugin.js';
  script.async = true;
  let failed = false;
  script.addEventListener('error', () => { failed = true; }, { once: true });
  document.head.append(script);
  const official = await waitFor(widgetButton, () => failed);
  if (!official) script.remove();
  return official;
}

button?.addEventListener('click', async () => {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  status.textContent = 'Carregando o VLibras…';

  try {
    const official = await loadButton();
    if (!official) throw new Error();
    official.style.backgroundColor = 'var(--sige-vlibras-verde)';
    official.style.borderRadius = 'var(--sige-vlibras-raio)';
    official.focus({ preventScroll: true });
    official.click();

    const panel = await waitFor(() => document.querySelector('#vlibras-app-root[data-active="true"]'));
    if (!panel) throw new Error();
    status.textContent = 'Painel do VLibras aberto.';
    button.hidden = true;
    widget.classList.add('sige-vlibras-pronto');
  } catch {
    status.textContent = 'Não foi possível abrir o VLibras. Tente novamente.';
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
});
