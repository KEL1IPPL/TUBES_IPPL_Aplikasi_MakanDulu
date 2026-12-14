'use strict';

const db = require('../config/db');
const { selesaikanPesanan } = require('./konfirmasi_pesanan_controller');

const INTERVAL_PEMERIKSAAN_MS = 5 * 60 * 1000;
let timerScheduler = null;
let pemeriksaanBerjalan = false;

const autoCompletePesanan = async () => {
  if (pemeriksaanBerjalan) return { skipped: true, reason: 'Pemeriksaan sebelumnya belum selesai.' };
  pemeriksaanBerjalan = true;

  try {
    const [rows] = await db.execute(
      `SELECT p.idPesanan
       FROM Pesanan p
       JOIN bukti_pengantaran bp ON bp.idPesanan = p.idPesanan
       JOIN Pembayaran b ON b.idPesanan = p.idPesanan
       WHERE p.statusPesanan = 'Menunggu Konfirmasi Pembeli'
         AND bp.diunggahPada <= DATE_SUB(NOW(), INTERVAL 24 HOUR)
         AND (
           b.statusPembayaran IN ('Pembayaran Berhasil', 'settlement')
           OR (
             UPPER(COALESCE(b.metodePembayaran, '')) NOT LIKE '%NON-COD%'
             AND (
               UPPER(COALESCE(b.metodePembayaran, '')) LIKE '%COD%'
               OR UPPER(COALESCE(b.metodePembayaran, '')) LIKE '%TUNAI%'
             )
           )
         )
       ORDER BY bp.diunggahPada ASC`
    );

    let completed = 0;
    for (const row of rows) {
      try {
        await selesaikanPesanan({ idPesanan: Number(row.idPesanan), otomatis: true });
        completed += 1;
      } catch (error) {
        if (
          error.statusCode === 409 &&
          (error.message.includes('sudah selesai') ||
            error.message.includes('berstatus') ||
            error.message.includes('Status pesanan berubah'))
        ) {
          continue;
        }
        console.error(
          `[controller_auto_complete] Gagal menyelesaikan pesanan #${row.idPesanan}:`,
          error
        );
      }
    }

    if (completed > 0) {
      console.log(`[controller_auto_complete] ${completed} pesanan diselesaikan otomatis.`);
    }
    return { checked: rows.length, completed };
  } catch (error) {
    console.error('[controller_auto_complete.autoCompletePesanan] Pemeriksaan gagal:', error);
    throw error;
  } finally {
    pemeriksaanBerjalan = false;
  }
};

const mulaiSchedulerAutoComplete = () => {
  if (timerScheduler) return;

  const jalankanPemeriksaan = () => {
    autoCompletePesanan().catch((error) => {
      console.error('[controller_auto_complete] Scheduler gagal menjalankan pemeriksaan:', error);
    });
  };

  jalankanPemeriksaan();
  timerScheduler = setInterval(jalankanPemeriksaan, INTERVAL_PEMERIKSAAN_MS);
  if (typeof timerScheduler.unref === 'function') timerScheduler.unref();
  console.log('[controller_auto_complete] Scheduler auto-complete 24 jam aktif (interval 5 menit).');
};

const hentikanSchedulerAutoComplete = () => {
  if (!timerScheduler) return;
  clearInterval(timerScheduler);
  timerScheduler = null;
};

module.exports = {
  INTERVAL_PEMERIKSAAN_MS,
  autoCompletePesanan,
  mulaiSchedulerAutoComplete,
  hentikanSchedulerAutoComplete,
};
