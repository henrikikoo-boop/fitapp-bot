import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveImageMime } from './media.js';

describe('resolveImageMime', () => {
  test('reconhece JPG pelos bytes mesmo com header genérico (octet-stream)', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    assert.equal(resolveImageMime(jpg, 'application/octet-stream'), 'image/jpeg');
  });

  test('reconhece PNG pelos bytes', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(8),
    ]);
    assert.equal(resolveImageMime(png, 'application/octet-stream'), 'image/png');
  });

  test('reconhece WEBP pelos bytes', () => {
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
    assert.equal(resolveImageMime(webp, 'application/octet-stream'), 'image/webp');
  });

  test('usa o header como reforço quando os bytes são desconhecidos', () => {
    assert.equal(resolveImageMime(Buffer.alloc(16), 'image/jpeg'), 'image/jpeg');
    assert.equal(resolveImageMime(Buffer.alloc(16), 'image/png'), 'image/png');
  });

  test('rejeita bytes desconhecidos com header não-imagem', () => {
    assert.equal(resolveImageMime(Buffer.alloc(16), 'application/pdf'), null);
    assert.equal(resolveImageMime(Buffer.alloc(16), 'text/plain'), null);
  });
});
