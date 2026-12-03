'use strict';

const db = require('../config/db');

/**
 * Controller Keranjang
 * Mengelola data keranjang pembeli di database (Entity Keranjang & ItemKeranjang)
 */

const hitungUlangTotalKeranjang = async (idKeranjang) => {
  const [sumRows] = await db.execute(
    'SELECT COALESCE(SUM(subtotal), 0) AS total FROM ItemKeranjang WHERE idKeranjang = ?',
    [idKeranjang]
  );
  const totalHarga = Math.round(Number(sumRows[0]?.total || 0));
  await db.execute('UPDATE Keranjang SET totalHarga = ? WHERE idKeranjang = ?', [totalHarga, idKeranjang]);
  return totalHarga;
};

// 1. MINTA ISI KERANJANG (LANGKAH 2–5)
const getKeranjang = async (req, res) => {
  const idPembeli = req.user?.id || req.query.idPembeli || 1;

  try {
    // Pastikan record Keranjang untuk pembeli ini ada
    const [cartRows] = await db.execute(
      'SELECT idKeranjang, idPembeli, totalHarga FROM Keranjang WHERE idPembeli = ?',
      [idPembeli]
    );

    let idKeranjang;
    if (cartRows.length === 0) {
      const [insertRes] = await db.execute(
        'INSERT INTO Keranjang (idPembeli, totalHarga) VALUES (?, 0)',
        [idPembeli]
      );
      idKeranjang = insertRes.insertId;
    } else {
      idKeranjang = cartRows[0].idKeranjang;
    }

    // Ambil daftar item dalam keranjang beserta harga & stok menu terkini
    const [itemRows] = await db.execute(
      `SELECT ik.idItemKeranjang, ik.idKeranjang, ik.idMenu, ik.jumlah, ik.hargaSatuan, ik.subtotal,
              m.namaMenu, m.harga AS hargaTerkini, m.kategori, COALESCE(m.fotoUrl, m.foto) AS fotoUrl, m.stok, m.statusAktif,
              p.namaToko, p.alamatToko
       FROM ItemKeranjang ik
       JOIN Menu m ON ik.idMenu = m.idMenu
       JOIN Penjual p ON m.idPenjual = p.idPenjual
       WHERE ik.idKeranjang = ?`,
      [idKeranjang]
    );

    let calculatedTotal = 0;
    let adaHargaBerubah = false;
    const items = [];

    for (const it of itemRows) {
      const hargaLive = Math.round(Number(it.hargaTerkini ?? it.hargaSatuan));
      const subtotalLive = hargaLive * it.jumlah;
      calculatedTotal += subtotalLive;

      if (Number(it.hargaSatuan) !== hargaLive || Number(it.subtotal) !== subtotalLive) {
        adaHargaBerubah = true;
        await db.execute(
          'UPDATE ItemKeranjang SET hargaSatuan = ?, subtotal = ? WHERE idItemKeranjang = ?',
          [hargaLive, subtotalLive, it.idItemKeranjang]
        );
      }

      const stokVal = Number(it.stok !== undefined && it.stok !== null ? it.stok : 10);
      items.push({
        id: `cart-db-${it.idItemKeranjang}`,
        idItemKeranjang: it.idItemKeranjang,
        idMenu: it.idMenu,
        name: it.namaMenu,
        price: hargaLive,
        qty: it.jumlah,
        subtotal: subtotalLive,
        imageUrl: it.fotoUrl,
        restaurant: it.namaToko,
        stok: stokVal,
        isAvailable: Boolean(it.statusAktif) && stokVal > 0,
      });
    }

    if (adaHargaBerubah || Number(cartRows[0]?.totalHarga || 0) !== calculatedTotal) {
      await db.execute('UPDATE Keranjang SET totalHarga = ? WHERE idKeranjang = ?', [calculatedTotal, idKeranjang]);
    }

    return res.status(200).json({
      success: true,
      message: 'Data keranjang berhasil dimuat.',
      data: {
        idKeranjang,
        idPembeli,
        totalHarga: calculatedTotal,
        items,
      },
    });
  } catch (error) {
    console.error('[KeranjangController.getKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat isi keranjang.',
    });
  }
};

