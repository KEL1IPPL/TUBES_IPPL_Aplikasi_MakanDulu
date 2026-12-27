const { test, mock } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const timer = require('../src/controller/timer_controller');
const layanan = require('../src/services/sinkronisasi_pembayaran');
const pesanan = require('../src/controller/pesanan_controller');

const sinkron = mock.method(
  layanan,
  'sinkronkanPembayaran',
  async () => ({})
);

const batal = mock.method(
  pesanan,
  'autoCancelPesanan',
  async () => {}
);

const {
  getStatusPesanan
} = require('../src/controller/pemesanan_controller');

test.after(() => {
  mock.restoreAll();
});

test.afterEach(t => {
  t.diagnostic(
    `${t.name} | ${t.passed ? 'BERHASIL' : 'GAGAL'}`
  );
});

const contohDatabase = [
  {
    idPesanan: 7,
    statusPesanan: 'Pesanan Diantar',
    statusPembayaran: 'Pembayaran Berhasil',
    items: [{ idMenu: 3, namaMenu: 'Es Kopi Susu', jumlah: 1 }]
  },
  {
    idPesanan: 8,
    statusPesanan: 'Pesanan Disiapkan',
    statusPembayaran: 'Pembayaran Berhasil',
    items: [{ idMenu: 4, namaMenu: 'Sate Ayam 10 Tusuk', jumlah: 1 }]
  },
  {
    idPesanan: 9,
    statusPesanan: 'Pesanan Diterima oleh Penjual',
    statusPembayaran: 'Pembayaran Berhasil',
    items: [{ idMenu: 5, namaMenu: 'Martabak Manis Coklat', jumlah: 2 }]
  },
  {
    idPesanan: 114,
    statusPesanan: 'Menunggu Pembayaran',
    statusPembayaran: 'Menunggu Pembayaran',
    items: [{ idMenu: 16, namaMenu: 'Nasi Goreng Rumahan', jumlah: 1 }]
  },
  {
    idPesanan: 123,
    statusPesanan: 'Pesanan Selesai',
    statusPembayaran: 'settlement',
    items: [{ idMenu: 22, namaMenu: 'Es teh', jumlah: 3 }]
  },
  {
    idPesanan: 125,
    statusPesanan: 'Dibatalkan Otomatis',
    statusPembayaran: 'settlement',
    items: [{ idMenu: 17, namaMenu: 'Ayam Kecap', jumlah: 1 }]
  },
  {
    idPesanan: 126,
    statusPesanan: 'Dibatalkan',
    statusPembayaran: 'Kadaluarsa',
    items: [{ idMenu: 10, namaMenu: 'Ayam Goreng', jumlah: 1 }]
  }
];

const statusSimulasi = [
  ['Menunggu Konfirmasi Penjual', 300],
  ['Sedang Disiapkan', 0],
  ['Sedang Diantar', 0],
  ['Menunggu Konfirmasi Pembeli', 0],
  ['diproses', 300]
];

async function cek(t, data, hasil = {}, items = []) {
  const idPesanan = String(data?.idPesanan ?? 101);

  sinkron.mock.resetCalls();
  batal.mock.resetCalls();

  sinkron.mock.mockImplementation(
    async () => hasil
  );

  t.mock.method(
    timer,
    'getSisaDetik',
    (id, detik) => detik
  );

  const query = t.mock.method(
    db,
    'execute',
    async (sql, params) => {

      if (data instanceof Error) {
        throw data;
      }

      if (!data || params[0] !== idPesanan) {
        return [[]];
      }

      if (sql.includes('FROM DetailPesanan')) {
        return [structuredClone(items)];
      }

      if (batal.mock.callCount()) {
        return [[{
          ...data,
          statusPesanan: 'Dibatalkan Otomatis'
        }]];
      }

      return [[{ ...data }]];
    }
  );

  const req = {
    params: {
      idPesanan
    }
  };

  const res = {
    status(code) {
      this.code = code;
      return this;
    },

    json(body) {
      this.body = body;
    }
  };

  await getStatusPesanan(req, res);

  assert.deepEqual(
    query.mock.calls[0].arguments[1],
    [idPesanan]
  );

  return res;
}

contohDatabase.forEach(({ items, ...data }, i) => {
  test(`TC${i + 1} - Pesanan #${data.idPesanan} - ${data.statusPesanan}`, async t => {

    const waktuBayar =
      data.statusPesanan === 'Menunggu Pembayaran'
        ? new Date(Date.now() + 600000).toISOString()
        : null;

    const res = await cek(t, data, { paymentExpiresAt: waktuBayar }, items);

    assert.equal(res.code, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.idPesanan, data.idPesanan);
    assert.equal(res.body.data.statusPesanan, data.statusPesanan);
    assert.equal(res.body.data.statusPembayaran, data.statusPembayaran);
    assert.equal(res.body.data.remainingSeconds, 0);
    assert.equal(res.body.data.paymentExpiresAt, waktuBayar);
    assert.deepEqual(res.body.data.items, items);
    assert.equal(batal.mock.callCount(), 0);
  });
});

statusSimulasi.forEach(([status, sisa], i) => {
  const nomor = contohDatabase.length + i + 1;
  test(`TC${nomor} - Simulasi - ${status}`, async t => {
    const res = await cek(t, {
      idPesanan: 101,
      statusPesanan: status,
      sisaDetikDb: sisa || null,
      batasKonfirmasiAt: sisa ? new Date(Date.now() + sisa * 1000) : null
    });

    assert.equal(res.code, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.statusPesanan, status);
    assert.equal(res.body.data.remainingSeconds, sisa);
    assert.equal(res.body.data.paymentExpiresAt, null);
    assert.equal(batal.mock.callCount(), 0);
  });
});

test('TC13 - Waktu konfirmasi penjual habis', async t => {

  const data = {
    idPesanan: 101,
    statusPesanan: 'Menunggu Konfirmasi Penjual',
    batasKonfirmasiAt: new Date(),
    sisaDetikDb: 0
  };

  const res = await cek(t, data);

  assert.equal(res.code, 200);

  assert.equal(
    batal.mock.callCount(),
    1
  );

  assert.deepEqual(
    batal.mock.calls[0].arguments,
    ['101']
  );

  assert.equal(
    res.body.data.statusPesanan,
    'Dibatalkan Otomatis'
  );

  assert.equal(
    res.body.data.remainingSeconds,
    0
  );

  assert.equal(
    res.body.data.batasKonfirmasiAt,
    null
  );
});

test('TC14 - Pesanan tidak ditemukan', async t => {

  const data = null;

  const res = await cek(t, data);

  assert.equal(res.code, 404);

  assert.equal(res.body.success, false);

  assert.equal(
    res.body.message,
    'Pesanan tidak ditemukan.'
  );

  assert.equal(
    sinkron.mock.callCount(),
    0
  );
});

test('TC15 - Database gagal', async t => {

  t.mock.method(console, 'error', () => {});

  const data = new Error('DB error');

  const res = await cek(t, data);

  assert.equal(res.code, 500);

  assert.equal(res.body.success, false);

  assert.equal(
    res.body.message,
    'Gagal mengambil status pesanan.'
  );
});
