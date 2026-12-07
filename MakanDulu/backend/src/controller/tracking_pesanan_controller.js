'use strict';

const { EventEmitter } = require('events');
const db = require('../config/db');
const timerController = require('./timer_controller');
const layananNotifikasi = require('../services/layanan_notifikasi');
const { cekStatusTransaksi } = require('../services/layanan_midtrans');
const {
  batalkanPesananBelumDibayar,
  tandaiReservasiStokTerpakai,
} = require('../services/layanan_reservasi_stok');

/**
 * Control Object: tracking_pesanan_controller
 *
 * Mengimplementasikan Diagram Sequence Tracking Pesanan:
 * 1. Top Flow (Pembeli membuka menu "Pesanan Saya"):
 *    - halaman_status_pesanan -> tracking_pesanan_controller: lihat status pesanan -> getStatusPesanan(idPesanan) -> Entity Pesanan
 *    - mengembalikan status pesanan terkini & indikator progress bar (Dibuat - Disiapkan - Diantar - Selesai)
 * 2. Bottom Flow (Penjual mengubah status dari "Disiapkan" menjadi "Sedang Diantar"):
 *    - halaman_dashboard_penjual -> tracking_pesanan_controller: Meminta pembaruan status pesanan terkini
 *    - tracking_pesanan_controller -> Pesanan: Memperbarui status pesanan terkini -> Mengembalikan status pesanan terkini
 *    - tracking_pesanan_controller -> halaman_status_pesanan: Menampilkan indikator progress bar
 */

const trackingEvents = new EventEmitter();
trackingEvents.setMaxListeners(100);

const buildProgressBar = (statusPesanan = '') => {
  const s = String(statusPesanan || '').toLowerCase();

  if (s.includes('batal') || s.includes('tolak')) {
    return {
      currentStage: 'Dibatalkan',
      progressPersen: 0,
      isCancelled: true,
      steps: [
        { key: 'dibuat', label: 'Dibuat', done: true, active: false },
        { key: 'disiapkan', label: 'Disiapkan', done: false, active: false },
        { key: 'diantar', label: 'Diantar', done: false, active: false },
        { key: 'selesai', label: 'Selesai', done: false, active: false },
      ],
    };
  }

  let activeIdx = 0; // Dibuat
  let currentStage = 'Dibuat';
  let progressPersen = 25;

  if (s.includes('selesai')) {
    activeIdx = 3;
    currentStage = 'Selesai';
    progressPersen = 100;
  } else if (s.includes('menunggu konfirmasi pembeli')) {
    activeIdx = 2;
    currentStage = 'Menunggu Konfirmasi Pembeli';
    progressPersen = 85;
  } else if (s.includes('antar')) {
    activeIdx = 2;
    currentStage = 'Diantar';
    progressPersen = 75;
  } else if (s.includes('siap') || s.includes('terima')) {
    activeIdx = 1;
    currentStage = 'Disiapkan';
    progressPersen = 50;
  } else if (s.includes('menunggu pembayaran')) {
    activeIdx = 0;
    currentStage = 'Dibuat';
    progressPersen = 15;
  }

  const stageLabels = [
    { key: 'dibuat', label: 'Dibuat' },
    { key: 'disiapkan', label: 'Disiapkan' },
    { key: 'diantar', label: 'Diantar' },
    { key: 'selesai', label: 'Selesai' },
  ];

  return {
    currentStage,
    progressPersen,
    isCancelled: false,
    steps: stageLabels.map((st, idx) => ({
      key: st.key,
      label: st.label,
      done: idx <= activeIdx,
      active: idx === activeIdx,
    })),
  };
};

