const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const { snap } = require('../src/services/layanan_midtrans');
const notif = require('../src/services/layanan_notifikasi');
const timer = require('../src/controller/timer_controller');
const tracking = require('../src/controller/tracking_pesanan_controller');

const {
    notifikasiMidtrans 
}= require('../src/controller/pemesanan_controller');

const kasus = [
  [
    1,
    'Gagal',
    'deny',
    'Pembayaran Dibatalkan',
    'Dibatalkan'
  ],
  [
    2,
    'Kedaluwarsa',
    'expire',
    'Kadaluarsa',
    'Dibatalkan'
  ],
  [
    3,
    'Berhasil',
    'settlement',
    'settlement',
    'diproses'
  ]
];

// Eksekusi setiap path
for (const [id, nama, status, bayar, pesanan] of kasus) {

  test(`Path ${id} - Pembayaran ${nama}`, async (t) => {

    // Data request Midtrans
    const body = {
      order_id: 'MKD-00101',
      transaction_id: 'TX-101'
    };

    // Data awal pesanan
    const data = {
      idPesanan: 101,
      idPembeli: 1,
      idPenjual: 7,
      midtransOrderId: body.order_id,
      metodePembayaran: 'GoPay',
      totalBayar: 47000,
      totalHarga: 47000,
      statusPembayaran: 'Menunggu Pembayaran',
      statusPesanan: 'Menunggu Pembayaran'
    };

    // Simulasi response dari server Midtrans
    const cek = t.mock.method(
      snap.transaction,
      'status',
      async () => ({
        ...body,
        transaction_status: status,
        status_code: status === 'settlement' ? '200' : '202',
        gross_amount: '47000.00',
        currency: 'IDR',
        fraud_status: 'accept'
      })
    );

    // Simulasi koneksi database
    const conn = {
      beginTransaction() {},

      commit: t.mock.fn(),

      rollback: t.mock.fn(),

      release() {},

      async execute(sql, args) {

        // Simulasi pengambilan detail pesanan
        if (sql.includes('FROM DetailPesanan')) {
          return [[]];
        }

        // Simulasi SELECT database
        if (sql.includes('SELECT')) {
          return [[{ ...data }]];
        }

        // Simulasi perubahan status pembayaran
        if (sql.includes('UPDATE Pembayaran')) {
          data.statusPembayaran = args[0];
        }

        // Simulasi perubahan status pesanan
        else if (sql.includes('UPDATE Pesanan')) {
          data.statusPesanan =
            sql.includes("statusPesanan = 'Dibatalkan'")
              ? 'Dibatalkan'
              : args[0];
        }

        else {
          throw new Error('SQL tidak dikenali');
        }

        return [{ affectedRows: 1 }];
      }
    };

    t.mock.method(
      db,
      'execute',
      async () => [[{ ...data }]]
    );

    t.mock.method(
      db,
      'getConnection',
      async () => conn
    );

    t.mock.method(
      timer,
      'start_timer',
      () => {}
    );

    t.mock.method(
      tracking,
      'emitUpdatePesanan',
      async () => {}
    );

    t.mock.method(
      notif,
      'kirimNotifikasiPesananMasuk',
      async () => {}
    );

    t.mock.method(
      notif,
      'kirimNotifikasiPembayaranDibatalkan',
      async () => {}
    );

    const res = {
      status(code) {
        this.code = code;
        return this;
      },

      json(value) {
        this.body = value;
      }
    };

    t.after(() => {
      t.diagnostic(
        `Path ${id} | ${t.passed ? 'BERHASIL' : 'GAGAL'} | ` +
        `Harapan: ${bayar}, ${pesanan} | ` +
        `Aktual: ${data.statusPembayaran}, ${data.statusPesanan}`
      );
    });

    await notifikasiMidtrans({ body }, res);

    assert.equal(res.code, 200);
    assert.equal(res.body.success, true);
    assert.equal(cek.mock.callCount(), 1);

    assert.equal(
      cek.mock.calls[0].arguments[0],
      body.transaction_id
    );

    assert.equal(conn.commit.mock.callCount(), 1);
    assert.equal(conn.rollback.mock.callCount(), 0);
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
    