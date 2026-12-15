'use strict';

const db = require('../config/db');
const {
  ambilItemCheckout,
  validasiVoucherCheckout,
} = require('../services/layanan_voucher');

const ambilIdPenjual = (req, res) => {
  if (req.user?.role !== 'Penjual') {
    res.status(403).json({ success: false, message: 'Fitur ini hanya tersedia untuk penjual.' });
    return null;
  }

  const idPenjual = Number(req.user.id);
  if (!Number.isSafeInteger(idPenjual) || idPenjual <= 0) {
    res.status(401).json({ success: false, message: 'Sesi penjual tidak valid.' });
    return null;
  }
  return idPenjual;
};

const validasiVoucher = async (data) => {
  const kodeVoucher = typeof data.kodeVoucher === 'string'
    ? data.kodeVoucher.trim().toUpperCase()
    : '';
  const jenisDiskon = data.jenisDiskon;
  const nilaiMentah = data.nilaiDiskon;
  const kuotaMentah = data.kuota;
  const tanggalBerakhir = typeof data.tanggalBerakhir === 'string'
    ? data.tanggalBerakhir.trim()
    : '';

  if (
    !kodeVoucher ||
    !jenisDiskon ||
    nilaiMentah === undefined ||
    nilaiMentah === null ||
    String(nilaiMentah).trim() === '' ||
    kuotaMentah === undefined ||
    kuotaMentah === null ||
    String(kuotaMentah).trim() === '' ||
    !tanggalBerakhir
  ) {
    return { error: 'Kolom wajib harus diisi.' };
  }
  if (kodeVoucher.length > 50) {
    return { error: 'Kode voucher maksimal 50 karakter.' };
  }
  if (!['Persentase', 'Nominal'].includes(jenisDiskon)) {
    return { error: 'Jenis diskon tidak valid.' };
  }

  const nilaiDiskon = Number(nilaiMentah);
  const kuota = Number(kuotaMentah);
  const minimalBelanja = typeof data.minimalBelanja === 'string' && /^\d+$/.test(data.minimalBelanja.trim())
    ? Number(data.minimalBelanja)
    : data.minimalBelanja;
  if (!Number.isSafeInteger(minimalBelanja) || minimalBelanja < 0 || minimalBelanja > 4294967295) {
    return { error: 'Minimal belanja harus berupa rupiah bulat dari Rp0 sampai Rp4.294.967.295.' };
  }
  if (
    !Number.isFinite(nilaiDiskon) ||
    nilaiDiskon <= 0 ||
    nilaiDiskon > 9999999999.99 ||
    (jenisDiskon === 'Persentase' && nilaiDiskon > 100)
  ) {
    return { error: 'Nilai diskon tidak valid.' };
  }
  if (!Number.isSafeInteger(kuota) || kuota <= 0 || kuota > 2147483647) {
    return { error: 'Kuota harus berupa bilangan bulat positif.' };
  }

  const matchTanggal = tanggalBerakhir.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (!matchTanggal) {
    return { error: 'Tanggal berakhir tidak valid.' };
  }
  const [, tahun, bulan, hari, jam, menit, detik = '00'] = matchTanggal;
  const komponenTanggal = [tahun, bulan, hari, jam, menit, detik].map(Number);
  const tanggalObjek = new Date(Date.UTC(
    komponenTanggal[0],
    komponenTanggal[1] - 1,
    komponenTanggal[2],
    komponenTanggal[3],
    komponenTanggal[4],
    komponenTanggal[5]
  ));
  if (
    tanggalObjek.getUTCFullYear() !== komponenTanggal[0] ||
    tanggalObjek.getUTCMonth() !== komponenTanggal[1] - 1 ||
    tanggalObjek.getUTCDate() !== komponenTanggal[2] ||
    komponenTanggal[3] > 23 ||
    komponenTanggal[4] > 59 ||
    komponenTanggal[5] > 59
  ) {
    return { error: 'Tanggal berakhir tidak valid.' };
  }

  const tanggalSql = `${tahun}-${bulan}-${hari} ${jam}:${menit}:${detik}`;
  const [[hasilTanggal]] = await db.execute(
    'SELECT CAST(? AS DATETIME) > NOW() AS masihBerlaku',
    [tanggalSql]
  );
  if (!hasilTanggal?.masihBerlaku) {
    return { error: 'Tanggal berakhir sudah lewat.' };
  }

  return {
    value: { kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalSql },
  };
};

