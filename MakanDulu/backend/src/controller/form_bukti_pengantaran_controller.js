'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../config/db');
const layananNotifikasi = require('../services/layanan_notifikasi');

/**
 * Control Object: form_bukti_pengantaran_controller
 *
 * Mengimplementasikan Sequence Diagram Unggah Bukti Pengantaran:
 * MAIN FLOW:
 * - Penjual -> halaman_detail_pesanan: Membuka detail pesanan (sedang diantar) dan menekan tombol "Pesanan Sampai/Unggah Bukti"
 * - halaman_detail_pesanan -> form_bukti_pengantaran_controller: requestFormBukti(idPesanan)
 * - form_bukti_pengantaran_controller -> halaman_form_bukti_pengantaran: menampilkan halaman form bukti pengantaran
 * - Penjual -> halaman_form_bukti_pengantaran: Memilih berkas foto dan menekan tombol "unggah dan kirim"
 * - halaman_form_bukti_pengantaran -> form_bukti_pengantaran_controller: unggah_bukti(file, idPesanan)
 * - form_bukti_pengantaran_controller -> form_bukti_pengantaran_controller: Validasi format berkas foto
 * - form_bukti_pengantaran_controller -> bukti_pengantaran: Simpan bukti -> Bukti berhasil disimpan
 * - form_bukti_pengantaran_controller -> Pesanan: Memperbarui status pesanan -> "Menunggu Konfirmasi Pembeli"
 * - form_bukti_pengantaran_controller -> layanan_notifikasi: Kirim notifikasi status pesanan saat ini (Menunggu Konfirmasi Pembeli)
 *
 * ALTERNATIVE FLOW (#1 Format Berkas Tidak Sesuai):
 * - form_bukti_pengantaran_controller -> form_bukti_pengantaran_controller: Validasi format berkas foto -> Tidak sesuai
 * - form_bukti_pengantaran_controller --> halaman_form_bukti_pengantaran: Menampilkan pesan "Format/Ukuran Berkas Tidak Sesuai"
 */

const UPLOAD_DIR = path.join(__dirname, '../../uploads/bukti-pengantaran');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const hasValidImageSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return isJpeg || isPng || isWebp;
};

/**
 * Self-call pada diagram: Validasi format berkas foto
 */
const validasiFormatBerkasFoto = (file) => {
  if (!file) {
    return {
      valid: false,
      detail: 'Berkas foto belum dipilih. Silakan pilih file foto bukti pengantaran.',
    };
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  if (!ALLOWED_MIME_TYPES.includes(mime) || !ALLOWED_EXTENSIONS.includes(ext)) {
    return {
      valid: false,
      detail: 'Format berkas harus berupa gambar JPG, JPEG, PNG, atau WebP.',
    };
  }

  if (!file.size || file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      detail: `Ukuran berkas maksimal ${(MAX_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0)} MB.`,
    };
  }

  if (!hasValidImageSignature(file.buffer)) {
    return {
      valid: false,
      detail: 'Isi berkas tidak dikenali sebagai foto JPG, PNG, atau WebP yang valid.',
    };
  }

  return { valid: true };
};

/**
 * halaman_detail_pesanan -> form_bukti_pengantaran_controller: requestFormBukti(idPesanan)
 */
