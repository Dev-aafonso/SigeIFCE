import { formatarDataLocal } from './preferences.mjs';
import { listarNotificacoes, marcarNotificacoesLidas } from './notifications.mjs';

const LINKS = {
  'registration-created': ['registrations', '/inscricoes'],
  'registration-cancelled': ['registrations', '/inscricoes'],
  certificate: ['certificates', '/certificados'],
};

export function inicializarSino() {
  const button = document.getElementById('botao-notificacoes');
  const panel = document.getElementById('popover-notificacoes');
  const title = panel.querySelector('h2');
  const badge = document.getElementById('notificacoes-contador');
  const badgeCount = document.getElementById('notificacoes-quantidade');
  const badgeLabel = document.getElementById('notificacoes-leitura');
  const controls = panel.querySelector('#notificacoes-controles');
  const filter = panel.querySelector('#notificacoes-nao-lidas');
  const markAll = panel.querySelector('#notificacoes-marcar-todas');
  const status = panel.querySelector('#notificacoes-status');
  const retry = panel.querySelector('#notificacoes-atualizar');
  const signIn = panel.querySelector('#notificacoes-entrar');
  const list = panel.querySelector('#notificacoes-lista');
  const center = panel.querySelector('#notificacoes-todos');
  let session;
  let items = [];
  let loaded = false;
  let fetchedAt = 0;
  let pending;
  let mutationPending = false;

  function setBadge(unread) {
    badge.hidden = !unread;
    badgeCount.textContent = unread || '';
    badgeLabel.textContent = unread === 1 ? ' não lida' : ' não lidas';
  }

  function render() {
    const unread = items.filter(item => !item.read).length;
    setBadge(unread);
    if (panel.hidden) return;
    if (list.contains(document.activeElement) || (document.activeElement === markAll && !unread)) title.focus();
    const visible = filter.checked ? items.filter(item => !item.read) : items;
    controls.hidden = !items.length;
    center.hidden = !session;
    retry.hidden = signIn.hidden = true;
    markAll.disabled = !unread;
    status.textContent = visible.length
      ? unread === 1 ? '1 notificação não lida.' : `${unread} notificações não lidas.`
      : items.length ? 'Você está em dia com suas notificações.' : 'Você ainda não tem notificações.';

    const fragment = document.createDocumentFragment();
    for (const item of visible) {
      const row = document.createElement('li');
      const content = document.createElement('div');
      const type = item.key.split(':', 1)[0];
      const destination = Object.hasOwn(LINKS, type) ? LINKS[type] : null;
      const text = document.createElement(destination ? 'a' : 'p');
      if (destination) {
        [text.dataset.notificationModule, text.href] = destination;
      }
      text.textContent = item.message;
      const date = document.createElement('time');
      date.dateTime = item.date;
      date.textContent = formatarDataLocal(item.date);
      content.append(text, date);
      row.append(content);
      if (!item.read) {
        row.dataset.unread = 'true';
        const mark = document.createElement('button');
        mark.type = 'button';
        mark.className = 'notificacoes-acao';
        mark.textContent = 'Marcar como lida';
        mark.addEventListener('click', () => void markRead(mark, item.key));
        row.append(mark);
      }
      fragment.append(row);
    }
    list.replaceChildren(fragment);
  }

  function showError(error) {
    const needsLogin = !session || error?.status === 401 || error?.status === 403;
    if (needsLogin) {
      items = [];
      loaded = false;
      setBadge(0);
      center.hidden = controls.hidden = true;
      list.replaceChildren();
    }
    status.textContent = needsLogin ? 'Entre na sua conta para ver as notificações.' : error?.message || 'Não foi possível carregar os avisos.';
    signIn.hidden = !needsLogin;
    retry.hidden = needsLogin;
  }

  async function load({ replace = false } = {}) {
    if (!session || (!replace && (pending || (loaded && Date.now() - fetchedAt < 2000)))) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    if (!panel.hidden && !loaded) status.textContent = 'Carregando notificações…';
    list.setAttribute('aria-busy', 'true');
    try {
      const result = await listarNotificacoes(controller.signal);
      if (controller.signal.aborted) return;
      items = result;
      loaded = true;
      fetchedAt = Date.now();
      if (!panel.hidden && document.activeElement === retry) title.focus();
      render();
    } catch (error) {
      if (!controller.signal.aborted) showError(error);
    } finally {
      if (pending === controller) {
        pending = undefined;
        list.removeAttribute('aria-busy');
      }
    }
  }

  async function markRead(control, key) {
    if (mutationPending) return;
    mutationPending = true;
    control.setAttribute('aria-busy', 'true');
    try {
      await marcarNotificacoesLidas(key);
    } catch (error) {
      showError(error);
    } finally {
      mutationPending = false;
      control.removeAttribute('aria-busy');
    }
  }

  function close(restoreFocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus && !button.inert) button.focus();
  }

  button.addEventListener('click', () => {
    if (!panel.hidden) {
      close(true);
      return;
    }
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    title.focus();
    if (session === undefined) status.textContent = 'Verificando sua sessão…';
    else if (!session) showError();
    else {
      if (loaded) render();
      void load();
    }
  });
  panel.querySelector('#fechar-notificacoes').addEventListener('click', () => close(true));
  filter.addEventListener('change', render);
  markAll.addEventListener('click', () => void markRead(markAll));
  retry.addEventListener('click', () => void load({ replace: true }));
  panel.addEventListener('click', event => {
    const anchor = event.target.closest('a');
    if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const module = anchor.dataset.notificationModule ?? (anchor === center ? 'config' : null);
    if (!module) return;
    event.preventDefault();
    close();
    void window.navegarParaModulo(module, module === 'config' ? 'notificacoes' : null);
  });
  panel.addEventListener('focusout', event => {
    if (event.relatedTarget && !panel.contains(event.relatedTarget) && event.relatedTarget !== button) close();
  });
  document.addEventListener('click', event => {
    if (!panel.contains(event.target) && !button.contains(event.target)) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    close(true);
  });
  document.addEventListener('sige:notifications-changed', () => void load({ replace: true }));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void load();
  });
  document.addEventListener('sige:module-loaded', () => close());

  return {
    close,
    setSession(user) {
      pending?.abort();
      pending = undefined;
      session = user;
      items = [];
      loaded = false;
      setBadge(0);
      if (user) void load();
      else if (!panel.hidden) showError();
    },
  };
}
