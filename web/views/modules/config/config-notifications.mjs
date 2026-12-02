import { listarNotificacoes, marcarNotificacoesLidas } from '../../../shared/core/notifications.mjs';
import { formatarDataLocal } from '../../../shared/core/preferences.mjs';

export function prepararNotificacoes(root, signal) {
  const panel = root.querySelector('#config-notificacoes');
  const reading = panel.querySelector('#config-notificacoes-leitura');
  const category = panel.querySelector('#config-notificacoes-categoria');
  const refresh = panel.querySelector('#config-atualizar-notificacoes');
  const markAll = panel.querySelector('#config-ler-notificacoes');
  const status = panel.querySelector('#config-notificacoes-status');
  const list = panel.querySelector('#config-notificacoes-lista');
  let items = [];
  let pending;
  let busy = false;
  let active = false;

  function render() {
    const visible = items.filter(item => (reading.value !== 'unread' || !item.read)
      && (category.value === 'all' || item.key.startsWith(`${category.value}:`)));
    const unread = items.filter(item => !item.read).length;
    status.textContent = visible.length
      ? `${visible.length} aviso(s) exibido(s). ${unread} não lido(s) no total.`
      : items.length ? 'Nenhum aviso corresponde aos filtros.' : 'Nenhuma notificação por enquanto.';
    markAll.disabled = !unread;
    const fragment = document.createDocumentFragment();
    for (const item of visible) {
      const row = document.createElement('li');
      const content = document.createElement('div');
      const text = document.createElement('p');
      text.textContent = item.message;
      const date = document.createElement('time');
      date.dateTime = item.date;
      date.textContent = formatarDataLocal(item.date);
      content.append(text, date);
      row.append(content);
      if (!item.read) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'sige-config__action';
        button.textContent = 'Marcar como lido';
        button.addEventListener('click', () => void markRead(button, item.key));
        row.append(button);
        row.dataset.unread = 'true';
      }
      fragment.append(row);
    }
    list.replaceChildren(fragment);
  }

  async function load() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    status.textContent = 'Carregando avisos…';
    list.setAttribute('aria-busy', 'true');
    try {
      const result = await listarNotificacoes(controller.signal);
      if (controller.signal.aborted) return;
      items = result;
      if (list.contains(document.activeElement)) refresh.focus();
      render();
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message || 'Não foi possível carregar os avisos.';
    } finally {
      if (pending === controller) {
        pending = undefined;
        list.removeAttribute('aria-busy');
      }
    }
  }

  async function markRead(button, key) {
    if (busy) return;
    busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await marcarNotificacoesLidas(key);
      if (active && (document.activeElement === button || list.contains(document.activeElement))) refresh.focus();
    } catch (error) {
      if (active) status.textContent = error.message;
    } finally {
      button.removeAttribute('aria-busy');
      busy = false;
    }
  }

  reading.addEventListener('change', render);
  category.addEventListener('change', render);
  refresh.addEventListener('click', () => void load());
  markAll.addEventListener('click', () => void markRead(markAll));
  document.addEventListener('sige:notifications-changed', () => {
    if (active && !signal.aborted) void load();
  }, { signal });
  function close() {
    active = false;
    pending?.abort();
  }
  signal.addEventListener('abort', close, { once: true });
  return { open: () => { if (!active) { active = true; void load(); } }, close };
}
