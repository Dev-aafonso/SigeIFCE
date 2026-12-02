export function publicAppUrl(): string | undefined {
  return process.env.APP_URL?.trim() ||
    (process.env.RENDER === 'true' ? process.env.RENDER_EXTERNAL_URL?.trim() : undefined);
}