// 2. TAMBAH / UPDATE ITEM KE KERANJANG
const tambahItemKeranjang = async (req, res) => {
  const idPembeli = req.user?.id || req.body.idPembeli || 1;
  const { idMenu, jumlah = 1 } = req.body;

  if (!idMenu) {
    return res.status(400).json({ success: false, message: 'idMenu wajib diisi.' });
  }

  const qtyTambah = Math.max(1, Math.round(Number(jumlah) || 1));

  try {
    // Ambil data menu dan pastikan stok aktif
    const [menuRows] = await db.execute(
      'SELECT idMenu, namaMenu, harga, stok, statusAktif FROM Menu WHERE idMenu = ?',
      [idMenu]
    );

    if (menuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Menu tidak ditemukan.' });
    }

    const menu = menuRows[0];
    const stokTersedia = Number(menu.stok !== undefined && menu.stok !== null ? menu.stok : 10);
    if (menu.statusAktif === 0 || menu.statusAktif === false || stokTersedia <= 0) {
      return res.status(400).json({
        success: false,
        message: `Menu "${menu.namaMenu}" sedang habis stoknya (nonaktif). Tidak dapat dimasukkan ke keranjang.`,
      });
    }

    // Ambil idKeranjang
    const [cartRows] = await db.execute(
      'SELECT idKeranjang FROM Keranjang WHERE idPembeli = ?',
      [idPembeli]
    );

    let idKeranjang;
    if (cartRows.length === 0) {
      const [insertRes] = await db.execute(
        'INSERT INTO Keranjang (idPembeli, totalHarga) VALUES (?, 0)',
        [idPembeli]
      );
      idKeranjang = insertRes.insertId;
    } else {
      idKeranjang = cartRows[0].idKeranjang;
    }

    // Cek apakah item sudah ada di keranjang
    const [existing] = await db.execute(
      'SELECT idItemKeranjang, jumlah, hargaSatuan FROM ItemKeranjang WHERE idKeranjang = ? AND idMenu = ?',
      [idKeranjang, idMenu]
    );

    const hargaSatuan = Math.round(Number(menu.harga));
    const jumlahBaru = existing.length > 0 ? existing[0].jumlah + qtyTambah : qtyTambah;
    if (jumlahBaru > stokTersedia) {
      return res.status(400).json({
        success: false,
        message: `Stok "${menu.namaMenu}" hanya tersisa ${stokTersedia} porsi.`,
      });
    }

    if (existing.length > 0) {
      const subtotalBaru = hargaSatuan * jumlahBaru;
      await db.execute(
        'UPDATE ItemKeranjang SET jumlah = ?, hargaSatuan = ?, subtotal = ? WHERE idItemKeranjang = ?',
        [jumlahBaru, hargaSatuan, subtotalBaru, existing[0].idItemKeranjang]
      );
    } else {
      const subtotal = hargaSatuan * qtyTambah;
      await db.execute(
        `INSERT INTO ItemKeranjang (idKeranjang, idMenu, jumlah, hargaSatuan, subtotal) 
         VALUES (?, ?, ?, ?, ?)`,
        [idKeranjang, idMenu, qtyTambah, hargaSatuan, subtotal]
      );
    }

    const totalHarga = await hitungUlangTotalKeranjang(idKeranjang);

    return res.status(200).json({
      success: true,
      message: `${qtyTambah}x ${menu.namaMenu} berhasil ditambahkan ke keranjang.`,
      data: { idKeranjang, totalHarga },
    });
  } catch (error) {
    console.error('[KeranjangController.tambahItemKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal menambahkan menu ke keranjang.',
    });
  }
};