const tanganiDuplikatKode = (error, res) => {
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: 'Kode voucher sudah digunakan.',
    });
  }
  return null;
};

/**
 * Daftar voucher aktif untuk dipilih Pembeli.
 */
const getVoucherAktif = async (_req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT v.idVoucher, v.idPenjual, v.kodeVoucher, v.jenisDiskon, v.nilaiDiskon, v.minimalBelanja, v.kuota, v.tanggalBerakhir,
              p.namaToko
       FROM Voucher v
       LEFT JOIN Penjual p ON v.idPenjual = p.idPenjual
       WHERE v.statusAktif = 1 AND v.kuota > 0 AND v.tanggalBerakhir >= NOW()
       ORDER BY v.idVoucher ASC`
    );

    const data = rows.map((v) => {
      const nilai = Number(v.nilaiDiskon || 0);
      const isPersen = v.jenisDiskon === 'Persentase';
      const labelNilai = isPersen
        ? `${Math.round(nilai)}%`
        : `Rp ${Math.round(nilai).toLocaleString('id-ID')}`;
      const tanggalFormatted = v.tanggalBerakhir
        ? new Date(v.tanggalBerakhir).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : 'Aktif';

      return {
        id: `vouch-db-${v.idVoucher}`,
        idVoucher: v.idVoucher,
        idPenjual: v.idPenjual,
        code: v.kodeVoucher,
        title: `Potongan ${labelNilai}${v.namaToko ? ` • ${v.namaToko}` : ''}`,
        description: `Diskon ${labelNilai} untuk total menu. Sisa kuota: ${v.kuota}.`,
        discountType: isPersen ? 'percentage' : 'fixed',
        discountValue: nilai,
        minSpend: Number(v.minimalBelanja),
        expiryDate: `s/d ${tanggalFormatted}`,
        tag: v.namaToko || 'Promo MakanDulu',
        kuota: Number(v.kuota),
        isActive: true,
      };
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('[VoucherController.getVoucherAktif] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar voucher aktif.',
    });
  }
};

const validasiVoucherPembeli = async (req, res) => {
  if (req.user?.role !== 'Pembeli') {
    return res.status(403).json({
      success: false,
      message: 'Validasi voucher hanya tersedia untuk pembeli.',
    });
  }
  const idPembeli = Number(req.user.id);
  if (!Number.isSafeInteger(idPembeli) || idPembeli <= 0) {
    return res.status(401).json({ success: false, message: 'Sesi pembeli tidak valid.' });
  }

  try {
    const { kodeVoucher, idVoucher, items } = req.body || {};
    const hasilItem = await ambilItemCheckout(db, items);
    if (hasilItem.error) {
      return res.status(hasilItem.error.status).json({
        success: false,
        code: hasilItem.error.code,
        message: hasilItem.error.message,
      });
    }

    const hasilVoucher = await validasiVoucherCheckout(db, {
      idVoucher,
      kodeVoucher,
      idPenjual: hasilItem.value.idPenjual,
      subtotal: hasilItem.value.subtotal,
    });
    if (hasilVoucher.error) {
      return res.status(hasilVoucher.error.status).json({
        success: false,
        code: hasilVoucher.error.code,
        message: hasilVoucher.error.message,
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        valid: true,
        ...hasilVoucher.value,
      },
    });
  } catch (error) {
    console.error('[VoucherController.validasiVoucherPembeli] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memvalidasi voucher.',
    });
  }
};

const getVoucherPenjual = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;

  try {
    const [rows] = await db.execute(
      `SELECT idVoucher, kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota,
              DATE_FORMAT(tanggalBerakhir, '%Y-%m-%dT%H:%i:%s') AS tanggalBerakhir,
              statusAktif,
              CASE
                WHEN statusAktif = 0 THEN 'Nonaktif'
                WHEN kuota <= 0 THEN 'Habis'
                WHEN tanggalBerakhir < NOW() THEN 'Kedaluwarsa'
                ELSE 'Aktif'
              END AS statusVoucher
       FROM Voucher
       WHERE idPenjual = ?
       ORDER BY idVoucher DESC`,
      [idPenjual]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error('[VoucherController.getVoucherPenjual] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memuat voucher toko.' });
  }
};

const getDetailVoucherPenjual = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;
  const idVoucher = Number(req.params.id);
  if (!Number.isSafeInteger(idVoucher) || idVoucher <= 0) {
    return res.status(400).json({ success: false, message: 'ID voucher tidak valid.' });
  }

  try {
    const [rows] = await db.execute(
      `SELECT idVoucher, kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota,
              DATE_FORMAT(tanggalBerakhir, '%Y-%m-%dT%H:%i:%s') AS tanggalBerakhir,
              statusAktif
       FROM Voucher
       WHERE idVoucher = ? AND idPenjual = ?
       LIMIT 1`,
      [idVoucher, idPenjual]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Voucher tidak ditemukan.' });
    }
    return res.json({ success: true, data: rows[0] });
  } catch (error) {
    console.error('[VoucherController.getDetailVoucherPenjual] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memuat detail voucher.' });
  }
};

const tambahVoucher = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;

  try {
    const hasilValidasi = await validasiVoucher(req.body || {});
    if (hasilValidasi.error) {
      return res.status(400).json({ success: false, message: hasilValidasi.error });
    }
    const { kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalSql } = hasilValidasi.value;
    const [duplikat] = await db.execute(
      'SELECT idVoucher FROM Voucher WHERE idPenjual = ? AND UPPER(kodeVoucher) = ? LIMIT 1',
      [idPenjual, kodeVoucher]
    );
    if (duplikat.length > 0) {
      return res.status(409).json({ success: false, message: 'Kode voucher sudah digunakan.' });
    }

    const [hasil] = await db.execute(
      `INSERT INTO Voucher
         (idPenjual, kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalBerakhir, statusAktif)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [idPenjual, kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalSql]
    );
    return res.status(201).json({
      success: true,
      message: 'Voucher berhasil ditambahkan.',
      data: { idVoucher: hasil.insertId },
    });
  } catch (error) {
    const duplicateResponse = tanganiDuplikatKode(error, res);
    if (duplicateResponse) return duplicateResponse;
    console.error('[VoucherController.tambahVoucher] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal menambahkan voucher.' });
  }
};

