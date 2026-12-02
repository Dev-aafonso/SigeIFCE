import { abrirEdicaoConta, encerrarSessoes } from '../../../shared/account/account.js';
import { normalizeRole } from '../../../shared/core/access-control.mjs';
import { withButtonBusy } from '../../../shared/core/button-busy.mjs';
import { obterSessao } from '../../../shared/core/session.mjs';
import { definirPreferenciaTema, obterPreferenciaTema } from '../../../shared/core/theme.js';
import {
  GENERAL_DEFAULTS, APPEARANCE_DEFAULTS, lerPreferencias, salvarPreferencias, formatarDataLocal, aplicarAparencia,
} from '../../../shared/core/preferences.mjs';
import { prepararAuditoria } from './config-audit.mjs';
import { prepararNotificacoes } from './config-notifications.mjs';

function prepararGeral(root) {
  const form = root.querySelector('#config-preferencias-gerais');
  const { fuso, formato } = form.elements;
  const status = form.querySelector('[role="status"]');
  const example = form.querySelector('output');
  const selected = () => ({ fuso: fuso.value, formato: formato.value });
  const preview = () => {
    example.value = formatarDataLocal(new Date(), { preferences: selected() });
  };
  const restore = prefs => {
    fuso.value = prefs.fuso;
    formato.value = prefs.formato;
    if (fuso.selectedIndex < 0) fuso.value = GENERAL_DEFAULTS.fuso;
    if (formato.selectedIndex < 0) formato.value = GENERAL_DEFAULTS.formato;
    preview();
  };
  const save = text => {
    const saved = salvarPreferencias('geral', selected());
    status.textContent = saved ? text : 'Alteração aplicada até você sair desta página.';
  };
  restore(lerPreferencias('geral', GENERAL_DEFAULTS));
  form.addEventListener('change', () => {
    preview();
    status.textContent = 'Salve para aplicar sua escolha.';
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    save('Preferências salvas neste navegador.');
  });
  root.querySelector('#config-restaurar-geral').addEventListener('click', () => {
    restore(GENERAL_DEFAULTS);
    save('Padrões restaurados.');
  });
}

function prepararAparencia(root, signal) {
  const themes = [...root.querySelectorAll('input[name="sige-config-theme"]')];
  const size = root.querySelector('#config-tamanho-texto');
  const motion = root.querySelector('#config-reduzir-movimento');
  const status = root.querySelector('#sige-config-feedback');
  const setTheme = () => {
    for (const input of themes) input.checked = input.value === obterPreferenciaTema();
  };
  const setFields = prefs => {
    size.value = prefs.tamanho === 'ampliado' ? 'ampliado' : 'padrao';
    motion.checked = prefs.reduzirMovimento === true;
  };
  const save = () => {
    const prefs = { tamanho: size.value, reduzirMovimento: motion.checked };
    aplicarAparencia(prefs);
    return salvarPreferencias('aparencia', prefs);
  };
  const feedback = (saved, success = 'Aparência salva neste navegador.') => {
    status.textContent = saved ? success : 'Aparência aplicada até você sair desta página.';
  };
  setTheme();
  setFields(lerPreferencias('aparencia', APPEARANCE_DEFAULTS));
  for (const input of themes) {
    input.addEventListener('change', () => { if (input.checked) feedback(definirPreferenciaTema(input.value)); });
  }
  size.addEventListener('change', () => feedback(save()));
  motion.addEventListener('change', () => feedback(save()));
  root.querySelector('#config-restaurar-aparencia').addEventListener('click', () => {
    const themeSaved = definirPreferenciaTema('auto');
    setFields(APPEARANCE_DEFAULTS);
    feedback(save() && themeSaved, 'Aparência padrão restaurada.');
  });
  document.addEventListener('sige:theme-changed', setTheme, { signal });
}

