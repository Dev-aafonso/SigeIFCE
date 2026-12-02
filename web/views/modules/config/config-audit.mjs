import { ROLE_LABELS } from '../../../shared/core/access-control.mjs';
import { formatarDataLocal } from '../../../shared/core/preferences.mjs';

const OPERATIONS = {
  'POST /events': 'Criar evento',
  'PATCH /events/:id': 'Editar evento',
  'POST /events/:id/cover': 'Alterar capa de evento',
  'POST /events/:id/publish': 'Publicar evento',
  'POST /events/:id/cancel': 'Cancelar evento',
  'POST /events/:id/close': 'Encerrar evento',
  'DELETE /events/:id': 'Excluir evento',
  'POST /events/:eventId/actions': 'Criar ação',
  'PATCH /actions/:id': 'Editar ação',
  'POST /actions/:id/cancel': 'Cancelar ação',
  'POST /actions/:id/close': 'Encerrar ação',
  'PATCH /users/:id/role': 'Alterar perfil de usuário',
  'PATCH /users/:id/status': 'Alterar situação de usuário',
  'DELETE /users/:id': 'Excluir usuário',
  'POST /presences': 'Registrar presença',
  'POST /certificates/registrations/:registrationId/issue': 'Emitir certificado por inscrição',
  'POST /certificates/events/:eventId/issue': 'Emitir certificado por evento',
  'POST /reports/scans': 'Salvar digitalização',
};

export function prepararAuditoria(root, signal, onForbidden) {
  const panel = root.querySelector('#config-auditoria');
  const form = panel.querySelector('form');
  const refresh = panel.querySelector('#config-auditoria-atualizar');
  const table = panel.querySelector('#config-auditoria-tabela');
  const rows = table.querySelector('tbody');
  const status = panel.querySelector('#config-auditoria-status');
  const pagination = panel.querySelector('#config-auditoria-paginacao');
  const previous = pagination.querySelector('#config-auditoria-anterior');
  const next = pagination.querySelector('#config-auditoria-proxima');
  const label = pagination.querySelector('#config-auditoria-pagina');
  let currentPage = 1;
  let pageCount = 1;
  let pending;
  let loaded = false;
  let filters = readFilters();

  function readFilters() {
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form)) {
      if (!value.trim()) continue;
      if (key === 'days') params.set('from', new Date(Date.now() - Number(value) * 86_400_000).toISOString());
      else params.set(key, value.trim());
    }
    return params;
  }

  function render(data) {
    const fragment = document.createDocumentFragment();
    for (const item of data) {
      const row = document.createElement('tr');
      const operation = `${item.method} ${item.route}`;
      const values = [
        formatarDataLocal(item.createdAt, { time: 'medium' }),
        [ROLE_LABELS[item.actorRole], item.actorId].filter(Boolean).join(' · ') || '—',
        OPERATIONS[operation] || operation,
        item.targetId || '—',
        `${item.outcome === 'success' ? 'Sucesso' : 'Falha'} (HTTP ${item.statusCode})`,
        `${item.durationMs} ms`,
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      fragment.append(row);
    }
    rows.replaceChildren(fragment);
  }

  async function load(page = 1) {
    if (signal.aborted || panel.hidden) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const params = new URLSearchParams(filters);
    params.set('page', String(page));
    status.textContent = 'Carregando registros…';
    table.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(`/audit-logs?${params}`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        rows.replaceChildren();
        table.hidden = pagination.hidden = true;
        onForbidden();
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.data)) throw new Error();
      render(result.data);
      loaded = true;
      currentPage = result.page;
      pageCount = Math.min(result.pages, 10000);
      label.textContent = `Página ${currentPage} de ${pageCount}`;
      status.textContent = result.total ? `${result.total} registro(s) encontrado(s).` : 'Nenhum registro corresponde aos filtros.';
      const focused = document.activeElement;
      previous.disabled = currentPage <= 1;
      next.disabled = currentPage >= pageCount;
      table.hidden = !result.data.length;
      pagination.hidden = pageCount < 2;
      if (focused === previous && previous.disabled) (next.disabled ? refresh : next).focus();
      if (focused === next && next.disabled) (previous.disabled ? refresh : previous).focus();
    } catch {
      if (!controller.signal.aborted) status.textContent = 'Não foi possível atualizar os registros. Tente novamente.';
    } finally {
      if (pending === controller) {
        pending = undefined;
        table.removeAttribute('aria-busy');
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    filters = readFilters();
    void load();
  });
  panel.querySelector('#config-auditoria-limpar').addEventListener('click', () => {
    form.reset();
    filters = readFilters();
    void load();
  });
  refresh.addEventListener('click', () => void load(currentPage));
  previous.addEventListener('click', () => { if (!pending && currentPage > 1) void load(currentPage - 1); });
  next.addEventListener('click', () => { if (!pending && currentPage < pageCount) void load(currentPage + 1); });
  signal.addEventListener('abort', () => pending?.abort(), { once: true });
  return { open: () => { if (!pending) { if (loaded) void load(currentPage); else void load(); } } };
}
