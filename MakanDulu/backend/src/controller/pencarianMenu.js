const db = require('../config/db');
const searchMenu = async (req, res) => {
  const search = String(req.query.search || '').trim();

  if (!search) {
    return res.status(400).json({
      success: false,
      message: 'Kata pencarian wajib diisi.',
    });
  }

  try {
    const [rows] = await db.execute(
      `SELECT m.idMenu, m.idPenjual, m.namaMenu, m.harga, m.kategori, m.foto, m.deskripsi,
              p.statusToko, m.stok
       FROM Menu m
       JOIN Penjual p ON p.idPenjual = m.idPenjual
       WHERE m.namaMenu LIKE ?
       AND m.statusAktif = TRUE
       ORDER BY m.namaMenu ASC`,
      [`%${search}%`]
    );

    return res.json({
      success: true,
      data: rows.map((menu) => ({
        ...menu,
        statusToko: Boolean(menu.statusToko),
        isAvailable: Boolean(menu.statusToko) && Number(menu.stok) > 0,
      })),
    });
  } catch (error) {
    console.error('[searchMenu] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mencari menu.',
    });
  }
};
module.exports = { searchMenu };