const requestFormBukti = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan || req.query.idPesanan);
  if (!idPesanan) {
    return res.status(400).json({
      success: false,
      message: 'ID Pesanan wajib disertakan.',
    });
  }

  try {
    const [rows] = await db.execute(
      `SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.statusPesanan, p.alamatPengantaran, p.catatan,
              p.totalHarga, p.tanggalPemesanan,
              pemb.nama AS customerName, pemb.nomorTelepon AS customerPhone,
              b.metodePembayaran, b.statusPembayaran,
              bp.idBukti, bp.namaFile, bp.pathFile, bp.mimeType, bp.ukuranBerkas, bp.catatanPengantaran, bp.diunggahPada
       FROM Pesanan p
       LEFT JOIN Pembeli pemb ON p.idPembeli = pemb.idPembeli
       LEFT JOIN Pembayaran b ON p.idPesanan = b.idPesanan
       LEFT JOIN bukti_pengantaran bp ON p.idPesanan = bp.idPesanan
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
        message: 'Anda tidak memiliki akses ke pesanan toko lain.',
      });
    }

    const [items] = await db.execute(
      `SELECT dp.idMenu, dp.jumlah AS qty, dp.hargaSatuan AS price, dp.subtotal,
              m.namaMenu AS name, m.modifier
       FROM DetailPesanan dp
       JOIN Menu m ON dp.idMenu = m.idMenu
       WHERE dp.idPesanan = ?`,
      [idPesanan]
    );

    const statusLower = String(pesanan.statusPesanan || '').toLowerCase();
    const bolehUnggahBukti =
      statusLower.includes('antar') || statusLower === 'menunggu konfirmasi pembeli';

    return res.status(200).json({
      success: true,
      message: 'Form bukti pengantaran siap ditampilkan.',
      data: {
        idPesanan: pesanan.idPesanan,
        orderNumber: `MKD-${String(pesanan.idPesanan).padStart(5, '0')}`,
        statusPesanan: pesanan.statusPesanan,
        customerName: pesanan.customerName || 'Pelanggan MakanDulu',
        customerPhone: pesanan.customerPhone || '-',
        customerAddress: pesanan.alamatPengantaran || '',
        catatan: pesanan.catatan || '',
        totalHarga: Number(pesanan.totalHarga || 0),
        metodePembayaran: pesanan.metodePembayaran || 'Midtrans',
        statusPembayaran: pesanan.statusPembayaran || 'Belum Dibayar',
        items,
        bolehUnggahBukti,
        allowedFormats: ['JPG', 'JPEG', 'PNG', 'WEBP'],
        maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
        maxFileSizeMb: 5,
        existingBukti: pesanan.idBukti
          ? {
              idBukti: pesanan.idBukti,
              namaFile: pesanan.namaFile,
              pathFile: pesanan.pathFile,
              mimeType: pesanan.mimeType,
              ukuranBerkas: pesanan.ukuranBerkas,
              catatanPengantaran: pesanan.catatanPengantaran,
              diunggahPada: pesanan.diunggahPada,
            }
          : null,
      },
    });
  } catch (error) {
    console.error('[form_bukti_pengantaran_controller.requestFormBukti] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat form bukti pengantaran.',
    });
  }
};

/**
 * halaman_form_bukti_pengantaran -> form_bukti_pengantaran_controller: unggah_bukti(file, idPesanan)
 */
const unggah_bukti = async (req, res) => {
  const idPesanan = Number(req.params.idPesanan || req.body?.idPesanan);
  const catatanPengantaran = String(req.body?.catatanPengantaran || req.body?.catatan || '').trim();

  if (!idPesanan) {
    return res.status(400).json({
      success: false,
      message: 'ID Pesanan wajib disertakan.',
    });
  }

  // Langkah 1 (Diagram Self-Call): Validasi format berkas foto
  // Alternative Flow #1: Mengembalikan pesan tepat "Format/Ukuran Berkas Tidak Sesuai"
  const check = validasiFormatBerkasFoto(req.file);
  if (!check.valid) {
    return res.status(400).json({
      success: false,
      message: 'Format/Ukuran Berkas Tidak Sesuai',
      detail: check.detail,
    });
  }

  let savedFilePath = null;
  let connection = null;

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
        message: 'Anda tidak memiliki akses untuk mengunggah bukti pesanan toko lain.',
      });
    }

    const statusLower = String(pesanan.statusPesanan || '').toLowerCase();
    if (statusLower.includes('batal') || statusLower.includes('selesai')) {
      return res.status(409).json({
        success: false,
        message: `Pesanan berstatus "${pesanan.statusPesanan}" sehingga tidak dapat diunggah bukti pengantaran.`,
      });
    }

    if (!statusLower.includes('antar') && statusLower !== 'menunggu konfirmasi pembeli') {
      return res.status(400).json({
        success: false,
        message: `Pesanan saat ini berstatus "${pesanan.statusPesanan}". Ubah status ke "Sedang Diantar" terlebih dahulu sebelum mengunggah bukti.`,
      });
    }

    // Tulis berkas foto yang lolos validasi ke disk uploads/bukti-pengantaran
    const ext = path.extname(req.file.originalname || '.jpg').toLowerCase() || '.jpg';
    const namaFile = `bukti-${idPesanan}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    savedFilePath = path.join(UPLOAD_DIR, namaFile);
    await fs.promises.writeFile(savedFilePath, req.file.buffer);
    const pathFile = `/uploads/bukti-pengantaran/${namaFile}`;

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Entity bukti_pengantaran: Simpan bukti -> Bukti berhasil disimpan
    const [buktiResult] = await connection.execute(
      `INSERT INTO bukti_pengantaran
        (idPesanan, idPenjual, namaFile, pathFile, mimeType, ukuranBerkas, catatanPengantaran, diunggahPada)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
        namaFile = VALUES(namaFile),
        pathFile = VALUES(pathFile),
        mimeType = VALUES(mimeType),
        ukuranBerkas = VALUES(ukuranBerkas),
        catatanPengantaran = VALUES(catatanPengantaran),
        diunggahPada = NOW()`,
      [
        idPesanan,
        pesanan.idPenjual,
        namaFile,
        pathFile,
        req.file.mimetype,
        req.file.size,
        catatanPengantaran || null,
      ]
    );

    // Entity Pesanan: Memperbarui status pesanan menjadi "Menunggu Konfirmasi Pembeli"
    const statusBaru = 'Menunggu Konfirmasi Pembeli';
    await connection.execute(
      `UPDATE Pesanan SET statusPesanan = ? WHERE idPesanan = ?`,
      [statusBaru, idPesanan]
    );

    await connection.commit();
    connection.release();
    connection = null;

    // layanan_notifikasi: Kirim notifikasi status pesanan saat ini ("Menunggu Konfirmasi Pembeli")
    await layananNotifikasi.kirimNotifikasiBuktiPengantaran({
      idPesanan,
      idPenjual: pesanan.idPenjual,
      idPembeli: pesanan.idPembeli,
      namaToko: pesanan.namaToko || 'Mitra MakanDulu',
      statusBaru,
      pathFile,
    });

    // Dorong pembaruan real-time ke halaman_status_pesanan_pembeli (SSE)
    let trackingData = null;
    try {
      const trackingCtrl = require('./tracking_pesanan_controller');
      if (trackingCtrl && typeof trackingCtrl.emitUpdatePesanan === 'function') {
        trackingData = (await trackingCtrl.emitUpdatePesanan(idPesanan)) || null;
      }
    } catch {
      // Abaikan jika listener SSE tidak aktif
    }

    return res.status(200).json({
      success: true,
      message: 'Bukti pengantaran berhasil disimpan. Status pesanan diperbarui menjadi "Menunggu Konfirmasi Pembeli".',
      data: {
        idBukti: buktiResult.insertId || null,
        idPesanan,
        orderNumber: `MKD-${String(idPesanan).padStart(5, '0')}`,
        statusPesanan: statusBaru,
        bukti: {
          namaFile,
          pathFile,
          mimeType: req.file.mimetype,
          ukuranBerkas: req.file.size,
          catatanPengantaran: catatanPengantaran || null,
        },
        tracking: trackingData,
      },
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
      connection.release();
    }
    if (savedFilePath) {
      await fs.promises.unlink(savedFilePath).catch(() => {});
    }
    console.error('[form_bukti_pengantaran_controller.unggah_bukti] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal menyimpan bukti pengantaran: ' + error.message,
    });
  }
};

module.exports = {
  ALLOWED_MIME_TYPES,
  ALLOWED_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
  validasiFormatBerkasFoto,
  requestFormBukti,
  unggah_bukti,
};
