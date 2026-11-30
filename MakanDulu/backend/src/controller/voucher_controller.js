'use strict';

const db = require('../config/db');

/**
 * Ambil daftar voucher aktif dari database Voucher untuk ditampilkan ke Pembeli.
 */
const getVoucherAktif = async (_req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT v.idVoucher, v.idPenjual, v.kodeVoucher, v.jenisDiskon, v.nilaiDiskon, v.kuota, v.tanggalBerakhir,
              p.namaToko
       FROM Voucher v
       LEFT JOIN Penjual p ON v.idPenjual = p.idPenjual
       WHERE v.kuota > 0 AND v.tanggalBerakhir >= NOW()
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
        minSpend: 0,
        expiryDate: `s/d ${tanggalFormatted}`,
        tag: v.namaToko || 'Promo MakanDulu',
        kuota: Number(v.kuota),
        isActive: true,
      };
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error('[VoucherController.getVoucherAktif] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar voucher aktif.',
    });
  }
};

module.exports = {
  getVoucherAktif,
};
