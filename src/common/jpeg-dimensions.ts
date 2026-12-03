/** Read baseline or progressive JPEG dimensions without decoding its pixels. */
export function jpegDimensions(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const size = view.getUint16(offset + 2);
    if (size < 2 || offset + size + 2 > bytes.length) return null;
    if ((marker === 0xc0 || marker === 0xc2) && size >= 8) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    if (marker === 0xda) return null;
    offset += size + 2;
  }
  return null;
}
