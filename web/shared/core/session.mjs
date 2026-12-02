let pendingSession;

export function obterSessao() {
  pendingSession ??= fetch('/auth/me', { credentials: 'same-origin', cache: 'no-store' })
    .then(response => response.ok ? response.json() : null)
    .catch(() => null);
  return pendingSession;
}

export function confirmarSessao(user) {
  pendingSession = Promise.resolve(user);
  document.dispatchEvent(new CustomEvent('sige:session-confirmed', { detail: user }));
}
