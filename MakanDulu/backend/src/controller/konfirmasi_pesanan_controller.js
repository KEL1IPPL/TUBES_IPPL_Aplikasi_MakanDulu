'use strict';

const db = require('../config/db');
const layananNotifikasi = require('../services/layanan_notifikasi');

const STATUS_MENUNGGU_KONFIRMASI = 'Menunggu Konfirmasi Pembeli';
const STATUS_PESANAN_SELESAI = 'Pesanan Selesai';

const buatError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isMetodeCOD = (metode = '') => {
  const upper = String(metode || '').toUpperCase();
  return !upper.includes('NON-COD') && (upper === 'COD' || upper.startsWith('COD') || upper.includes('TUNAI'));
};

/**
 * Selesaikan pesanan dan cairkan pembayaran non-COD dalam satu transaksi.
 * Worker otomatis menggunakan fungsi yang sama agar jalur manual dan otomatis konsisten.
 */
const selesaikanPesanan = async ({ idPesanan, idPembeli = null, otomatis = false }) => {
  const connection = await db.getConnection();
  let notifikasiPesanan = null;
  let hasil;

  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.statusPesanan,
              b.idPembayaran, b.metodePembayaran, b.statusPembayaran, b.totalBayar,
              bp.diunggahPada, penj.namaToko, pemb.nama AS namaPembeli
       FROM Pesanan p
       LEFT JOIN Pembayaran b ON b.idPesanan = p.idPesanan
       LEFT JOIN bukti_pengantaran bp ON bp.idPesanan = p.idPesanan
       LEFT JOIN Penjual penj ON penj.idPenjual = p.idPenjual
       LEFT JOIN Pembeli pemb ON pemb.idPembeli = p.idPembeli
       WHERE p.idPesanan = ?
       FOR UPDATE`,
      [idPesanan]
    );

    if (rows.length === 0) {
      throw buatError(404, 'Pesanan tidak ditemukan.');
    }

    const pesanan = rows[0];
    if (idPembeli !== null && Number(pesanan.idPembeli) !== Number(idPembeli)) {
      throw buatError(403, 'Anda tidak memiliki akses untuk mengonfirmasi pesanan ini.');
    }
    if (pesanan.statusPesanan === STATUS_PESANAN_SELESAI) {
      throw buatError(409, 'Pesanan sudah selesai dan tidak dapat dikonfirmasi kembali.');
    }
    if (pesanan.statusPesanan !== STATUS_MENUNGGU_KONFIRMASI) {
      throw buatError(
        409,
        `Pesanan berstatus "${pesanan.statusPesanan}" dan belum dapat dikonfirmasi sebagai diterima.`
      );
    }
    if (!pesanan.diunggahPada) {
      throw buatError(409, 'Bukti pengantaran belum tersedia untuk pesanan ini.');
    }
    if (!pesanan.idPembayaran) {
      throw buatError(409, 'Data pembayaran pesanan tidak ditemukan.');
    }

    const cod = isMetodeCOD(pesanan.metodePembayaran);
    if (!cod && pesanan.statusPembayaran !== 'Pembayaran Berhasil') {
      throw buatError(409, 'Pembayaran belum berhasil diproses sehingga dana belum dapat diteruskan.');
    }

    let statusPencairan = 'Tidak diperlukan (COD)';
    let jumlahDicairkan = 0;
    if (!cod) {
      const jumlah = Number(pesanan.totalBayar);
      if (!Number.isFinite(jumlah) || jumlah < 0) {
        throw buatError(409, 'Jumlah pembayaran tidak valid untuk diproses.');
      }

      const [pencairanRows] = await connection.execute(
        `SELECT idPencairan
         FROM PencairanPenjual
         WHERE idPembayaran = ?
         FOR UPDATE`,
        [pesanan.idPembayaran]
      );

      if (pencairanRows.length > 0) {
        statusPencairan = 'Berhasil';
      } else {
        await connection.execute(
          `INSERT INTO PencairanPenjual (idPembayaran, idPenjual, jumlah, tanggalPencairan)
           VALUES (?, ?, ?, NOW())`,
          [pesanan.idPembayaran, pesanan.idPenjual, jumlah]
        );
        await connection.execute(
          `INSERT INTO SaldoPenjual (idPenjual, saldo)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE saldo = saldo + VALUES(saldo)`,
          [pesanan.idPenjual, jumlah]
        );
        statusPencairan = 'Berhasil';
      }
      jumlahDicairkan = jumlah;
    }

    const [updateResult] = await connection.execute(
      `UPDATE Pesanan
       SET statusPesanan = ?
       WHERE idPesanan = ? AND statusPesanan = ?`,
      [STATUS_PESANAN_SELESAI, idPesanan, STATUS_MENUNGGU_KONFIRMASI]
    );
    if (updateResult.affectedRows !== 1) {
      throw buatError(409, 'Status pesanan berubah. Muat ulang pesanan sebelum mencoba kembali.');
    }

    await connection.commit();
    hasil = {
      idPesanan: Number(pesanan.idPesanan),
      statusPesanan: STATUS_PESANAN_SELESAI,
      statusPembayaran: pesanan.statusPembayaran,
      statusPencairan,
      jumlahDicairkan,
      idPembeli: Number(pesanan.idPembeli),
      idPenjual: Number(pesanan.idPenjual),
      namaToko: pesanan.namaToko || 'Mitra MakanDulu',
      namaPembeli: pesanan.namaPembeli || 'Pembeli',
    };
  } catch (error) {
    await connection.rollback().catch((rollbackError) => {
      console.error('[konfirmasi_pesanan_controller] Gagal membatalkan transaksi:', rollbackError);
    });
    throw error;
  } finally {
    connection.release();
  }

  notifikasiPesanan = await layananNotifikasi.kirimNotifikasiPesananSelesai({
    idPesanan: hasil.idPesanan,
    idPenjual: hasil.idPenjual,
    idPembeli: hasil.idPembeli,
    namaToko: hasil.namaToko,
    namaPembeli: hasil.namaPembeli,
    otomatis,
  });

  try {
    const { emitUpdatePesanan } = require('./tracking_pesanan_controller');
    await emitUpdatePesanan(hasil.idPesanan);
  } catch (error) {
    console.warn('[konfirmasi_pesanan_controller] Gagal mengirim update tracking:', error.message);
  }

  return { ...hasil, notifikasi: notifikasiPesanan };
};

const proses_konfirmasi = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan || req.body?.idPesanan);
  if (!Number.isSafeInteger(idPesanan) || idPesanan <= 0) {
    return res.status(400).json({ success: false, message: 'ID Pesanan wajib berupa angka positif.' });
  }
  if (req.user?.role !== 'Pembeli' || !req.user?.id) {
    return res.status(403).json({ success: false, message: 'Hanya Pembeli yang dapat mengonfirmasi penerimaan pesanan.' });
  }

  try {
    const data = await selesaikanPesanan({ idPesanan, idPembeli: req.user.id });
    return res.status(200).json({
      success: true,
      message: 'Pesanan berhasil dikonfirmasi dan diselesaikan.',
      data,
    });
  } catch (error) {
    console.error('[konfirmasi_pesanan_controller.proses_konfirmasi] Error:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Gagal memproses konfirmasi pesanan.',
    });
  }
};

module.exports = {
  proses_konfirmasi,
  selesaikanPesanan,
};
