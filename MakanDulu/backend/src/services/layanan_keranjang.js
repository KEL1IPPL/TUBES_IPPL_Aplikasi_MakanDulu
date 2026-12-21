'use strict';

const db = require('../config/db');

// Toko bisa tutup setelah pembeli menekan tombol tambah.
// Periksa lagi saat menulis agar item tidak masuk jika toko sudah tutup.
async function simpanItemKeranjang(idKeranjang, menu, jumlah, itemLama) {
  const harga = Math.round(Number(menu.harga));
  const subtotal = harga * jumlah;

  if (itemLama) {
    // Jumlah tetap boleh dikurangi ketika toko tutup.
    const [hasil] = await db.execute(
      `UPDATE ItemKeranjang SET jumlah = ?, hargaSatuan = ?, subtotal = ?
       WHERE idItemKeranjang = ?
         AND (jumlah >= ? OR EXISTS (
           SELECT 1 FROM Penjual WHERE idPenjual = ? AND statusToko = TRUE
         ))`,
      [jumlah, harga, subtotal, itemLama.idItemKeranjang, jumlah, menu.idPenjual]
    );
    return hasil.affectedRows > 0 ? itemLama.idItemKeranjang : null;
  }

  const [hasil] = await db.execute(
    `INSERT INTO ItemKeranjang (idKeranjang, idMenu, jumlah, hargaSatuan, subtotal)
     SELECT ?, ?, ?, ?, ? FROM Penjual
     WHERE idPenjual = ? AND statusToko = TRUE`,
    [idKeranjang, menu.idMenu, jumlah, harga, subtotal, menu.idPenjual]
  );
  return hasil.affectedRows > 0 ? hasil.insertId : null;
}

module.exports = { simpanItemKeranjang };
