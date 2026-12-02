import { inicializarTema } from '../core/theme.js';
import { confirmarTrocaEmail } from './account.js';

inicializarTema();
const form = document.getElementById('form-confirmar-email');
const title = document.getElementById('titulo-confirmacao');
const description = document.getElementById('explicacao-confirmacao');
const feedback = document.getElementById('mensagem-confirmacao');
const button = form.querySelector('button');
let token = new URLSearchParams(location.hash.slice(1)).get('token');
if (location.hash) history.replaceState(null, '', location.pathname);
if (/^[A-Za-z0-9_-]{43}$/.test(token || '')) {
  form.hidden = false;
} else {
  token = null;
  description.textContent = 'Solicite um novo link em Configurações → Perfil.';
  feedback.textContent = 'Link inválido ou ausente.';
  feedback.dataset.tipo = 'erro';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!token || button.disabled) return;
  button.disabled = true;
  form.setAttribute('aria-busy', 'true');
  delete feedback.dataset.tipo;
  feedback.textContent = 'Confirmando…';
  try {
    const result = await confirmarTrocaEmail(token);
    token = null;
    form.hidden = true;
    title.textContent = 'E-mail confirmado';
    description.hidden = true;
    feedback.textContent = result.message;
    title.focus();
  } catch (error) {
    feedback.textContent = error.message || 'Não foi possível confirmar. Tente novamente.';
    feedback.dataset.tipo = 'erro';
    if (error.status === 400 || error.status === 409) {
      token = null;
      form.hidden = true;
      description.textContent = 'Solicite um novo link em Configurações → Perfil.';
      title.focus();
    }
  } finally {
    form.removeAttribute('aria-busy');
    button.disabled = false;
  }
});