const queryDetailPesananTracking = async (idPesanan) => {
  const querySql = `
    SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.tanggalPemesanan, p.alamatPengantaran,
           p.catatan, p.statusPesanan, p.batasKonfirmasiAt,
           TIMESTAMPDIFF(SECOND, NOW(), p.batasKonfirmasiAt) AS sisaDetikDb,
           p.dikonfirmasiAt, p.totalHarga, p.totalDiskon, p.kodeVoucher,
           b.idPembayaran, b.midtransOrderId, b.metodePembayaran, b.statusPembayaran, b.totalBayar, b.tanggalPembayaran,
           penj.namaToko, penj.alamatToko,
           bp.idBukti, bp.pathFile AS buktiPathFile, bp.catatanPengantaran AS buktiCatatanPengantaran, bp.diunggahPada AS buktiDiunggahPada
    FROM Pesanan p
    LEFT JOIN Pembayaran b ON p.idPesanan = b.idPesanan
    LEFT JOIN Penjual penj ON p.idPenjual = penj.idPenjual
    LEFT JOIN bukti_pengantaran bp ON p.idPesanan = bp.idPesanan
    WHERE p.idPesanan = ?`;

  const [rows] = await db.execute(querySql, [idPesanan]);
  if (rows.length === 0) return null;

  let pesanan = rows[0];

  // Sinkronisasi Midtrans bila masih Menunggu Pembayaran
  if (
    pesanan.statusPesanan === 'Menunggu Pembayaran' &&
    pesanan.statusPembayaran === 'Menunggu Pembayaran' &&
    pesanan.midtransOrderId
  ) {
    let tx;
    try {
      tx = await cekStatusTransaksi(pesanan.midtransOrderId);
    } catch (error) {
      console.warn('[TrackingPesananController] Status Midtrans belum tersedia:', error.message);
    }

    const txStatus = tx?.transaction_status;
    const fraud = tx?.fraud_status;
    if (txStatus) {
      if (txStatus === 'settlement' || (txStatus === 'capture' && fraud === 'accept')) {
        const connection = await db.getConnection();
        let transactionStarted = false;
        try {
          await connection.beginTransaction();
          transactionStarted = true;
          const [currentRows] = await connection.execute(
            `SELECT p.statusPesanan, p.batasKonfirmasiAt, b.statusPembayaran
             FROM Pesanan p
             JOIN Pembayaran b ON b.idPesanan = p.idPesanan
             WHERE p.idPesanan = ?
             FOR UPDATE`,
            [idPesanan]
          );
          const current = currentRows[0];
          let shouldStartTimer = false;
          if (
            current &&
            !['Dibatalkan', 'Dibatalkan Otomatis'].includes(current.statusPesanan) &&
            ['Menunggu Pembayaran', 'Pembayaran Berhasil'].includes(current.statusPembayaran)
          ) {
            await connection.execute(
              `UPDATE Pembayaran
               SET statusPembayaran = 'Pembayaran Berhasil', tanggalPembayaran = NOW()
               WHERE idPesanan = ?`,
              [idPesanan]
            );
            if (current.statusPesanan === 'Menunggu Pembayaran') {
              await connection.execute(
                `UPDATE Pesanan
                 SET statusPesanan = 'Menunggu Konfirmasi Penjual',
                     batasKonfirmasiAt = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
                 WHERE idPesanan = ?`,
                [idPesanan]
              );
              shouldStartTimer = true;
            } else if (
              current.statusPesanan === 'Menunggu Konfirmasi Penjual' &&
              !current.batasKonfirmasiAt
            ) {
              await connection.execute(
                `UPDATE Pesanan
                 SET batasKonfirmasiAt = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
                 WHERE idPesanan = ?`,
                [idPesanan]
              );
              shouldStartTimer = true;
            }
            await tandaiReservasiStokTerpakai(connection, idPesanan);
          }
          await connection.commit();
          transactionStarted = false;
          if (shouldStartTimer) {
            timerController.start_timer(idPesanan, timerController.DURASI_KONFIRMASI_MS);
          }
        } catch (error) {
          if (transactionStarted) await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
        const [refreshed] = await db.execute(querySql, [idPesanan]);
        pesanan = refreshed[0];
      } else if (['cancel', 'deny', 'expire'].includes(txStatus)) {
        const stBayar = txStatus === 'expire' ? 'Kadaluarsa' : 'Pembayaran Dibatalkan';
        await batalkanPesananBelumDibayar(idPesanan, stBayar);
        const [refreshed] = await db.execute(querySql, [idPesanan]);
        pesanan = refreshed[0];
      }
    }
  }

  // Cek batas konfirmasi 10 menit
  if (
    pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual' &&
    pesanan.batasKonfirmasiAt &&
    Number(pesanan.sisaDetikDb ?? 0) <= 0
  ) {
    const { autoCancelPesanan } = require('./pesanan_controller');
    await autoCancelPesanan(idPesanan);
    const [refreshed] = await db.execute(querySql, [idPesanan]);
    pesanan = refreshed[0];
  }

  const [items] = await db.execute(
    `SELECT dp.idDetailPesanan, dp.idMenu, dp.jumlah, dp.hargaSatuan, dp.subtotal,
            m.namaMenu, m.modifier, COALESCE(m.fotoUrl, m.foto) AS fotoUrl
     FROM DetailPesanan dp
     JOIN Menu m ON dp.idMenu = m.idMenu
     WHERE dp.idPesanan = ?`,
    [idPesanan]
  );

  const remainingSeconds =
    pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual'
      ? timerController.getSisaDetik(pesanan.idPesanan, Math.max(0, Number(pesanan.sisaDetikDb ?? 0)))
      : 0;
  const batasIsoUtc =
    pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual' && pesanan.batasKonfirmasiAt
      ? new Date(Date.now() + remainingSeconds * 1000).toISOString()
      : null;

  return {
    ...pesanan,
    batasKonfirmasiAt: batasIsoUtc,
    orderNumber: `MKD-${String(pesanan.idPesanan).padStart(5, '0')}`,
    remainingSeconds,
    items,
    podImageUrl: pesanan.buktiPathFile || null,
    buktiPengantaran: pesanan.idBukti
      ? {
          idBukti: pesanan.idBukti,
          pathFile: pesanan.buktiPathFile,
          catatanPengantaran: pesanan.buktiCatatanPengantaran || null,
          diunggahPada: pesanan.buktiDiunggahPada,
        }
      : null,
    progressBar: buildProgressBar(pesanan.statusPesanan),
  };
};

const emitUpdatePesanan = async (idPesanan) => {
  try {
    const data = await queryDetailPesananTracking(Number(idPesanan));
    if (data) {
      trackingEvents.emit(`pesanan:${Number(idPesanan)}`, data);
    }
    return data;
  } catch (err) {
    console.warn('[tracking_pesanan_controller.emitUpdatePesanan] Error:', err.message);
    return null;
  }
};

/**
 * Top Flow Diagram:
 * halaman_status_pesanan -> tracking_pesanan controller: lihat status pesanan -> getStatusPesanan(idPesanan) -> Pesanan
 */
const getStatusPesanan = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan || req.query.idPesanan);
  if (!idPesanan) {
    return res.status(400).json({
      success: false,
      message: 'ID Pesanan wajib disertakan.',
    });
  }

  try {
    const data = await queryDetailPesananTracking(idPesanan);
    if (!data) {
      return res.status(404).json({
        success: false,
        message: 'Pesanan tidak ditemukan.',
      });
    }

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error('[tracking_pesanan_controller.getStatusPesanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil status pesanan terkini.',
    });
  }
};

