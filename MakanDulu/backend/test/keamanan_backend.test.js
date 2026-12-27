'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'makandulu-foto-'));
process.env.UPLOAD_DIR = folder;
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.OTP_EMAIL_PROVIDER = 'test';
const db = {
  async execute() { throw new Error('Kueri tak terduga dalam tes'); },
};
const dbPath = require.resolve('../src/config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const app = require('../src/index');
const { MAX_FILE_SIZE_BYTES, fotoMenuValid } = require('../src/validation/foto');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvNigAAAABJRU5ErkJggg==', 'base64');
const dataUrl = file => 'data:image/png;base64,' + file.toString('base64');
const auth = role => ({ Authorization: 'Bearer ' + jwt.sign({ id: 7, role }, process.env.JWT_SECRET, { expiresIn: '5m' }) });
const penjual = auth('Penjual');
const pembeli = auth('Pembeli');
const apiMenu = '/api/menu/upload-foto';
const apiBukti = '/api/form-bukti-pengantaran/101/unggah';
let server;
let base;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(folder, { recursive: true, force: true });
});

async function unggah(url, file, headers = penjual, mime = 'image/png') {
  const body = new FormData();
  body.append(url === apiMenu ? 'fotoMenu' : 'file', new Blob([file], { type: mime }), 'foto.png');
  if (url === apiBukti) {
    body.append('idPesanan', '101');
    body.append('catatanPengantaran', 'Diterima pembeli');
  }
  const response = await fetch(base + url, { method: 'POST', body, headers });
  return { status: response.status, body: await response.json() };
}

test('Respons API dan halaman tidak ditemukan tanpa X-Powered-By', async () => {
  for (const [url, status] of [['/api/health', 200], ['/tidak-ada', 404]]) {
    const response = await fetch(base + url);
    assert.equal(response.status, status);
    assert.equal(response.headers.has('x-powered-by'), false);
    await response.text();
  }
});

for (const url of [apiMenu, apiBukti]) {
  test(url + ' memerlukan akun penjual', async () => {
    assert.equal((await unggah(url, png, {})).status, 401);
    assert.equal((await unggah(url, png, pembeli)).status, 403);
  });
  test(url + ' menolak isi berkas yang tidak cocok dengan jenis foto', async () => {
    assert.equal((await unggah(url, Buffer.from('isi bukan foto'))).status, 400);
    assert.equal((await unggah(url, png, penjual, 'image/jpeg')).status, 400);
  });
  test(url + ' menolak satu byte di atas batas 5 MB', async () => {
    const file = Buffer.alloc(MAX_FILE_SIZE_BYTES + 1);
    png.copy(file);
    const result = await unggah(url, file);
    assert.equal(result.status, 400);
    assert.match(result.body.detail || result.body.message, /5 MB/);
  });
}

test('Foto menu tepat pada batas ukuran tersimpan dengan nama buatan server', async () => {
  const file = Buffer.alloc(MAX_FILE_SIZE_BYTES);
  png.copy(file);
  const { status, body } = await unggah(apiMenu, file);
  assert.equal(status, 200);
  assert.match(body.data.filename, /^menu-[a-f0-9-]+\.png$/);
  assert.equal(fs.statSync(path.join(folder, 'menu', body.data.filename)).size, file.length);
  assert.equal(fotoMenuValid(dataUrl(file)), true);
  assert.equal(fotoMenuValid(dataUrl(Buffer.concat([file, Buffer.alloc(1)]))), false);
});

test('Bukti pengantaran hanya boleh diubah oleh pemilik pesanan penjual', async t => {
  t.mock.method(db, 'execute', async () => [[{ idPenjual: 8, idPesanan: 101 }]]);
  assert.equal((await unggah(apiBukti, png)).status, 403);
  assert.deepEqual(fs.readdirSync(path.join(folder, 'bukti-pengantaran')), []);
});