const perbaruiVoucher = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;
  const idVoucher = Number(req.params.id);
  if (!Number.isSafeInteger(idVoucher) || idVoucher <= 0) {
    return res.status(400).json({ success: false, message: 'ID voucher tidak valid.' });
  }

  try {
    const hasilValidasi = await validasiVoucher(req.body || {});
    if (hasilValidasi.error) {
      return res.status(400).json({ success: false, message: hasilValidasi.error });
    }
    const { kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalSql } = hasilValidasi.value;
    const [duplikat] = await db.execute(
      `SELECT idVoucher FROM Voucher
       WHERE idPenjual = ? AND UPPER(kodeVoucher) = ? AND idVoucher <> ?
       LIMIT 1`,
      [idPenjual, kodeVoucher, idVoucher]
    );
    if (duplikat.length > 0) {
      return res.status(409).json({ success: false, message: 'Kode voucher sudah digunakan.' });
    }

    const [hasil] = await db.execute(
      `UPDATE Voucher
       SET kodeVoucher = ?, jenisDiskon = ?, nilaiDiskon = ?, minimalBelanja = ?, kuota = ?, tanggalBerakhir = ?
       WHERE idVoucher = ? AND idPenjual = ?`,
      [kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja, kuota, tanggalSql, idVoucher, idPenjual]
    );
    if (hasil.affectedRows === 0) {
      const [rows] = await db.execute(
        'SELECT idVoucher FROM Voucher WHERE idVoucher = ? AND idPenjual = ? LIMIT 1',
        [idVoucher, idPenjual]
      );
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Voucher tidak ditemukan.' });
      }
    }
    return res.json({ success: true, message: 'Perubahan voucher berhasil disimpan.' });
  } catch (error) {
    const duplicateResponse = tanganiDuplikatKode(error, res);
    if (duplicateResponse) return duplicateResponse;
    console.error('[VoucherController.perbaruiVoucher] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui voucher.' });
  }
};

