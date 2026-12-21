'use strict';

const db = require('../config/db');

// Selalu baca status dari toko pemilik menu sebelum menambah isi keranjang.
async function ambilMenuDanStatusToko(idMenu) {
  const [rows] = await db.execute(
    `SELECT m.idMenu, m.idPenjual, m.namaMenu, m.harga, m.stok, m.statusAktif, p.statusToko
     FROM Menu m
     JOIN Penjual p ON p.idPenjual = m.idPenjual
     WHERE m.idMenu = ?`,
    [idMenu]
  );
  return rows[0];
}

function tolakTokoTutup(res) {
  return res.status(409).json({
    success: false,
    code: 'TOKO_TUTUP',
    message: 'Toko sedang tutup. Silakan pesan kembali saat toko sudah buka.',
  });
}

module.exports = { ambilMenuDanStatusToko, tolakTokoTutup };
