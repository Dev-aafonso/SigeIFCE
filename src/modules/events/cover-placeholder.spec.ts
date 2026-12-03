import { describe, expect, it } from '@jest/globals';
import { readCoverPlaceholder } from './cover-placeholder';

const jpegHeader = (width: number, height: number) => Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
  0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, height, 0x00, width, 0x01, 0xff, 0xd9,
]);
const dataUrl = (data: Buffer) => `data:image/jpeg;base64,${data.toString('base64')}`;

describe('miniatura progressiva do evento', () => {
  it('mantém o JPEG com dimensões de até 24 pixels', () => {
    const placeholder = dataUrl(jpegHeader(24, 13));
    expect(readCoverPlaceholder(placeholder)).toBe(placeholder);
  });

  it('recusa tipos não suportados, dimensões inválidas e dados truncados', () => {
    expect(readCoverPlaceholder(dataUrl(jpegHeader(25, 14)))).toBeNull();
    expect(readCoverPlaceholder(dataUrl(jpegHeader(12, 0)))).toBeNull();
    expect(readCoverPlaceholder(dataUrl(jpegHeader(24, 12).subarray(0, -1)))).toBeNull();
    expect(readCoverPlaceholder('data:image/png;base64,aW1hZ2Vt')).toBeNull();
    expect(readCoverPlaceholder('data:image/jpeg;base64,' + 'a'.repeat(6000))).toBeNull();
  });
});
