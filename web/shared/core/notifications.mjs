export async function listarNotificacoes(signal) {
  const response = await fetch('/notifications', { credentials: 'same-origin', cache: 'no-store', signal });
  if (!response.ok) throw new Error('Não foi possível carregar as notificações.');
  const items = await response.json();
  if (!Array.isArray(items)) throw new Error('Não foi possível carregar as notificações.');
  return items;
}

export async function marcarNotificacoesLidas(key) {
  const path = key ? `/notifications/${encodeURIComponent(key)}/read` : '/notifications/read';
  const response = await fetch(path, { method: 'PATCH', credentials: 'same-origin' });
  if (!response.ok) throw new Error('Não foi possível atualizar as notificações.');
  document.dispatchEvent(new Event('sige:notifications-changed'));
}