/**
 * Mengambil pesanan aktif terbaru milik Pembeli ketika membuka menu "Pesanan Saya"
 */
const getPesananAktifPembeliTracking = async (req, res) => {
  const idPembeli = req.user?.role === 'Pembeli' ? req.user.id : req.query.idPembeli;
  if (!idPembeli) {
    return res.status(200).json({ success: true, data: null });
  }

  try {
    const [rows] = await db.execute(
      `SELECT idPesanan
       FROM Pesanan
       WHERE idPembeli = ?
         AND (
           statusPesanan IN ('Menunggu Pembayaran', 'Menunggu Konfirmasi Penjual', 'Pesanan Diterima oleh Penjual', 'Sedang Disiapkan', 'Pesanan Disiapkan', 'Sedang Diantar', 'Pesanan Diantar', 'Menunggu Konfirmasi Pembeli')
           OR (statusPesanan = 'Dibatalkan Otomatis' AND tanggalPemesanan >= DATE_SUB(NOW(), INTERVAL 30 MINUTE))
         )
       ORDER BY idPesanan DESC
       LIMIT 1`,
      [idPembeli]
    );

    if (rows.length === 0) {
      return res.status(200).json({ success: true, data: null });
    }

    const data = await queryDetailPesananTracking(rows[0].idPesanan);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error('[tracking_pesanan_controller.getPesananAktifPembeliTracking] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat pesanan aktif pembeli.',
    });
  }
};

/**
 * Bottom Flow Diagram:
 * Penjual -> halaman_dashboard_penjual: Mengubah status pesanan dari "Disiapkan" menjadi "Sedang Diantar"
 * -> tracking_pesanan_controller: Meminta pembaruan status pesanan terkini
 * -> Pesanan: Memperbarui status pesanan terkini -> Mengembalikan status pesanan terkini
 * -> halaman_status_pesanan: Menampilkan indikator progress bar
 */
