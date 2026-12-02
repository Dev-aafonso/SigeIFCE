import { busyHandler } from '../../../shared/core/button-busy.mjs';
import { avisarMudancaNotificacoes } from '../../../shared/core/notifications.mjs';
import { bindEventLookup, bindEventSuggestionDismissal, renderEventSuggestions } from '../../../shared/core/event-suggestions.mjs';
import {
  canCancelRegistration, historyParameters, registrationCsv,
} from '../../../shared/core/registration-history.mjs';

(() => {
  const $ = (id) => document.getElementById(id);
  const text = (id, value) => { const element = $(id); if (element) element.textContent = String(value ?? ''); };
  const formatDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };
  const notify = (value, type = '') => {
    const element = $('mensagem-inscricoes');
    if (!element) return;
    element.textContent = String(value);
    element.dataset.tipo = type;
  };

  let root = null;
  let page = 1;
  let activeFilter = 'ALL';
  let history = [];
  let actions = [];
  let historySequence = 0;
  let historyRequest;
  let selectorSequence = 0;
  let selected = new Set();
  let fullActionIds = new Set();
  let queuedActionIds = new Set();
  let pendingCancel = null;
  let pendingWaitlistAction = null;
  let waitlistPage = 1;
  let waitlistSequence = 0;
  let submitting = false;

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      ...options,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message || data.error || `Não foi possível concluir a operação (HTTP ${response.status}).`;
      const error = new Error(Array.isArray(message) ? message.join(' ') : message);
      error.code = typeof data.code === 'string' ? data.code : '';
      throw error;
    }
    return data;
  }

  function createCell(row, content) {
    const cell = document.createElement('td');
    if (content instanceof Node) cell.append(content);
    else cell.textContent = String(content ?? '—');
    row.append(cell);
    return cell;
  }

  function setBusy(busy) {
    if (root) root.setAttribute('aria-busy', String(busy));
    const refresh = root?.querySelector('[data-inscricao-action="refresh"]');
    if (refresh) refresh.disabled = busy;
  }

  const waitlistStatus = {
    WAITING: 'Aguardando vaga', PROMOTED: 'Inscrição confirmada',
    CANCELLED: 'Solicitação cancelada', SKIPPED: 'Não elegível',
  };

  function renderWaitlist(payload) {
    const entries = Array.isArray(payload?.data) ? payload.data : [];
    const table = $('lista-minha-lista-espera');
    if (!table) return;
    table.replaceChildren();
    for (const entry of entries) {
      const row = document.createElement('tr');
      createCell(row, entry.action?.event?.title);
      createCell(row, entry.action?.title);
      createCell(row, entry.status === 'WAITING' && Number.isInteger(entry.position) ? `${entry.position}º` : '—');
      const status = waitlistStatus[entry.status] || '—';
      createCell(row, entry.reason ? `${status}. ${entry.reason}` : status);
      const controls = document.createElement('div'); controls.className = 'sige-inscricao-controles';
      if (entry.status === 'WAITING') {
        const leave = document.createElement('button');
        leave.type = 'button'; leave.className = 'botao-inscricao botao-inscricao-secundario';
        leave.textContent = 'Sair da lista';
        leave.addEventListener('click', busyHandler(async () => {
          leave.disabled = true;
          try {
            await api(`/registrations/actions/${encodeURIComponent(entry.actionId)}/waitlist`, { method: 'DELETE' });
            queuedActionIds.delete(entry.actionId);
            notify('Solicitação removida da lista de espera.', 'sucesso');
            await loadWaitlist(waitlistPage);
            root?.querySelector('[data-inscricao-action="refresh-waitlist"]')?.focus();
          } catch (error) { notify(error.message, 'erro'); }
          finally { if (leave.isConnected) leave.disabled = false; }
        }));
        controls.append(leave);
      }
      createCell(row, controls);
      table.append(row);
    }
    const empty = $('estado-lista-espera');
    if (empty) {
      empty.hidden = entries.length > 0;
      empty.textContent = entries.length ? '' : 'Você não possui solicitações na lista de espera.';
    }
    waitlistPage = payload.page || 1;
    const pages = Math.min(payload.pages || 1, 10000);
    text('pagina-lista-espera', `Página ${waitlistPage} de ${pages}`);
    $('lista-espera-anterior').disabled = waitlistPage <= 1;
    $('lista-espera-proxima').disabled = waitlistPage >= pages;
  }

  async function loadWaitlist(targetPage = waitlistPage) {
    if (!root) return;
    const currentRoot = root;
    const request = ++waitlistSequence;
    try {
      const result = await api(`/registrations/waitlist/me?limit=20&page=${targetPage}`, { cache: 'no-store' });
      if (currentRoot.isConnected && request === waitlistSequence) renderWaitlist(result);
    } catch {
      if (!currentRoot.isConnected || request !== waitlistSequence) return;
      const state = $('estado-lista-espera');
      if (state) { state.hidden = false; state.textContent = 'Não foi possível carregar sua lista de espera.'; }
    }
  }

  function openWaitlist(action) {
    if (!action) return;
    pendingWaitlistAction = action;
    text('descricao-lista-espera', `A ação “${action.title || 'selecionada'}” está lotada. Ao entrar na lista, sua posição será definida pela ordem de solicitação.`);
    text('mensagem-lista-espera', '');
    $('dialog-lista-espera')?.showModal();
  }

  async function submitWaitlist(event) {
    event.preventDefault();
    if (submitting) return;
    if (event.submitter?.value !== 'confirm') { pendingWaitlistAction = null; $('dialog-lista-espera')?.close(); return; }
    if (!pendingWaitlistAction) return;
    submitting = true;
    const button = root?.querySelector('[data-testid="confirm-waitlist"]');
    if (button) button.disabled = true;
    try {
      const actionId = pendingWaitlistAction.id;
      const entry = await api(`/registrations/actions/${encodeURIComponent(actionId)}/waitlist`, { method: 'POST' });
      $('dialog-lista-espera')?.close();
      pendingWaitlistAction = null;
      queuedActionIds.add(actionId);
      const message = entry.status === 'PROMOTED'
        ? 'Uma vaga foi liberada e sua inscrição foi confirmada.'
        : `Você entrou na lista de espera${Number.isInteger(entry.position) ? ` na posição ${entry.position}` : ''}.`;
      notify(message, 'sucesso');
      text('mensagem-seletor-acoes', message);
      renderActions();
      $('busca-evento-inscricao')?.focus();
      await loadWaitlist(1);
      if (entry.status === 'PROMOTED') await loadHistory();
    } catch (error) { text('mensagem-lista-espera', error.message); }
    finally { submitting = false; if (button?.isConnected) button.disabled = false; }
  }

  function renderHistory(payload) {
    history = Array.isArray(payload.data) ? payload.data : [];
    const summary = payload.summary || {};
    text('total-inscricoes-ativas', summary.active ?? 0);
    text('total-inscricoes-canceladas', summary.cancelled ?? 0);
    text('total-inscricoes', summary.total ?? 0);
    text('contador-todas', summary.total ?? 0);
    text('contador-ativas', summary.active ?? 0);
    text('contador-canceladas', summary.cancelled ?? 0);

    const select = $('filtro-evento-inscricoes');
    if (select) {
      const previous = select.value;
      select.replaceChildren(new Option('Todos os eventos', ''));
      (payload.events || []).forEach((event) => select.add(new Option(event.title, event.id)));
      select.value = [...select.options].some((option) => option.value === previous) ? previous : '';
    }

    const table = $('lista-minhas-inscricoes');
    if (!table) return;
    table.replaceChildren();
    for (const registration of history) {
      const row = document.createElement('tr');
      createCell(row, registration.action?.event?.title);
      createCell(row, registration.action?.title);
      createCell(row, formatDate(registration.createdAt));
      createCell(row, registration.status === 'ACTIVE' ? 'Ativa' : 'Cancelada');
      const controls = document.createElement('div');
      controls.className = 'sige-inscricao-controles';
      const details = document.createElement('button');
      details.type = 'button'; details.className = 'botao-inscricao botao-inscricao-secundario';
      details.textContent = 'Detalhes';
      details.addEventListener('click', () => showDetails(registration));
      controls.append(details);
      if (registration.status === 'ACTIVE') {
        const cancel = document.createElement('button');
        cancel.type = 'button'; cancel.className = 'botao-inscricao botao-inscricao-secundario';
        cancel.textContent = 'Cancelar';
        cancel.disabled = !canCancelRegistration(registration);
        if (cancel.disabled) {
          cancel.title = 'Cancelamento indisponível: prazo inferior a 24h, presença/certificado emitido ou ação encerrada.';
          cancel.setAttribute('aria-label', 'Cancelamento indisponível para esta inscrição');
        }
        cancel.addEventListener('click', () => openCancellation(registration));
        controls.append(cancel);
      }
      createCell(row, controls);
      table.append(row);
    }
    const empty = $('estado-inscricoes');
    if (empty) {
      empty.hidden = history.length > 0;
      empty.textContent = history.length ? '' : 'Nenhuma inscrição encontrada para os filtros selecionados.';
    }
    const total = Number(payload.total) || 0;
    const pages = Math.max(1, Number(payload.pages) || 1);
    text('contagem-historico-inscricoes', `${total} inscrição(ões) encontrada(s). Página ${payload.page || 1} de ${pages}.`);
    const pagination = $('paginacao-inscricoes');
    if (pagination) {
      pagination.replaceChildren();
      for (const [label, target, disabled] of [
        ['Anterior', page - 1, page <= 1],
        ['Próxima', page + 1, page >= pages],
      ]) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = label; button.disabled = disabled;
        button.className = 'botao-inscricao botao-inscricao-secundario';
        button.addEventListener('click', busyHandler(() => { page = target; return loadHistory(); }));
        pagination.append(button);
      }
    }
  }

  async function loadHistory() {
    if (!root) return;
    const currentRoot = root;
    const sequence = ++historySequence;
    historyRequest?.abort();
    historyRequest = new AbortController();
    setBusy(true);
    const filter = $('filtro-status-inscricoes')?.value || (activeFilter === 'ALL' ? '' : activeFilter);
    const query = historyParameters({
      page, limit: 10, search: $('busca-inscricoes')?.value ?? '',
      status: filter, eventId: $('filtro-evento-inscricoes')?.value ?? '',
    });
    try {
      const payload = await api(`/registrations/me?${query}`, { signal: historyRequest.signal });
      if (sequence !== historySequence || !currentRoot.isConnected) return;
      renderHistory(payload);
      const menu = $('sugestoes-inscricoes');
      if ($('busca-inscricoes').value.trim()) {
        renderEventSuggestions(menu, history.map(registration => ({
          title: registration.action?.event?.title,
          label: registration.action?.title,
          startDate: registration.action?.startDate,
          registration,
        })), item => { $('busca-inscricoes').focus(); showDetails(item.registration); }, 'Nenhuma inscrição encontrada.');
      } else menu.hidden = true;
      if ($('mensagem-inscricoes')?.dataset.tipo !== 'sucesso') notify('');
    } catch (error) {
      if (sequence !== historySequence || !currentRoot.isConnected) return;
      const table = $('lista-minhas-inscricoes');
      if (table) table.replaceChildren();
      const empty = $('estado-inscricoes');
      if (empty) { empty.hidden = false; empty.textContent = 'Não foi possível carregar suas inscrições.'; }
      renderEventSuggestions($('sugestoes-inscricoes'), [], null, error.message);
      text('contagem-historico-inscricoes', 'Falha na consulta.');
      notify(error.message, 'erro');
    } finally {
      if (sequence === historySequence && currentRoot.isConnected) setBusy(false);
    }
  }

  function showDetails(registration) {
    const list = $('lista-detalhes-inscricao');
    if (!list) return;
    list.replaceChildren();
    text('titulo-detalhes-inscricao', registration.action?.event?.title || 'Detalhes da inscrição');
    for (const [label, value] of [
      ['Atividade', registration.action?.title],
      ['Início', formatDate(registration.action?.startDate)],
      ['Fim', formatDate(registration.action?.endDate)],
      ['Local', registration.action?.location],
      ['Inscrição', formatDate(registration.createdAt)],
      ['Status', registration.status === 'ACTIVE' ? 'Ativa' : 'Cancelada'],
      ['Presença', registration.presence ? 'Registrada' : 'Não registrada'],
    ]) {
      const term = document.createElement('dt'); term.textContent = label;
      const description = document.createElement('dd'); description.textContent = value || '—';
      const field = document.createElement('div');
      field.append(term, description);
      list.append(field);
    }
    $('dialog-detalhes-inscricao')?.showModal();
  }

  function openCancellation(registration) {
    if (!canCancelRegistration(registration)) return;
    pendingCancel = registration;
    text('mensagem-cancelamento-inscricao', '');
    text('descricao-cancelar-inscricao', `Você vai cancelar a participação em “${registration.action?.title}”, do evento “${registration.action?.event?.title}”. A vaga ficará disponível para outra pessoa.`);
    $('dialog-cancelar-inscricao')?.showModal();
  }

  async function submitCancellation(event) {
    event.preventDefault();
    if (submitting) return;
    const action = event.submitter?.value;
    if (action !== 'confirm') { pendingCancel = null; $('dialog-cancelar-inscricao')?.close(); return; }
    if (!pendingCancel || submitting) return;
    const registration = pendingCancel;
    if (!canCancelRegistration(registration)) {
      text('mensagem-cancelamento-inscricao', 'Prazo de cancelamento encerrado.');
      return;
    }
    submitting = true;
    const button = root?.querySelector('[data-testid="confirm-cancellation"]');
    if (button) button.disabled = true;
    try {
      await api(`/registrations/actions/${encodeURIComponent(registration.actionId)}`, { method: 'DELETE' });
      avisarMudancaNotificacoes();
      $('dialog-cancelar-inscricao')?.close(); pendingCancel = null;
      notify('Inscrição cancelada com sucesso.', 'sucesso');
      await loadHistory();
    } catch (error) {
      text('mensagem-cancelamento-inscricao', error.message);
    } finally {
      submitting = false;
      if (button?.isConnected) button.disabled = false;
    }
  }

  function renderActions() {
    const container = $('lista-acoes-seletor');
    if (!container) return;
    container.replaceChildren();
    for (const action of actions) {
      if (fullActionIds.has(action.id)) {
        const item = document.createElement('div');
        item.className = 'cartao-certificado-item';
        const title = document.createElement('span'); title.textContent = action.title;
        const join = document.createElement('button');
        join.type = 'button';
        join.className = 'botao-inscricao botao-inscricao-secundario';
        join.disabled = queuedActionIds.has(action.id);
        join.textContent = join.disabled ? 'Solicitação registrada' : 'Entrar na lista de espera';
        join.setAttribute('aria-label', `${join.textContent} — ${action.title}`);
        join.addEventListener('click', () => openWaitlist(action));
        item.append(title, join);
        container.append(item);
        continue;
      }
      const label = document.createElement('label'); label.className = 'cartao-certificado-item';
      const input = document.createElement('input');
      input.type = 'checkbox'; input.value = action.id; input.checked = selected.has(action.id);
      input.style.width = 'auto'; input.style.minHeight = 'auto';
      input.addEventListener('change', () => {
        if (input.checked) selected.add(action.id); else selected.delete(action.id);
        text('resumo-selecao-acoes', `${selected.size} ação(ões) selecionada(s)`);
        const confirm = $('confirmar-inscricao-acoes'); if (confirm) confirm.disabled = !selected.size;
      });
      const title = document.createElement('span'); title.textContent = `${action.title} — ${action.capacity} vagas totais`;
      label.append(input, title); container.append(label);
    }
    const confirm = $('confirmar-inscricao-acoes'); if (confirm) confirm.disabled = !selected.size;
    text('resumo-selecao-acoes', `${selected.size} ação(ões) selecionada(s)`);
    if (!actions.length) text('mensagem-seletor-acoes', 'Nenhuma ação ativa disponível neste evento.');
  }

  async function loadActions() {
    const eventId = $('seletor-evento-acoes')?.value;
    const sequence = ++selectorSequence;
    selected.clear(); fullActionIds.clear(); actions = []; renderActions();
    if (!eventId) { text('mensagem-seletor-acoes', 'Escolha um evento para ver as atividades.'); return; }
    text('mensagem-seletor-acoes', 'Carregando ações...');
    try {
      const result = await api(`/events/${encodeURIComponent(eventId)}/actions`);
      if (sequence !== selectorSequence || !root?.isConnected) return;
      const incoming = Array.isArray(result) ? result : (result.data || []);
      actions = incoming.filter(action => action.status === 'ATIVA' && new Date(action.startDate).getTime() > Date.now());
      renderActions();
      if (actions.length) text('mensagem-seletor-acoes', '');
    } catch (error) {
      if (sequence !== selectorSequence) return;
      text('mensagem-seletor-acoes', error.message);
    }
  }

  async function submitRegistration(event) {
    event.preventDefault();
    if (!selected.size || submitting) return;
    submitting = true;
    const button = $('confirmar-inscricao-acoes');
    if (button) button.disabled = true;
    let created = 0;
    const errors = [];
    const registered = new Set();
    for (const id of [...selected]) {
      try {
        await api(`/registrations/actions/${encodeURIComponent(id)}`, { method: 'POST' });
        avisarMudancaNotificacoes();
        registered.add(id);
        selected.delete(id);
        created++;
      }
      catch (error) {
        errors.push(error.message);
        if (error.code === 'WAITLIST_AVAILABLE') {
          fullActionIds.add(id);
          selected.delete(id);
        }
      }
    }
    submitting = false;
    if (button?.isConnected) button.disabled = false;
    const message = `${created} inscrição(ões) realizada(s).${errors.length ? ' ' + errors.join(' ') : ''}`;
    notify(message, errors.length ? 'erro' : 'sucesso');
    if (created) {
      page = 1;
      if (!errors.length) $('dialog-seletor-acoes')?.close();
      await loadHistory();
    }
    if (errors.length) {
      actions = actions.filter(action => !registered.has(action.id));
      renderActions();
      text('mensagem-seletor-acoes', message);
      $('busca-evento-inscricao')?.focus();
    }
  }

  function exportPage() {
    if (!history.length) { notify('Não há inscrições nesta página para exportar.', 'erro'); return; }
    const blob = new Blob([registrationCsv(history)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'sige-minhas-inscricoes-pagina.csv';
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('A página atual do histórico foi exportada em CSV.', 'sucesso');
  }

  window.inicializarModuloInscricoes = async () => {
    root = document.querySelector('.modulo-inscricoes');
    if (!root) return;
    page = 1; waitlistPage = 1; activeFilter = 'ALL'; history = []; selected = new Set(); pendingCancel = null;
    fullActionIds = new Set(); queuedActionIds = new Set();
    const searchInput = $('busca-inscricoes');
    const historyMenu = $('sugestoes-inscricoes');
    const eventInput = $('busca-evento-inscricao');
    const eventId = $('seletor-evento-acoes');
    const clearEvent = () => { eventId.value = ''; loadActions(); };
    bindEventLookup(eventInput, $('sugestoes-seletor'), {
      allowEmpty: true,
      search: (title, signal) => api(`/events/registration/options?title=${encodeURIComponent(title)}`, { signal }),
      select: event => { eventInput.value = event.title; eventId.value = event.id; loadActions(); },
      clear: clearEvent,
    });
    bindEventSuggestionDismissal(searchInput, historyMenu);
    let searchTimer;
    const query = () => { clearTimeout(searchTimer); page = 1; return loadHistory(); };
    root.querySelectorAll('[data-inscricao-action="open-selector"]').forEach((button) => button.addEventListener('click', () => {
      eventInput.value = ''; clearEvent();
      $('dialog-seletor-acoes').showModal(); eventInput.focus();
    }));
    root.querySelectorAll('[data-inscricao-action="close-selector"]').forEach((button) => button.addEventListener('click', () => $('dialog-seletor-acoes')?.close()));
    root.querySelectorAll('[data-inscricao-action="close-details"]').forEach((button) => button.addEventListener('click', () => $('dialog-detalhes-inscricao')?.close()));
    root.querySelectorAll('[data-inscricao-action="export"]').forEach((button) => button.addEventListener('click', exportPage));
    root.querySelectorAll('[data-inscricao-action="refresh"]').forEach((button) => button.addEventListener('click', busyHandler(loadHistory)));
    root.querySelector('[data-inscricao-action="refresh-waitlist"]')?.addEventListener('click', busyHandler(() => loadWaitlist()));
    $('lista-espera-anterior')?.addEventListener('click', busyHandler(() => loadWaitlist(waitlistPage - 1)));
    $('lista-espera-proxima')?.addEventListener('click', busyHandler(() => loadWaitlist(waitlistPage + 1)));
    root.querySelectorAll('[data-inscricao-filter]').forEach((button) => button.addEventListener('click', busyHandler(() => {
      if (button.hidden) return;
      root.querySelectorAll('[data-inscricao-filter]').forEach((other) => {
        other.classList.toggle('ativa', other === button);
        other.setAttribute('aria-pressed', String(other === button));
      });
      activeFilter = button.dataset.inscricaoFilter;
      const select = $('filtro-status-inscricoes'); if (select) select.value = activeFilter === 'ALL' ? '' : activeFilter;
      return query();
    })));
    $('filtros-inscricoes')?.addEventListener('submit', (event) => { event.preventDefault(); query(); });
    $('busca-inscricoes')?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      ++historySequence;
      historyRequest?.abort();
      delete historyMenu.dataset.dismissed;
      if (searchInput.value.trim()) renderEventSuggestions(historyMenu, [], null, 'Pesquisando inscrições…');
      else historyMenu.hidden = true;
      searchTimer = setTimeout(query, 300);
    });
    $('filtro-evento-inscricoes')?.addEventListener('change', query);
    $('filtro-status-inscricoes')?.addEventListener('change', () => {
      activeFilter = $('filtro-status-inscricoes').value || 'ALL';
      root.querySelectorAll('[data-inscricao-filter]').forEach((button) => {
        const on = button.dataset.inscricaoFilter === activeFilter;
        button.classList.toggle('ativa', on); button.setAttribute('aria-pressed', String(on));
      });
      query();
    });

    $('form-seletor-acoes')?.addEventListener('submit', busyHandler(submitRegistration));
    $('dialog-cancelar-inscricao').addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
    $('form-confirmar-cancelamento')?.addEventListener('submit', busyHandler(submitCancellation));
    $('form-confirmar-lista-espera')?.addEventListener('submit', busyHandler(submitWaitlist));
    $('dialog-lista-espera')?.addEventListener('cancel', event => { if (submitting) event.preventDefault(); else pendingWaitlistAction = null; });
    await Promise.all([loadHistory(), loadWaitlist()]);
  };
})();
