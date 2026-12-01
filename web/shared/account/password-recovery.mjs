import { inicializarTema } from '../core/theme.js';

inicializarTema();

const requestForm = document.getElementById('solicitar-recuperacao');
const resetForm = document.getElementById('redefinir-senha');
const message = document.getElementById('mensagem-recuperacao');
let token = null;

function openResetFromLink() {
  const suppliedToken = new URLSearchParams(location.hash.slice(1)).get('token');
  if (suppliedToken === null) return;
  token = suppliedToken;
  history.replaceState(null, '', location.pathname);
  requestForm.hidden = true;
  resetForm.hidden = false;
  document.getElementById('titulo-recuperacao').textContent = 'Redefinir senha';
  document.getElementById('explicacao-recuperacao').textContent = 'Escolha e confirme a nova senha da sua conta.';
  document.getElementById('solicitar-novo-link').hidden = false;
}
openResetFromLink();
window.addEventListener('hashchange', openResetFromLink);

function feedback(text, state = '') {
  message.textContent = text;
  message.className = ['mensagem-login', state].filter(Boolean).join(' ');
}

async function submit(event, path, extra = {}) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const payload = { ...Object.fromEntries(new FormData(form)), ...extra };
  if (payload.password !== payload.passwordConfirmation) {
    feedback('A confirmação não corresponde à nova senha.', 'erro');
    return;
  }
  button.disabled = true;
  form.setAttribute('aria-busy', 'true');
  feedback('Aguarde...');
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      const error = Array.isArray(data.message) ? data.message.join(' ') : data.message;
      feedback(error || 'Não foi possível concluir a solicitação.', 'erro');
      return;
    }
    feedback(data.message, 'sucesso');
    form.reset();
    if (form === resetForm) {
      try { localStorage.removeItem('sige_user'); } catch { /* storage may be disabled */ }
      form.hidden = true;
      document.getElementById('solicitar-novo-link').hidden = true;
      document.getElementById('voltar-login').focus();
    }
  } catch {
    feedback('Não foi possível concluir a solicitação. Verifique a conexão e tente novamente.', 'erro');
  } finally {
    button.disabled = false;
    form.removeAttribute('aria-busy');
  }
}

requestForm.addEventListener('submit', event => submit(event, '/auth/forgot-password'));
resetForm.addEventListener('submit', event => submit(event, '/auth/reset-password', { token }));