test('Bukti pengantaran dari penjual yang sesuai dapat disimpan', async t => {
  t.mock.method(db, 'execute', async () => [[{ idPenjual: 7, idPesanan: 101, statusPesanan: 'Sedang Diantar' }]]);
  db.getConnection = async () => ({
    async beginTransaction() {}, async commit() {}, release() {},
    async execute() { return [{ insertId: 12 }]; },
  });
  t.after(() => { delete db.getConnection; });
  t.mock.method(require('../src/services/layanan_notifikasi'), 'kirimNotifikasiBuktiPengantaran', async () => {});
  t.mock.method(require('../src/controller/tracking_pesanan_controller'), 'emitUpdatePesanan', async () => null);
  const { status, body } = await unggah(apiBukti, png);
  assert.equal(status, 200);
  assert.equal(body.data.statusPesanan, 'Menunggu Konfirmasi Pembeli');
  assert.deepEqual(fs.readFileSync(path.join(folder, 'bukti-pengantaran', body.data.bukti.namaFile)), png);
});

test('Data foto menu JSON divalidasi sebelum penyimpanan', async t => {
  const simpan = t.mock.method(db, 'execute', async () => { throw new Error('Foto ditolak sebelum kueri'); });
  const result = await fetch(base + '/api/menu', {
    method: 'POST', headers: { ...penjual, 'Content-Type': 'application/json' },
    body: JSON.stringify({ namaMenu: 'Nasi', harga: 12000, kategori: 'Makanan', fotoUrl: dataUrl(Buffer.from('bukan gambar')) }),
  });
  assert.equal(result.status, 400);
  assert.match((await result.json()).errors[0], /gambar/);
  assert.equal(simpan.mock.callCount(), 0);
  assert.equal(fotoMenuValid('/uploads/menu/tes.png'), true);
  assert.equal(fotoMenuValid('https://example.org/tes.png'), true);
});

test('Edit menu tanpa unggahan mempertahankan foto lama, termasuk saat mengganti stok', async t => {
  const query = t.mock.method(db, 'execute', async () => [[{ idMenu: 11 }]]);
  for (const fotoUrl of [undefined, dataUrl(png)]) {
    const response = await fetch(base + '/api/menu/11', {
      method: 'PUT', headers: { ...penjual, 'Content-Type': 'application/json' },
      body: JSON.stringify({ namaMenu: 'Nasi', harga: 12000, kategori: 'Makanan', stok: 4, fotoUrl }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.stok, 4);
    const [sql, params] = query.mock.calls.at(-1).arguments;
    assert.equal(sql.split('?').length - 1, params.length);
    const ubah = fotoUrl !== undefined;
    assert.deepEqual(params.slice(4, 8), [ubah, fotoUrl ?? null, ubah, fotoUrl ?? null]);
  }
});

test('JSON berlebihan dihentikan sebelum masuk ke controller', async () => {
  const result = await fetch(base + '/api/menu', {
    method: 'POST', headers: { ...penjual, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fotoUrl: 'a'.repeat(7 * 1024 * 1024) }),
  });
  assert.equal(result.status, 413);
  assert.equal((await result.json()).success, false);
});

test('Konfigurasi OTP memakai TLS langsung atau mewajibkan STARTTLS', t => {
  const mailPath = require.resolve('../src/services/mailtrap');
  const create = t.mock.method(nodemailer, 'createTransport', () => ({}));
  for (const [provider, port, secure] of [['gmail', 465, true], ['mailtrap', 465, true], ['mailtrap', 2525, false]]) {
    Object.assign(process.env, {
      OTP_EMAIL_PROVIDER: provider, GMAIL_USER: 'uji@example.org', GMAIL_APP_PASS: 'simulasi',
      MAILTRAP_HOST: 'smtp.example.org', MAILTRAP_PORT: String(port), MAILTRAP_USER: 'uji', MAILTRAP_PASS: 'simulasi',
    });
    delete require.cache[mailPath];
    require(mailPath);
    const config = create.mock.calls.at(-1).arguments[0];
    assert.equal(config.secure, secure);
    if (!secure) assert.equal(config.requireTLS, true);
  }
});
