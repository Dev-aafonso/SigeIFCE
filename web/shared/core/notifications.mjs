import { formatarDataLocal } from './preferences.mjs';

const APRESENTACAO = new Map([
  ['registration-created', { label: 'Inscrição confirmada', tone: 'success', module: 'registrations', url: '/inscricoes', symbol: '✓' }],
  ['registration-cancelled', { label: 'Inscrição cancelada', tone: 'cancel', module: 'registrations', url: '/inscricoes', symbol: '−' }],
  ['certificate', { label: 'Certificado disponível', tone: 'success', module: 'certificates', url: '/certificados', symbol: '◇' }],
]);

export function conteudoNotificacao(item, linkAtivo) {
  const meta = APRESENTACAO.get(item.key.split(':', 1)[0]);
  const prefix = meta ? `${meta.label}: ` : '';
  const separated = prefix && item.message.startsWith(prefix);
  const wrapper = document.createElement('div');
  wrapper.className = 'notificacao-conteudo';
  const icon = document.createElement('span');
  icon.className = 'notificacao-icone';
  icon.setAttribute('aria-hidden', 'true');
  icon.dataset.tone = meta?.tone || 'neutral';
  icon.textContent = meta?.symbol || '•';
  const copy = document.createElement('div');
  copy.className = 'notificacao-texto';
  if (separated) {
    const category = document.createElement('span');
    category.className = 'notificacao-categoria';
    category.textContent = meta.label;
    copy.append(category);
  }
  const title = document.createElement(linkAtivo && meta ? 'a' : 'p');
  title.className = 'notificacao-titulo';
  title.textContent = separated ? item.message.slice(prefix.length) : item.message;
  if (title instanceof HTMLAnchorElement) {
    title.href = meta.url;
    title.dataset.notificationModule = meta.module;
    if (separated) title.setAttribute('aria-label', item.message);
  }
  const date = document.createElement('time');
  date.dateTime = item.date;
  date.textContent = formatarDataLocal(item.date);
  copy.append(title, date);
  wrapper.append(icon, copy);
  return wrapper;
}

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
