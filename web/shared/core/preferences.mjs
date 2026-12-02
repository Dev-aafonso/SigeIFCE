const TIME_ZONES = new Set(['America/Fortaleza', 'America/Sao_Paulo', 'America/Manaus', 'device']);
const memory = new Map();
const dateFormats = new Map();

export const GENERAL_DEFAULTS = Object.freeze({ fuso: 'America/Fortaleza', formato: 'short' });
export const APPEARANCE_DEFAULTS = Object.freeze({ tamanho: 'padrao', reduzirMovimento: false });

export function lerPreferencias(section, defaults = {}) {
  let saved = memory.get(section);
  try {
    saved ??= JSON.parse(localStorage.getItem(`sige-config-${section}`) || '{}');
  } catch { /* Use defaults if storage is unavailable. */ }
  return { ...defaults, ...saved };
}

export function salvarPreferencias(section, value) {
  try {
    localStorage.setItem(`sige-config-${section}`, JSON.stringify(value));
    memory.delete(section);
    return true;
  } catch {
    memory.set(section, value);
    return false;
  }
}

export function formatarDataLocal(value, { time = 'short', preferences = lerPreferencias('geral', GENERAL_DEFAULTS) } = {}) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '—';
  const zone = TIME_ZONES.has(preferences.fuso) ? preferences.fuso : GENERAL_DEFAULTS.fuso;
  const dateStyle = preferences.formato === 'long' ? 'long' : 'short';
  const key = `${zone}:${dateStyle}:${time}`;
  if (!dateFormats.has(key)) {
    dateFormats.set(key, new Intl.DateTimeFormat('pt-BR', {
      dateStyle,
      timeStyle: time,
      ...(zone !== 'device' ? { timeZone: zone } : {}),
    }));
  }
  return dateFormats.get(key).format(date);
}

export function aplicarAparencia(preferences = lerPreferencias('aparencia', APPEARANCE_DEFAULTS)) {
  const root = document.documentElement;
  root.classList.toggle('sige-texto-ampliado', preferences.tamanho === 'ampliado');
  root.classList.toggle('sige-movimento-reduzido', preferences.reduzirMovimento === true);
}
