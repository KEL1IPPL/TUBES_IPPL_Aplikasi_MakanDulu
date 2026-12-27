const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/db');
const { getRiwayatPesanan } = require('../src/controller/pemesanan_controller');

test.afterEach(t => {
  t.diagnostic(`${t.name} | ${t.passed ? 'BERHASIL' : 'GAGAL'}`);
});

async function cekRiwayat() {
  const req = { user: { id: 7, role: 'Pembeli' }, query: {} };
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; }
  };

  await getRiwayatPesanan(req, res);
  return res;
}

test('TC01 - Riwayat kosong karena pembeli belum pernah memesan', async t => {
  t.mock.method(db, 'execute', async () => [[]]);

  const res = await cekRiwayat();

  assert.equal(res.code, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.data, []);
});

test('TC02 - Koneksi database gagal', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(db, 'execute', async () => {
    throw new Error('Koneksi database gagal');
  });

  const res = await cekRiwayat();

  assert.equal(res.code, 500);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /Gagal mengambil riwayat pesanan/);
});
