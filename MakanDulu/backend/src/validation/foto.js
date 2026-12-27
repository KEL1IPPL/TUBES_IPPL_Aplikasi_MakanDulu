'use strict';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ekstensiFoto = new Map([
  ['image/jpeg', '.jpg'], ['image/jpg', '.jpg'], ['image/png', '.png'],
  ['image/webp', '.webp'], ['image/gif', '.gif'],
]);

function ekstensiFotoValid(mime, ext) {
  const tipe = ekstensiFoto.get(mime);
  return tipe && tipe === (ext === '.jpeg' ? '.jpg' : ext) ? tipe : null;
}

function cocokDenganTipe(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.length > MAX_FILE_SIZE_BYTES) return false;
  switch (mime) {
    case 'image/jpg':
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return buffer.subarray(0, PNG.length).equals(PNG);
    case 'image/webp':
      return buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP';
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(buffer.toString('latin1', 0, 6));
    default:
      return false;
  }
}

function fotoMenuValid(value) {
  if (value == null || value === '') return true;
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (url.startsWith('data:')) {
    const prefix = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i.exec(url);
    if (!prefix) return false;
    const encoded = url.slice(prefix[0].length);
    if (encoded.length > 4 * Math.ceil(MAX_FILE_SIZE_BYTES / 3)) return false;
    const bytes = Buffer.from(encoded, 'base64');
    return cocokDenganTipe(bytes, prefix[1].toLowerCase()) && bytes.toString('base64') === encoded;
  }
  if (url.length > 2048) return false;
  if (url.startsWith('/')) return !url.startsWith('//') && !url.includes('\\');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

module.exports = { MAX_FILE_SIZE_BYTES, cocokDenganTipe, ekstensiFotoValid, fotoMenuValid };
