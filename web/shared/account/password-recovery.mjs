import { inicializarTema } from '../core/theme.js';

inicializarTema();

const requestForm = document.getElementById('solicitar-recuperacao');
const resetForm = document.getElementById('redefinir-senha');
const card = document.querySelector('.recuperacao-cartao');
const title = document.getElementById('titulo-recuperacao');
const description = document.getElementById('explicacao-recuperacao');
const message = document.getElementById('mensagem-recuperacao');
const restart = document.getElementById('solicitar-novo-link');
const confirmation = resetForm.elements.namedItem('passwordConfirmation');
let token = null;
let pendingRequest;

function feedback(text = '', state = '') {
  message.textContent = text;
  if (state) message.dataset.tipo = state;
  else delete message.dataset.tipo;
}

function showStage(stage, heading, intro = '') {
  card.dataset.etapa = stage;
  requestForm.hidden = stage !== 'solicitar';
  resetForm.hidden = stage !== 'redefinir';
  restart.hidden = stage === 'solicitar' || stage === 'concluida';
  restart.textContent = stage === 'enviada' ? 'Solicitar outro link' : 'Solicitar novo link';
  title.textContent = heading;
  description.textContent = intro;
  description.hidden = !intro;
  feedback();
  title.focus();
}

function setPasswordVisible(button, visible) {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', button.getAttribute('aria-label')
    .replace(/^(Mostrar|Ocultar)/, visible ? 'Ocultar' : 'Mostrar'));
}

const passwordButtons = resetForm.querySelectorAll('.recuperacao-olho');
passwordButtons.forEach(button => {
  button.addEventListener('click', () => setPasswordVisible(button, button.getAttribute('aria-pressed') !== 'true'));
});

function openResetFromLink() {
  const suppliedToken = new URLSearchParams(location.hash.slice(1)).get('token');
  if (suppliedToken === null) return;
  history.replaceState(null, '', location.pathname);
  pendingRequest?.abort();
  resetForm.reset();
  confirmation.removeAttribute('aria-invalid');
  confirmation.removeAttribute('aria-describedby');
  passwordButtons.forEach(button => setPasswordVisible(button, false));

  token = /^[A-Za-z0-9_-]{43}$/.test(suppliedToken) ? suppliedToken : null;
  if (token === null) {
    showStage('invalida', 'Link inválido', 'Solicite um novo link para redefinir a sua senha.');
    return;
  }
  showStage('redefinir', 'Redefinir senha', 'Escolha uma nova senha para acessar sua conta.');
}
openResetFromLink();
window.addEventListener('hashchange', openResetFromLink);

resetForm.addEventListener('input', () => {
  if (!confirmation.hasAttribute('aria-invalid')) return;
  confirmation.removeAttribute('aria-invalid');
  confirmation.removeAttribute('aria-describedby');
  feedback();
});

async function submit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const resetting = form === resetForm;
  const payload = Object.fromEntries(new FormData(form));
  if (resetting && payload.password !== payload.passwordConfirmation) {
    confirmation.setAttribute('aria-invalid', 'true');
    confirmation.setAttribute('aria-describedby', message.id);
    feedback('A confirmação não corresponde à nova senha.', 'erro');
    confirmation.focus();
    return;
  }
  if (resetting) {
    if (token === null) return;
    payload.token = token;
  } else {
    payload.email = payload.email.trim();
  }

  const controller = new AbortController();
  pendingRequest = controller;
  const buttonLabel = button.textContent;
  button.disabled = true;
  button.textContent = resetting ? 'Redefinindo…' : 'Enviando…';
  form.setAttribute('aria-busy', 'true');
  feedback();
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (controller.signal.aborted) return;
    if (!resetting && response.status === 503) {
      feedback('O envio do link de recuperação está temporariamente indisponível. Tente novamente mais tarde.', 'erro');
      return;
    }
    if (!response.ok || typeof data?.message !== 'string') {
      const error = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
      feedback(typeof error === 'string' && error ? error : 'Não foi possível concluir a solicitação.', 'erro');
      return;
    }
    form.reset();
    if (resetting) {
      token = null;
      try { localStorage.removeItem('sige_user'); } catch { /* storage may be disabled */ }
      showStage('concluida', 'Senha redefinida');
      feedback('Você já pode entrar com a nova senha.');
    } else {
      showStage('enviada', 'Confira seu e-mail');
      feedback(data.message);
    }
  } catch {
    if (!controller.signal.aborted) {
      feedback('Não foi possível concluir a solicitação. Verifique a conexão e tente novamente.', 'erro');
    }
  } finally {
    if (pendingRequest === controller) pendingRequest = undefined;
    button.disabled = false;
    button.textContent = buttonLabel;
    form.removeAttribute('aria-busy');
  }
}

requestForm.addEventListener('submit', submit);
resetForm.addEventListener('submit', submit);