const aturStatusVoucher = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;
  const idVoucher = Number(req.params.id);
  if (!Number.isSafeInteger(idVoucher) || idVoucher <= 0) {
    return res.status(400).json({ success: false, message: 'ID voucher tidak valid.' });
  }
  const { statusAktif } = req.body || {};
  if (typeof statusAktif !== 'boolean') {
    return res.status(400).json({ success: false, message: 'Status voucher tidak valid.' });
  }

  try {
    const [hasil] = await db.execute(
      `UPDATE Voucher
       SET statusAktif = ?
       WHERE idVoucher = ? AND idPenjual = ?
         AND (? = 0 OR (kuota > 0 AND tanggalBerakhir >= NOW()))`,
      [statusAktif ? 1 : 0, idVoucher, idPenjual, statusAktif ? 1 : 0]
    );

    if (hasil.affectedRows === 0) {
      const [rows] = await db.execute(
        `SELECT statusAktif, kuota, (tanggalBerakhir >= NOW()) AS masihBerlaku
         FROM Voucher
         WHERE idVoucher = ? AND idPenjual = ?
         LIMIT 1`,
        [idVoucher, idPenjual]
      );
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Voucher tidak ditemukan.' });
      }
      if (
        statusAktif &&
        (Number(rows[0].kuota) <= 0 || Number(rows[0].masihBerlaku) !== 1)
      ) {
        return res.status(409).json({
          success: false,
          message: Number(rows[0].kuota) <= 0
            ? 'Voucher tidak dapat diaktifkan karena kuotanya habis.'
            : 'Voucher tidak dapat diaktifkan karena sudah kedaluwarsa.',
        });
      }
      if (Number(rows[0].statusAktif) !== Number(statusAktif)) {
        return res.status(409).json({ success: false, message: 'Status voucher berubah. Muat ulang daftar voucher.' });
      }
    }

    return res.json({
      success: true,
      message: `Voucher berhasil ${statusAktif ? 'diaktifkan' : 'dinonaktifkan'}.`,
    });
  } catch (error) {
    console.error('[VoucherController.aturStatusVoucher] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengubah status voucher.' });
  }
};

const hapusVoucher = async (req, res) => {
  const idPenjual = ambilIdPenjual(req, res);
  if (!idPenjual) return;
  const idVoucher = Number(req.params.id);
  if (!Number.isSafeInteger(idVoucher) || idVoucher <= 0) {
    return res.status(400).json({ success: false, message: 'ID voucher tidak valid.' });
  }

  try {
    const [hasil] = await db.execute(
      `UPDATE Voucher
       SET statusAktif = 0
       WHERE idVoucher = ? AND idPenjual = ? AND statusAktif = 1`,
      [idVoucher, idPenjual]
    );
    if (hasil.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Voucher tidak ditemukan atau sudah dihapus.' });
    }
    return res.json({ success: true, message: 'Voucher berhasil dihapus.' });
  } catch (error) {
    console.error('[VoucherController.hapusVoucher] Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal menghapus voucher.' });
  }
};

module.exports = {
  getVoucherAktif,
  validasiVoucherPembeli,
  getVoucherPenjual,
  getDetailVoucherPenjual,
  tambahVoucher,
  perbaruiVoucher,
  aturStatusVoucher,
  hapusVoucher,
};
