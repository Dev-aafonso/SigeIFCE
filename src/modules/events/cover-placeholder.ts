import { jpegDimensions } from '../../common/jpeg-dimensions';

/** Accept only small JPEG data URLs produced by the browser or the backfill. */
export function readCoverPlaceholder(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 6_000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;

  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length), 'base64');
  const dimensions = jpegDimensions(bytes);
  if (!dimensions) return null;
  const { width, height } = dimensions;
  return width >= 1 && width <= 24 && height >= 1 && height <= 24 ? value : null;
}
