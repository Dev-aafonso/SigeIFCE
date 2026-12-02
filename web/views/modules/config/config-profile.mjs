import { carregarPerfil, salvarPerfil, voltarAoLogin } from '../../../shared/account/account.js';
import { getRoleLabel } from '../../../shared/core/access-control.mjs';
import { busyHandler } from '../../../shared/core/button-busy.mjs';

const FIELDS = ['name', 'email', 'enrollmentNumber', 'course', 'campus'];
const normalizarEmail = value => value.trim().toLowerCase();

export function prepararPerfil(root, signal) {
  const form = root.querySelector('#config-editar-perfil');
  const { email, currentPassword } = form.elements;
  const credentials = root.querySelector('#config-confirmar-email');
  const roleLabel = root.querySelector('#config-perfil-papel');
  const status = root.querySelector('#config-perfil-carregamento');
  const feedback = root.querySelector('#config-perfil-feedback');
  const retry = root.querySelector('#config-perfil-recarregar');
  const institutionStatus = root.querySelector('#config-perfil-status');
  let originalEmail = '';
  let loaded = false;
  let pending;

  function emailChanged() {
    return normalizarEmail(email.value) !== normalizarEmail(originalEmail);
  }

  function updateEmailConfirmation() {
    const changed = emailChanged();
    credentials.hidden = !changed;
    currentPassword.required = changed;
    if (!changed) currentPassword.value = '';
  }

  function update(profile) {
    for (const field of FIELDS) form.elements.namedItem(field).value = profile[field] ?? '';
    originalEmail = profile.email ?? '';
    roleLabel.textContent = getRoleLabel(profile.role);
    root.querySelector('#config-campus').textContent = profile.campus || 'Não informado';
    root.querySelector('#config-curso').textContent = profile.course || 'Não informado';
    root.querySelector('#config-matricula').textContent = profile.enrollmentNumber || 'Não informado';
    form.hidden = false;
    updateEmailConfirmation();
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
  email.addEventListener('input', updateEmailConfirmation);
  form.addEventListener('submit', busyHandler(async () => {
    const data = Object.fromEntries(FIELDS.map(key => [key, form.elements.namedItem(key).value]));
    const fieldset = [...form.querySelectorAll('input')];
    const changed = emailChanged();
    if (changed) data.currentPassword = currentPassword.value;
    for (const input of fieldset) input.readOnly = true;
    feedback.textContent = 'Salvando seus dados…';
    try {
      const profile = await salvarPerfil(data);
      if (changed) {
        feedback.textContent = 'E-mail atualizado. Entre novamente com o novo endereço.';
        voltarAoLogin();
        return;
      }
      if (signal.aborted) return;
      update(profile);
      document.dispatchEvent(new CustomEvent('sige:profile-updated', { detail: profile }));
      feedback.textContent = 'Dados do perfil atualizados.';
    } catch (error) {
      if (!signal.aborted) feedback.textContent = error.message || 'Não foi possível salvar seus dados.';
    } finally {
      for (const input of fieldset) input.readOnly = false;
      currentPassword.value = '';
    }
  }));
  return { load };
}
