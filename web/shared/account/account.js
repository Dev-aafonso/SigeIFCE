async function api(path, { method = 'GET', data, signal } = {}) {
  const response = await fetch(path, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    headers: { Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json' } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || typeof result !== 'object') {
    const message = Array.isArray(result?.message) ? result.message.join(' ') : result?.message;
    throw Object.assign(new Error(typeof message === 'string' && response.status < 500
      ? message
      : 'O servidor está indisponível. Tente novamente.'), { status: response.status });
  }
  return result;
}

export function carregarPerfil(signal) {
  return api('/users/me', { signal });
}

export function salvarPerfil(data) {
  return api('/users/me', { method: 'PATCH', data });
}

export function solicitarTrocaSenha() {
  return api('/auth/password-change/request', { method: 'POST' });
}

export function solicitarTrocaEmail(data) {
  return api('/users/me/email-change', { method: 'POST', data });
}

export function confirmarTrocaEmail(token) {
  return api('/users/me/email-change/confirm', { method: 'POST', data: { token } });
}

export function voltarAoLogin() {
  try {
    localStorage.removeItem('sige_access_token');
    localStorage.removeItem('sige_user');
  } catch {}
  window.location.replace('/entrar');
}

export async function encerrarSessoes() {
  const result = await api('/auth/logout', { method: 'POST' });
  if (typeof result.message !== 'string') throw new Error('O servidor não confirmou a saída.');
  voltarAoLogin();
}
