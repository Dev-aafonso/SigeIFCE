import { definirPreferenciaTema, obterPreferenciaTema, obterTemaEfetivo, inicializarTema } from "../../../shared/core/theme.js";

// Inicializador idempotente: o roteador recria a tela em cada navegação.
window.inicializarModuloConfig = () => {
  const root = document.querySelector("#area-conteudo .sige-config");
  if (!root || root.dataset.initialized === "true") return;
  root.dataset.initialized = "true";
  inicializarTema();
  const inputs = Array.from(root.querySelectorAll('input[name="sige-config-theme"]'));
  const feedback = root.querySelector("#sige-config-feedback");
  const atualizar = () => {
    const preference = obterPreferenciaTema();
    for (const input of inputs) input.checked = input.value === preference;
  };
  atualizar();
  for (const input of inputs) {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      definirPreferenciaTema(input.value);
      if (feedback) feedback.textContent = `Tema ${input.value === "auto" ? "automático" : input.value === "dark" ? "escuro" : "claro"} aplicado. Tema ativo: ${obterTemaEfetivo() === "dark" ? "escuro" : "claro"}.`;
    });
  }
  root.querySelectorAll('[data-settings-form]').forEach(form => {
    const key = `sige-config-${form.dataset.settingsForm}`;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      for (const input of form.elements) if (input.name && Object.hasOwn(saved, input.name)) {
        if (input.type === 'checkbox') input.checked = saved[input.name]; else input.value = saved[input.name];
      }
    } catch (_) { /* Preferências indisponíveis: manter os valores padrão. */ }
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = {};
      for (const input of form.elements) if (input.name) data[input.name] = input.type === 'checkbox' ? input.checked : input.value;
      try { localStorage.setItem(key, JSON.stringify(data)); form.querySelector('[role="status"]').textContent = 'Preferências salvas neste navegador.'; }
      catch (_) { form.querySelector('[role="status"]').textContent = 'Não foi possível salvar as preferências.'; }
    });
  });
  const tabs = Array.from(root.querySelectorAll('.sige-config__nav-item[role="tab"]'));
  const auditTab = root.querySelector('#aba-config-auditoria');
  const auditPanel = root.querySelector('#config-auditoria');
  const auditForm = root.querySelector('#filtro-config-auditoria');
  const auditStatus = root.querySelector('#config-auditoria-status');
  const auditRows = root.querySelector('#config-auditoria-registros');
  const previous = root.querySelector('#config-auditoria-anterior');
  const next = root.querySelector('#config-auditoria-proxima');
  const auditPage = root.querySelector('#config-auditoria-pagina');
  let currentPage = 1;
  let pageCount = 1;
  let auditRequest;
  let auditAuthorized = false;
  let auditLoaded = false;
  const auditDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Fortaleza' });
  const roles = { ADMIN: 'Administrador', ORGANIZADOR: 'Organizador', PROFESSOR: 'Professor' };
  const operationNames = {
    'POST /events': 'Criar evento', 'PATCH /events/:id': 'Editar evento', 'POST /events/:id/cover': 'Alterar capa de evento',
    'POST /events/:id/publish': 'Publicar evento', 'POST /events/:id/cancel': 'Cancelar evento', 'POST /events/:id/close': 'Encerrar evento',
    'DELETE /events/:id': 'Excluir evento', 'POST /events/:eventId/actions': 'Criar ação', 'PATCH /actions/:id': 'Editar ação',
    'POST /actions/:id/cancel': 'Cancelar ação', 'POST /actions/:id/close': 'Encerrar ação', 'PATCH /users/:id/role': 'Alterar perfil de usuário',
    'PATCH /users/:id/status': 'Alterar situação de usuário', 'DELETE /users/:id': 'Excluir usuário', 'POST /presences': 'Registrar presença',
    'POST /certificates/registrations/:registrationId/issue': 'Emitir certificado por inscrição', 'POST /certificates/events/:eventId/issue': 'Emitir certificado por evento',
    'POST /reports/scans': 'Salvar digitalização',
  };
  const loadAudit = async (page = 1) => {
    if (!auditAuthorized || !auditPanel || !auditForm || !auditRows || !root.isConnected) return;
    auditRequest?.abort();
    const controller = new AbortController();
    auditRequest = controller;
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    for (const [key, raw] of new FormData(auditForm)) {
      if (typeof raw === 'string' && raw.trim()) params.set(key, raw.trim());
    }
    previous.disabled = next.disabled = true;
    auditStatus.textContent = 'Carregando registros…';
    auditRows.replaceChildren();
    auditPanel.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(`/audit-logs?${params}`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (!root.isConnected || controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        auditAuthorized = false;
        auditTab.hidden = true;
        if (auditTab.getAttribute('aria-selected') === 'true') selectTab(tabs[0], true);
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!root.isConnected || controller.signal.aborted || !Array.isArray(result.data)) return;
      for (const item of result.data) {
        const row = document.createElement('tr');
        const date = new Date(item.createdAt);
        const operation = `${item.method} ${item.route}`;
        const values = [
          Number.isNaN(date.getTime()) ? '—' : auditDate.format(date),
          `${roles[item.actorRole] || item.actorRole || '—'} · ${item.actorId || '—'}`,
          operationNames[operation] || operation,
          item.targetId || '—',
          `${item.outcome === 'success' ? 'Sucesso' : 'Falha'} (HTTP ${item.statusCode})`,
          `${item.durationMs} ms`,
        ];
        for (const value of values) {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          row.append(cell);
        }
        auditRows.append(row);
      }
      currentPage = result.page;
      pageCount = result.pages;
      auditPage.textContent = `Página ${currentPage} de ${pageCount}`;
      auditStatus.textContent = result.total === 0 ? 'Nenhum registro corresponde aos filtros.' : `${result.total} registro(s) encontrado(s).`;
      auditLoaded = true;
      previous.disabled = currentPage <= 1;
      next.disabled = currentPage >= pageCount || currentPage >= 10000;
    } catch (_) {
      if (!controller.signal.aborted && root.isConnected) auditStatus.textContent = 'Não foi possível consultar a auditoria. Tente novamente.';
    } finally {
      if (auditRequest === controller && root.isConnected) auditPanel.removeAttribute('aria-busy');
    }
  };
  const selectTab = (selected, moveFocus = false) => {
    if (selected.hidden) return;
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      const panel = root.querySelector(`#${tab.getAttribute('aria-controls')}`);
      if (panel) panel.hidden = !active;
    }
    if (moveFocus) selected.focus();
    if (selected === auditTab && !auditLoaded) void loadAudit();
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      const visibleTabs = tabs.filter(candidate => !candidate.hidden);
      const index = visibleTabs.indexOf(tab);
      let next;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % visibleTabs.length;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + visibleTabs.length) % visibleTabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = visibleTabs.length - 1;
      else return;
      event.preventDefault();
      selectTab(visibleTabs[next], true);
    });
  }
  if (tabs.length) selectTab(tabs[0]);
  auditForm?.addEventListener('submit', event => { event.preventDefault(); void loadAudit(1); });
  previous?.addEventListener('click', () => { if (currentPage > 1) void loadAudit(currentPage - 1); });
  next?.addEventListener('click', () => { if (currentPage < pageCount) void loadAudit(currentPage + 1); });
  // Hide the tab until the current cookie-authenticated server session says the
  // user is admin. The API also enforces authorization on every request.
  const roleRequest = new AbortController();
  if (auditTab) fetch('/auth/me', { credentials: 'same-origin', cache: 'no-store', signal: roleRequest.signal })
    .then(response => response.ok ? response.json() : null)
    .then(user => {
      if (!root.isConnected || roleRequest.signal.aborted) return;
      auditAuthorized = user?.role === 'ADMIN';
      auditTab.hidden = !auditAuthorized;
    }).catch(() => {});
  root.querySelector('#config-encerrar-sessoes')?.addEventListener('click', async () => {
    const feedback = root.querySelector('#config-seguranca-feedback');
    try { const response = await fetch('/auth/logout', {method:'POST',credentials:'same-origin'}); if (!response.ok) throw new Error(); window.location.reload(); }
    catch (_) { feedback.textContent = 'Não foi possível encerrar as sessões. Tente novamente.'; }
  });
  const onThemeChange = () => atualizar();
  document.addEventListener("sige:theme-changed", onThemeChange);
  // Evitar listeners órfãos quando o módulo deixa de estar na página.
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      roleRequest.abort();
      auditRequest?.abort();
      document.removeEventListener("sige:theme-changed", onThemeChange);
      observer.disconnect();
    }
  });
  observer.observe(document.getElementById("area-conteudo"), { childList: true });
};
