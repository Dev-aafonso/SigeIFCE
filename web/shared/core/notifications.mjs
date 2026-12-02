function erroNotificacoes(response, fallback) {
  const message = response.status === 401 || response.status === 403
    ? 'Entre na sua conta para consultar as notificações.'
    : fallback;
  return Object.assign(new Error(message), { status: response.status });
}

export async function listarNotificacoes(signal) {
  const response = await fetch('/notifications', { credentials: 'same-origin', cache: 'no-store', signal });
  if (!response.ok) throw erroNotificacoes(response, 'Não foi possível carregar as notificações.');
  const items = await response.json();
  if (!Array.isArray(items)) throw new Error('Não foi possível carregar as notificações.');
  return items.filter(item => typeof item?.key === 'string' && typeof item.message === 'string');
}

export async function marcarNotificacoesLidas(key) {
  const path = key ? `/notifications/${encodeURIComponent(key)}/read` : '/notifications/read';
  const response = await fetch(path, { method: 'PATCH', credentials: 'same-origin' });
  if (!response.ok) throw erroNotificacoes(response, 'Não foi possível atualizar as notificações.');
  avisarMudancaNotificacoes();
}

export function avisarMudancaNotificacoes() {
  document.dispatchEvent(new Event('sige:notifications-changed'));
}
