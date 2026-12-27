const { test, mock } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const layanan = require('../src/services/sinkronisasi_pembayaran');

// Mock fungsi sinkronisasi pembayaran
const sinkron = mock.method(
  layanan,
  'sinkronkanPembayaran',
  async () => ({})
);

const {
  konfirmasiPembayaranSelesai
} = require('../src/controller/pemesanan_controller');

test.after(() => mock.restoreAll());

// Data pengujian
const tunggu = 'Menunggu Pembayaran';

const kasus = [
  ['Berhasil', 'settlement', 'diproses'],
  ['Menunggu', tunggu, tunggu],
  ['Kedaluwarsa', 'Kadaluarsa', 'Dibatalkan']
];

for (const [nama, bayar, pesanan] of kasus) {

  test(nama, async (t) => {

    // Arrange: data awal pesanan
    const awal = {
      idPesanan: 101,
      midtransOrderId: 'MKD-00101',
      statusPembayaran: tunggu,
      statusPesanan: tunggu
    };

    // Mock database
    const query = t.mock.method(
      db,
      'execute',
      async () => [[awal]]
    );

    // Mock hasil sinkronisasi pembayaran
    sinkron.mock.resetCalls();

    sinkron.mock.mockImplementation(async () => {
      if (nama === 'Menunggu') return {};

      return {
        statusPembayaran: bayar,
        statusPesanan: pesanan
      };
    });

    // Simulasi request
    const req = {
      user: { id: 1, role: 'Pembeli' },
      params: { idPesanan: '101' },
      body: {
        midtransResult: {
          order_id: 'MKD-00101',
          transaction_id: 'TX-101'
        }
      }
    };

    // Simulasi response
    const res = {
      status(code) {
        this.code = code;
        return this;
      },
      json(body) {
        this.body = body;
      }
    };

    // Output pengujian
    t.after(() => {
      t.diagnostic(
        `${nama} | ${t.passed ? 'BERHASIL' : 'GAGAL'}`
      );
    });

    // Act: menjalankan fungsi asli
    await konfirmasiPembayaranSelesai(req, res);

    // Assert: verifikasi hasil
    assert.equal(res.code, 200);
    assert.equal(res.body.success, true);

    assert.deepEqual(
      query.mock.calls[0].arguments[1],
      ['101', 1]
    );

    assert.equal(sinkron.mock.callCount(), 1);

    assert.deepEqual(
      sinkron.mock.calls[0].arguments,
      [awal, 'TX-101', false, null]
    );

    assert.equal(
      res.body.data.statusPembayaran,
      bayar
    );

    assert.equal(
      res.body.data.statusPesanan,
      pesanan
    );
  });
}