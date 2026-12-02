export function publicAppUrl(): string | undefined {
  return process.env.APP_URL?.trim() ||
    (process.env.RENDER === 'true' ? process.env.RENDER_EXTERNAL_URL?.trim() : undefined);
}

export function publicAccountUrl(path: '/recuperar-senha' | '/confirmar-email'): URL | undefined {
  const base = publicAppUrl();
  if (!base) return undefined;
  try {
    const url = new URL(path, base);
    const localHttp = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!url.username && !url.password && (url.protocol === 'https:' || localHttp)) return url;
  } catch {
    return undefined;
  }
}
