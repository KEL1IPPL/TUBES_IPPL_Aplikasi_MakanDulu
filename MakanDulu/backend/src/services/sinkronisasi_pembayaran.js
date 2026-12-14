'use strict';

const db = require('../config/db');
const timer = require('../controller/timer_controller');
const notifikasi = require('./layanan_notifikasi');
const { cekStatusTransaksi, isTransaksiBerhasil, normalisasiWaktuKadaluarsaMidtrans } = require('./layanan_midtrans');
const { batalkanPesananBelumDibayar } = require('./layanan_reservasi_stok');

const { nomorPesanan } = require('./status_pembayaran');
const gagal = (status, message) => Object.assign(new Error(message), { status });

function validasiTransaksi(p, tx, transactionId) {
  if (!p.midtransOrderId || tx.order_id !== p.midtransOrderId ||
      (transactionId && tx.transaction_id !== transactionId)) {
    throw gagal(409, 'ID transaksi Midtrans tidak cocok dengan pesanan.');
  }
  if (!(Number(p.totalBayar) > 0) || Number(tx.gross_amount) !== Number(p.totalBayar) ||
      (tx.currency && tx.currency !== 'IDR')) {
    throw gagal(409, 'Nominal atau mata uang Midtrans tidak cocok.');
  }
}

// Panggil sesudah commit agar SSE dan dashboard membaca status yang sama.
async function kirimTracking(idPesanan) {
  const { emitUpdatePesanan } = require('../controller/tracking_pesanan_controller');
  await emitUpdatePesanan(idPesanan);
}

async function aktifkanPesanan(idPesanan, tx) {
  const conn = await db.getConnection();
  let p;
  let berubah = false;
  const statusPembayaran = tx?.transaction_status === 'settlement' ? 'settlement' : 'Pembayaran Berhasil';
  const statusPesanan = tx ? 'diproses' : 'Menunggu Konfirmasi Penjual';
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT p.idPesanan, p.idPenjual, p.statusPesanan, p.totalHarga, pemb.nama AS namaPembeli,
              b.metodePembayaran, b.statusPembayaran, b.midtransOrderId, b.totalBayar
       FROM Pesanan p JOIN Pembayaran b ON b.idPesanan = p.idPesanan
       LEFT JOIN Pembeli pemb ON pemb.idPembeli = p.idPembeli
       WHERE p.idPesanan = ? FOR UPDATE`, [idPesanan]
    );
    p = rows[0];
    if (!p) throw gagal(404, 'Pesanan tidak ditemukan.');
    if (tx) validasiTransaksi(p, tx);
    else if (Number(p.totalBayar) !== 0) throw gagal(409, 'Tagihan memerlukan verifikasi Midtrans.');

    if (p.statusPesanan === 'Menunggu Pembayaran' && p.statusPembayaran === 'Menunggu Pembayaran') {
      await conn.execute(
        `UPDATE Pembayaran SET statusPembayaran = ?, midtransTransactionId = ?,
                tanggalPembayaran = COALESCE(?, NOW())
         WHERE idPesanan = ?`,
        [statusPembayaran, tx?.transaction_id || null, tx?.settlement_time || null, idPesanan]
      );
      await conn.execute(
        `UPDATE Pesanan SET statusPesanan = ?, batasKonfirmasiAt = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
         WHERE idPesanan = ?`, [statusPesanan, idPesanan]
      );
      berubah = true;
    } else if (statusPembayaran === 'settlement' && p.statusPembayaran === 'Pembayaran Berhasil') {
      // Capture kartu dapat diikuti settlement setelah penjual menerima pesanan.
      await conn.execute(
        `UPDATE Pembayaran SET statusPembayaran = 'settlement', midtransTransactionId = ?
         WHERE idPesanan = ?`, [tx.transaction_id, idPesanan]
      );
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  if (berubah) {
    timer.start_timer(idPesanan, timer.DURASI_KONFIRMASI_MS);
    await notifikasi.kirimNotifikasiPesananMasuk({
      idPesanan, orderNumber: p.midtransOrderId || nomorPesanan(idPesanan),
      idPenjual: p.idPenjual, namaPembeli: p.namaPembeli || 'Pembeli',
      totalHarga: Number(p.totalHarga), metodePembayaran: p.metodePembayaran, isLunas: true,
    });
    await kirimTracking(idPesanan);
  }
  return berubah ? { statusPembayaran, statusPesanan, batasKonfirmasiAt: new Date(Date.now() + timer.DURASI_KONFIRMASI_MS).toISOString() } : null;
}

// DANA memerlukan transaction_id untuk Get Status. ID dari Snap hanya petunjuk
// pencarian. Status, nominal, dan order_id selalu berasal dari server Midtrans.
async function bacaStatusMidtrans(referensi, wajibVerifikasi, metodePembayaran) {
  try {
    return await cekStatusTransaksi(referensi, metodePembayaran);
  } catch (error) {
    if (wajibVerifikasi) throw gagal(503, 'Status transaksi Midtrans belum dapat diverifikasi.');
    return null;
  }
}

async function sinkronkanPembayaran(p, transactionId, wajibVerifikasi = false, statusTerverifikasi = null) {
  const idPesanan = Number(p.idPesanan);
  const referensi = transactionId || p.midtransTransactionId;
  if (!p.midtransOrderId || (!wajibVerifikasi && p.statusPesanan !== 'Menunggu Pembayaran')) return {};
  if (!referensi && /dana/i.test(p.metodePembayaran)) {
    if (wajibVerifikasi) throw gagal(400, 'Transaction ID DANA diperlukan.');
    return {};
  }

  const tx = statusTerverifikasi || await bacaStatusMidtrans(
    referensi || p.midtransOrderId, wajibVerifikasi, p.metodePembayaran
  );
  if (!tx) return {};
  validasiTransaksi(p, tx, referensi);
  const status = tx.transaction_status;
  if (isTransaksiBerhasil(status, tx.fraud_status)) {
    if (String(tx.status_code) !== '200') throw gagal(409, 'Kode pembayaran Midtrans belum berhasil.');
    await aktifkanPesanan(idPesanan, tx);
  } else if (['cancel', 'deny', 'expire'].includes(status)) {
    const hasil = await batalkanPesananBelumDibayar(
      idPesanan, status === 'expire' ? 'Kadaluarsa' : 'Pembayaran Dibatalkan'
    );
    if (hasil.success) await kirimTracking(idPesanan);
  } else {
    if (status === 'pending' && tx.transaction_id && !p.midtransTransactionId) {
      await db.execute(
        `UPDATE Pembayaran SET midtransTransactionId = ?
         WHERE idPesanan = ? AND midtransOrderId = ? AND statusPembayaran = 'Menunggu Pembayaran'
           AND midtransTransactionId IS NULL`, [tx.transaction_id, idPesanan, p.midtransOrderId]
      );
    }
    return { paymentExpiresAt: normalisasiWaktuKadaluarsaMidtrans(tx.expiry_time) };
  }

  const [rows] = await db.execute(
    `SELECT p.statusPesanan, p.batasKonfirmasiAt, b.statusPembayaran, b.tanggalPembayaran,
            TIMESTAMPDIFF(SECOND, NOW(), p.batasKonfirmasiAt) AS sisaDetikDb
     FROM Pesanan p JOIN Pembayaran b ON p.idPesanan = b.idPesanan WHERE p.idPesanan = ?`, [idPesanan]
  );
  return rows[0];
}

module.exports = { bacaStatusMidtrans, aktifkanPesanan, sinkronkanPembayaran };
