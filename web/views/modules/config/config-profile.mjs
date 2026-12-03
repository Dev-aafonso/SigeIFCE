import { carregarPerfil, salvarPerfil, solicitarTrocaEmail } from '../../../shared/account/account.js';
import { getRoleLabel } from '../../../shared/core/access-control.mjs';
import { busyHandler } from '../../../shared/core/button-busy.mjs';

const FIELDS = ['name', 'email', 'enrollmentNumber', 'course', 'campus'];

export function prepararPerfil(root, signal) {
  const form = root.querySelector('#config-editar-perfil');
  const changeEmail = root.querySelector('#config-troca-email');
  const emailForm = root.querySelector('#config-solicitar-email');
  const emailFeedback = root.querySelector('#config-email-feedback');
  const roleLabel = root.querySelector('#config-perfil-papel');
  const identity = root.querySelector('#config-perfil-identidade');
  const name = root.querySelector('#config-perfil-nome');
  const avatar = root.querySelector('#config-perfil-avatar');
  const status = root.querySelector('#config-perfil-carregamento');
  const feedback = root.querySelector('#config-perfil-feedback');
  const retry = root.querySelector('#config-perfil-recarregar');
  const institutionStatus = root.querySelector('#config-perfil-status');
  let loaded = false;
  let pending;

  function update(profile) {
    for (const field of FIELDS) form.elements.namedItem(field).value = profile[field] ?? '';
    name.textContent = profile.name?.trim() || 'Minha conta';
    avatar.textContent = name.textContent.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
    roleLabel.textContent = getRoleLabel(profile.role);
    identity.hidden = false;
    root.querySelector('#config-campus').textContent = profile.campus || 'Não informado';
    root.querySelector('#config-curso').textContent = profile.course || 'Não informado';
    root.querySelector('#config-matricula').textContent = profile.enrollmentNumber || 'Não informado';
    form.hidden = false;
    changeEmail.hidden = false;
    loaded = true;
  }

  function load() {
    if (loaded || pending) return pending;
    status.textContent = institutionStatus.textContent = 'Carregando dados do perfil…';
    retry.hidden = true;
    pending = carregarPerfil(signal)
      .then(profile => {
        if (signal.aborted) return;
        update(profile);
        status.textContent = institutionStatus.textContent = '';
      })
      .catch(() => {
        if (signal.aborted) return;
        status.textContent = 'Não foi possível carregar seu perfil.';
        institutionStatus.textContent = 'Não foi possível carregar seu vínculo. Abra Perfil para tentar novamente.';
        retry.hidden = false;
      })
      .finally(() => { pending = undefined; });
    return pending;
  }

  retry.addEventListener('click', () => void load());
  form.addEventListener('submit', busyHandler(async () => {
    const data = Object.fromEntries(FIELDS.map(key => [key, form.elements.namedItem(key).value]));
    const fieldset = [...form.querySelectorAll('input:not([readonly])')];
    for (const input of fieldset) input.readOnly = true;
    feedback.textContent = 'Salvando seus dados…';
    try {
      const profile = await salvarPerfil(data);
      if (signal.aborted) return;
      update(profile);
      document.dispatchEvent(new CustomEvent('sige:profile-updated', { detail: profile }));
      feedback.textContent = 'Dados do perfil atualizados.';
    } catch (error) {
      if (!signal.aborted) feedback.textContent = error.message || 'Não foi possível salvar seus dados.';
    } finally {
      for (const input of fieldset) input.readOnly = false;
    }
  }));
  emailForm.addEventListener('submit', busyHandler(async () => {
    const { newEmail, currentPassword } = emailForm.elements;
    delete emailFeedback.dataset.state;
    emailFeedback.textContent = 'Solicitando o link…';
    try {
      const result = await solicitarTrocaEmail({ newEmail: newEmail.value.trim(), currentPassword: currentPassword.value });
      emailFeedback.textContent = result.message;
    } catch (error) {
      emailFeedback.dataset.state = 'error';
      emailFeedback.textContent = error.status === 503
        ? 'O envio do link está temporariamente indisponível.'
        : error.message || 'Não foi possível solicitar a alteração.';
    } finally {
      currentPassword.value = '';
    }
  }));
  return { load };
}