// 2B. SET JUMLAH EKSPLISIT ITEM KERANJANG PER ID MENU (Sinkron +/-/hapus dari UI)
const updateJumlahItemKeranjang = async (req, res) => {
  const idPembeli = req.user?.id || req.body?.idPembeli || req.query?.idPembeli || 1;
  const rawId = req.params.idMenu || req.body?.idMenu;
  const idMenu = typeof rawId === 'number' ? rawId : Number(String(rawId || '').replace(/\D/g, ''));
  const jumlahBaru = Math.round(Number(req.body?.jumlah ?? 0));

  if (!idMenu) {
    return res.status(400).json({ success: false, message: 'idMenu tidak valid.' });
  }

  try {
    const [cartRows] = await db.execute(
      'SELECT idKeranjang FROM Keranjang WHERE idPembeli = ?',
      [idPembeli]
    );

    if (cartRows.length === 0) {
      return res.status(200).json({ success: true, data: { totalHarga: 0 } });
    }

    const idKeranjang = cartRows[0].idKeranjang;

    if (jumlahBaru <= 0) {
      await db.execute(
        'DELETE FROM ItemKeranjang WHERE idKeranjang = ? AND idMenu = ?',
        [idKeranjang, idMenu]
      );
      const totalHarga = await hitungUlangTotalKeranjang(idKeranjang);
      return res.status(200).json({
        success: true,
        message: 'Item dikeluarkan dari keranjang.',
        data: { idKeranjang, totalHarga },
      });
    }

    const [menuRows] = await db.execute(
      'SELECT idMenu, namaMenu, harga, stok, statusAktif FROM Menu WHERE idMenu = ?',
      [idMenu]
    );
    if (menuRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Menu tidak ditemukan.' });
    }

    const menuDb = menuRows[0];
    const stokTersedia = Number(menuDb.stok !== undefined && menuDb.stok !== null ? menuDb.stok : 10);
    if (menuDb.statusAktif === 0 || menuDb.statusAktif === false || stokTersedia <= 0) {
      return res.status(400).json({
        success: false,
        message: `Menu "${menuDb.namaMenu}" sedang tidak tersedia (stok habis).`,
      });
    }
    if (jumlahBaru > stokTersedia) {
      return res.status(400).json({
        success: false,
        message: `Stok "${menuDb.namaMenu}" hanya tersisa ${stokTersedia} porsi.`,
      });
    }

    const hargaSatuan = Math.round(Number(menuDb.harga));
    const subtotalBaru = hargaSatuan * jumlahBaru;

    const [existing] = await db.execute(
      'SELECT idItemKeranjang FROM ItemKeranjang WHERE idKeranjang = ? AND idMenu = ?',
      [idKeranjang, idMenu]
    );

    if (existing.length > 0) {
      await db.execute(
        'UPDATE ItemKeranjang SET jumlah = ?, hargaSatuan = ?, subtotal = ? WHERE idItemKeranjang = ?',
        [jumlahBaru, hargaSatuan, subtotalBaru, existing[0].idItemKeranjang]
      );
    } else {
      await db.execute(
        'INSERT INTO ItemKeranjang (idKeranjang, idMenu, jumlah, hargaSatuan, subtotal) VALUES (?, ?, ?, ?, ?)',
        [idKeranjang, idMenu, jumlahBaru, hargaSatuan, subtotalBaru]
      );
    }

    const totalHarga = await hitungUlangTotalKeranjang(idKeranjang);
    return res.status(200).json({
      success: true,
      message: 'Jumlah item keranjang diperbarui.',
      data: { idKeranjang, totalHarga },
    });
  } catch (error) {
    console.error('[KeranjangController.updateJumlahItemKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui jumlah item keranjang.',
    });
  }
};

// 3. HAPUS ITEM DARI KERANJANG
const hapusItemKeranjang = async (req, res) => {
  const idPembeli = req.user?.id || req.query?.idPembeli || 1;
  const { idItemKeranjang } = req.params;

  try {
    await db.execute(
      `DELETE ik FROM ItemKeranjang ik 
       JOIN Keranjang k ON ik.idKeranjang = k.idKeranjang 
       WHERE ik.idItemKeranjang = ? AND k.idPembeli = ?`,
      [idItemKeranjang, idPembeli]
    );

    const [cartRows] = await db.execute(
      'SELECT idKeranjang FROM Keranjang WHERE idPembeli = ?',
      [idPembeli]
    );
    if (cartRows.length > 0) {
      await hitungUlangTotalKeranjang(cartRows[0].idKeranjang);
    }

    return res.status(200).json({
      success: true,
      message: 'Item berhasil dikeluarkan dari keranjang.',
    });
  } catch (error) {
    console.error('[KeranjangController.hapusItemKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal menghapus item dari keranjang.',
    });
  }
};

// 4. KOSONGKAN KERANJANG
const kosongkanKeranjang = async (req, res) => {
  const idPembeli = req.user?.id || req.query?.idPembeli || 1;

  try {
    await db.execute(
      `DELETE ik FROM ItemKeranjang ik 
       JOIN Keranjang k ON ik.idKeranjang = k.idKeranjang 
       WHERE k.idPembeli = ?`,
      [idPembeli]
    );
    await db.execute('UPDATE Keranjang SET totalHarga = 0 WHERE idPembeli = ?', [idPembeli]);

    return res.status(200).json({
      success: true,
      message: 'Keranjang berhasil dikosongkan.',
    });
  } catch (error) {
    console.error('[KeranjangController.kosongkanKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengosongkan keranjang.',
    });
  }
};

module.exports = {
  getKeranjang,
  tambahItemKeranjang,
  updateJumlahItemKeranjang,
  hapusItemKeranjang,
  kosongkanKeranjang,
};
