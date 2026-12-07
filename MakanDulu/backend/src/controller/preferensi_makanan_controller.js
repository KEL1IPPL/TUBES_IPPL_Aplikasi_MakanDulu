const db = require('../config/db');

const isStringArray = (value) =>
  Array.isArray(value) &&
  value.length <= 50 &&
  value.every((item) => typeof item === 'string' && item.trim().length > 0);

const simpanPreferensiMakanan = async (req, res) => {
  const idPembeli = req.user?.id;
  const userRole = req.user?.role;

  if (!idPembeli || userRole !== 'Pembeli') {
    return res.status(403).json({
      success: false,
      message: 'Hanya Pembeli yang dapat menyimpan preferensi makanan.',
    });
  }

  // Dukung format bahasa Inggris maupun bahasa Indonesia
  const body = req.body || {};
  const toArray = (value) => Array.isArray(value) ? value : [value];
  const tastes = toArray(body.tastes ?? body.rasaFavorit ?? []);
  const categories = toArray(body.categories ?? body.kategoriFavorit ?? []);
  const dietary = toArray(body.dietary ?? body.polaMakan ?? []);

  if (![tastes, categories, dietary].every(isStringArray)) {
    return res.status(400).json({
      success: false,
      message: 'Preferensi harus berupa daftar teks dengan maksimal 50 pilihan per kategori.',
    });
  }

  const normalizedTastes = tastes.map((item) => item.trim());
  const normalizedCategories = categories.map((item) => item.trim());
  const normalizedDietary = dietary.map((item) => item.trim());

  try {
    // 5. simpan data -> Entity PreferensiMakanan
    const [result] = await db.execute(
      `INSERT INTO PreferensiMakanan
        (idPembeli, rasaFavorit, kategoriFavorit, polaMakan, waktuDiubah)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE
        rasaFavorit = VALUES(rasaFavorit),
        kategoriFavorit = VALUES(kategoriFavorit),
        polaMakan = VALUES(polaMakan),
        waktuDiubah = CURRENT_TIMESTAMP`,
      [
        idPembeli,
        JSON.stringify(normalizedTastes),
        JSON.stringify(normalizedCategories),
        JSON.stringify(normalizedDietary),
      ]
    );

    // 6. data disimpan
    const [rows] = await db.execute(
      `SELECT idPreferensi, idPembeli, rasaFavorit, kategoriFavorit, polaMakan, waktuDiubah
       FROM PreferensiMakanan
       WHERE idPembeli = ?`,
      [idPembeli]
    );

    const preference = rows[0] || {};
    return res.status(result.insertId ? 201 : 200).json({
      success: true,
      message: 'Preferensi makanan berhasil disimpan.',
      data: {
        idPreferensi: preference.idPreferensi,
        idPembeli: preference.idPembeli,
        tastes: normalizedTastes,
        categories: normalizedCategories,
        dietary: normalizedDietary,
        updatedAt: preference.waktuDiubah,
      },
    });
  } catch (error) {
    console.error('[simpanPreferensiMakanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal menyimpan preferensi makanan ke database.',
    });
  }
};


const lewatiPreferensiMakanan = async (req, res) => {
  const idPembeli = req.user?.id;
  if (!idPembeli || req.user?.role !== 'Pembeli') {
    return res.status(403).json({
      success: false,
      message: 'Hanya Pembeli yang dapat melewati pemilihan preferensi.',
    });
  }

  try {
    await db.execute(
      'DELETE FROM PreferensiMakanan WHERE idPembeli = ?',
      [idPembeli]
    );

    return res.status(200).json({
      success: true,
      message: 'Pemilihan preferensi makanan dilewati.',
    });
  } catch (error) {
    console.error('[lewatiPreferensiMakanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat melewati preferensi makanan.',
    });
  }
};

module.exports = {
  simpanPreferensiMakanan,
  lewatiPreferensiMakanan,
};