function prepararConta(root, signal) {
  const reference = root.querySelector('#config-referencia-instituicao');
  const referenceStatus = reference.querySelector('[role="status"]');
  const storedReference = lerPreferencias('instituicao');
  const { nome, campus } = reference.elements;
  if (typeof storedReference.nome === 'string') nome.value = storedReference.nome;
  if (typeof storedReference.campus === 'string') campus.value = storedReference.campus;
  reference.addEventListener('submit', event => {
    event.preventDefault();
    const saved = salvarPreferencias('instituicao', { nome: nome.value.trim(), campus: campus.value.trim() });
    referenceStatus.textContent = saved ? 'Referência salva neste navegador.' : 'Não foi possível salvar neste navegador.';
  });
  const editProfile = root.querySelector('[data-config-account="profile"]');
  const profileStatus = root.querySelector('#config-perfil-status');
  const fields = {
    campus: root.querySelector('#config-campus'),
    course: root.querySelector('#config-curso'),
    enrollmentNumber: root.querySelector('#config-matricula'),
  };
  const logout = root.querySelector('#config-encerrar-sessoes');
  const dialog = root.querySelector('#config-dialogo-sessoes');
  const cancel = dialog.querySelector('[data-config-cancel-logout]');
  const confirm = dialog.querySelector('[data-config-confirm-logout]');
  const logoutStatus = dialog.querySelector('#config-seguranca-feedback');
  let carregado = false;
  let carregando = false;

  function mostrarPerfil(profile) {
    for (const [key, field] of Object.entries(fields)) field.textContent = profile[key] || 'Não informado';
    profileStatus.textContent = '';
    carregado = true;
  }
  document.addEventListener('sige:profile-updated', event => mostrarPerfil(event.detail), { signal });
  for (const button of root.querySelectorAll('[data-config-account]')) {
    button.addEventListener('click', () => abrirEdicaoConta(button.dataset.configAccount));
  }
  logout.addEventListener('click', () => {
    logoutStatus.textContent = '';
    dialog.showModal();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (confirm.getAttribute('aria-busy') === 'true') event.preventDefault();
  });
  confirm.addEventListener('click', () => withButtonBusy(confirm, async () => {
    cancel.disabled = true;
    logoutStatus.textContent = 'Encerrando sessões…';
    try {
      await encerrarSessoes();
    } catch {
      logoutStatus.textContent = 'Não foi possível encerrar suas sessões. Tente novamente.';
      cancel.disabled = false;
    }
  }));

  return {
    async load(user) {
      if (!user || carregado || carregando) return;
      carregando = true;
      profileStatus.textContent = 'Carregando dados do perfil…';
      try {
        const response = await fetch('/users/me', { credentials: 'same-origin', cache: 'no-store', signal });
        if (!response.ok) throw new Error();
        const profile = await response.json();
        if (!signal.aborted && !carregado) mostrarPerfil(profile);
      } catch {
        if (!signal.aborted) profileStatus.textContent = 'Não foi possível carregar seu perfil. Abra a edição ou volte a esta seção para tentar novamente.';
      } finally {
        carregando = false;
      }
    },
    showSession(user) {
      editProfile.hidden = !user;
      for (const section of root.querySelectorAll('[data-config-session]')) section.hidden = !user;
      for (const status of root.querySelectorAll('[data-config-login]')) {
        status.hidden = Boolean(user);
        if (!user) {
          const link = document.createElement('a');
          link.href = '/entrar';
          link.textContent = 'Entre na sua conta';
          status.replaceChildren(link, ' para acessar este recurso.');
        }
      }
      if (!user) profileStatus.textContent = 'Entre na sua conta para consultar seu vínculo.';
    },
  };
}

window.inicializarModuloConfig = () => {
  const root = document.querySelector('#area-conteudo .sige-config');
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = 'true';
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const tabList = root.querySelector('[role="tablist"]');
  const tabs = [...tabList.querySelectorAll('[role="tab"]')];
  const auditTab = root.querySelector('#aba-config-auditoria');
  let session;

  prepararGeral(root);
  prepararAparencia(root, signal);
  const account = prepararConta(root, signal);
  const notifications = prepararNotificacoes(root, signal);
  const audit = prepararAuditoria(root, signal, () => {
    auditTab.hidden = true;
    if (auditTab.getAttribute('aria-selected') === 'true') selectTab(tabs[0], true);
  });

  function loadActive(tab) {
    if (!session) return;
    if (tab === auditTab && normalizeRole(session.role) === 'ADMIN') audit.open();
    if (tab.id === 'aba-config-notificacoes') notifications.open();
    else notifications.close();
    if (tab.id === 'aba-config-instituicao') void account.load(session);
  }

  function selectTab(selected, moveFocus = false) {
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      root.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !active;
    }
    if (moveFocus) selected.focus();
    loadActive(selected);
  }

  tabList.addEventListener('click', event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab && !tab.hidden) selectTab(tab);
  });
  const compact = matchMedia('(max-width: 820px)');
  function announceOrientation() {
    tabList.setAttribute('aria-orientation', compact.matches ? 'horizontal' : 'vertical');
  }
  announceOrientation();
  compact.addEventListener('change', announceOrientation, { signal });
  tabList.addEventListener('keydown', event => {
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const visible = tabs.filter(candidate => !candidate.hidden);
    const index = visible.indexOf(tab);
    const later = compact.matches ? 'ArrowRight' : 'ArrowDown';
    const earlier = compact.matches ? 'ArrowLeft' : 'ArrowUp';
    let next;
    if (event.key === 'Home') next = visible[0];
    else if (event.key === 'End') next = visible.at(-1);
    else if (event.key === later) next = visible[(index + 1) % visible.length];
    else if (event.key === earlier) next = visible[(index - 1 + visible.length) % visible.length];
    else return;
    event.preventDefault();
    selectTab(next, true);
  });

  void obterSessao().then(user => {
    if (signal.aborted) return;
    session = user;
    auditTab.hidden = normalizeRole(user?.role) !== 'ADMIN';
    account.showSession(user);
    loadActive(tabList.querySelector('[aria-selected="true"]'));
  });
  const observer = new MutationObserver(() => {
    if (root.isConnected) return;
    lifecycle.abort();
    observer.disconnect();
  });
  observer.observe(document.getElementById('area-conteudo'), { childList: true });
};
