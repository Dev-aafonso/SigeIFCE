const widget = document.querySelector('[data-sige-vlibras]');
const button = widget?.querySelector('button');
const status = widget?.querySelector('[role="status"]');

function openWidget() {
  const officialButton = window.VLibrasWidget?.initBtn;
  if (!(officialButton instanceof HTMLElement)) return false;
  officialButton.style.backgroundColor = 'var(--sige-vlibras-verde)';
  officialButton.style.borderRadius = 'var(--sige-vlibras-raio)';
  status.textContent = 'VLibras carregado.';
  button.hidden = true;
  widget.classList.add('sige-vlibras-pronto');
  officialButton.focus();
  officialButton.click();
  return true;
}

button?.addEventListener('click', () => {
  if (openWidget()) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  status.textContent = 'Carregando o VLibras…';
  const script = document.createElement('script');
  script.src = 'https://vlibras.gov.br/app/vlibras-plugin.js';
  script.async = true;
  const failed = () => {
    script.remove();
    button.disabled = false;
    button.removeAttribute('aria-busy');
    status.textContent = 'VLibras indisponível. Tente novamente.';
  };
  script.addEventListener('error', failed, { once: true });
  script.addEventListener('load', async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (openWidget()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    failed();
  }, { once: true });
  document.head.append(script);
});
