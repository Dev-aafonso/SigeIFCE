/** Accept only small JPEG data URLs produced by the browser or the backfill. */
export function readCoverPlaceholder(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 6_000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;

  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length), 'base64');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const size = bytes.readUInt16BE(offset + 2);
    if (size < 2 || offset + size + 2 > bytes.length) return null;
    if ((marker === 0xc0 || marker === 0xc2) && size >= 8) {
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      return width >= 1 && width <= 24 && height >= 1 && height <= 24 ? value : null;
    }
    if (marker === 0xda) return null;
    offset += size + 2;
  }
  return null;
}