const perbaruiStatusPesanan = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan || req.body?.idPesanan);
  const statusInput = String(req.body?.statusBaru || req.body?.statusPesanan || 'Sedang Diantar').trim();

  if (!idPesanan) {
    return res.status(400).json({
      success: false,
      message: 'ID Pesanan wajib disertakan.',
    });
  }

  let statusTarget = 'Sedang Diantar';
  const lower = statusInput.toLowerCase();
  if (lower.includes('selesai')) statusTarget = 'Pesanan Selesai';
  else if (lower.includes('antar')) statusTarget = 'Sedang Diantar';
  else if (lower.includes('siap')) statusTarget = 'Sedang Disiapkan';

  try {
    const [rows] = await db.execute(
      `SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.statusPesanan, penj.namaToko
       FROM Pesanan p
       LEFT JOIN Penjual penj ON p.idPenjual = penj.idPenjual
       WHERE p.idPesanan = ?`,
      [idPesanan]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pesanan tidak ditemukan.',
      });
    }

    const pesanan = rows[0];
    if (req.user?.role === 'Penjual' && Number(pesanan.idPenjual) !== Number(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki akses untuk memperbarui pesanan toko lain.',
      });
    }

    const statusSaatIniLower = String(pesanan.statusPesanan || '').toLowerCase();
    if (statusSaatIniLower.includes('batal')) {
      return res.status(409).json({
        success: false,
        message: 'Pesanan yang telah dibatalkan tidak dapat diperbarui statusnya.',
      });
    }

    if (statusTarget === 'Sedang Diantar' && !statusSaatIniLower.includes('siap') && !statusSaatIniLower.includes('terima') && !statusSaatIniLower.includes('antar')) {
      return res.status(400).json({
        success: false,
        message: `Pesanan berada pada status "${pesanan.statusPesanan}". Harus berada pada status "Disiapkan" terlebih dahulu sebelum diubah menjadi "Sedang Diantar".`,
      });
    }

    // tracking_pesanan_controller -> Pesanan: Memperbarui status pesanan terkini
    await db.execute(
      `UPDATE Pesanan SET statusPesanan = ? WHERE idPesanan = ?`,
      [statusTarget, idPesanan]
    );

    // Pesanan -> tracking_pesanan_controller: Mengembalikan status pesanan terkini & indikator progress bar
    const dataTerkini = await queryDetailPesananTracking(idPesanan);

    await layananNotifikasi.kirimNotifikasiPembaruanStatus({
      idPesanan,
      idPenjual: pesanan.idPenjual,
      idPembeli: pesanan.idPembeli,
      namaToko: pesanan.namaToko || 'Mitra MakanDulu',
      statusBaru: statusTarget,
    });

    // Dorong pembaruan progress bar seketika ke halaman_status_pesanan (SSE tanpa polling interval)
    if (dataTerkini) {
      trackingEvents.emit(`pesanan:${idPesanan}`, dataTerkini);
    }

    return res.status(200).json({
      success: true,
      message: `Status pesanan berhasil diperbarui menjadi "${statusTarget}".`,
      data: dataTerkini,
    });
  } catch (error) {
    console.error('[tracking_pesanan_controller.perbaruiStatusPesanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status pesanan: ' + error.message,
    });
  }
};

/**
 * Push real-time SSE untuk halaman_status_pesanan saat pesanan belum selesai.
 * Hanya mendorong update ketika ada perubahan status oleh penjual/sistem (bukan polling berkala).
 */
const streamStatusPesanan = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan);
  if (!idPesanan) {
    return res.status(400).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const eventName = `pesanan:${idPesanan}`;
  const listener = (payload) => {
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      const lower = String(payload?.statusPesanan || '').toLowerCase();
      if (lower.includes('selesai') || lower.includes('batal')) {
        trackingEvents.off(eventName, listener);
        res.end();
      }
    } catch {
      trackingEvents.off(eventName, listener);
    }
  };

  trackingEvents.on(eventName, listener);

  // Kirim snapshot awal status terkini sekali saja saat koneksi terbuka
  try {
    const initial = await queryDetailPesananTracking(idPesanan);
    if (initial) {
      res.write(`data: ${JSON.stringify(initial)}\n\n`);
      const lower = String(initial.statusPesanan || '').toLowerCase();
      if (lower.includes('selesai') || lower.includes('batal')) {
        trackingEvents.off(eventName, listener);
        return res.end();
      }
    }
  } catch {
    // Abaikan error snapshot awal
  }

  req.on('close', () => {
    trackingEvents.off(eventName, listener);
  });
};

module.exports = {
  buildProgressBar,
  getStatusPesanan,
  getPesananAktifPembeliTracking,
  perbaruiStatusPesanan,
  streamStatusPesanan,
  emitUpdatePesanan,
};
