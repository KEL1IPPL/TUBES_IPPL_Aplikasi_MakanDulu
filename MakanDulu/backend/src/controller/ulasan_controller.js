'use strict';

const db = require('../config/db');
const MAX_FOTO_ULASAN_LENGTH = 60 * 1024;

class UlasanController {
  constructor() {
    this.kirimUlasan = this.kirimUlasan.bind(this);
    this.getKonteksUlasan = this.getKonteksUlasan.bind(this);
    this.getUlasanByPesanan = this.getUlasanByPesanan.bind(this);
    this.getUlasanByToko = this.getUlasanByToko.bind(this);
  }

  #buatError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
  }

  #validasiRating(rating) {
    const ratingNum = Number(rating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return { valid: false, message: 'Pilih jumlah bintang terlebih dahulu' };
    }
    return { valid: true, rating: ratingNum };
  }

  #validasiFotoUlasan(fotoUlasan) {
    if (fotoUlasan === undefined || fotoUlasan === null || fotoUlasan === '') {
      return { valid: true, fotoUlasan: null };
    }
    if (typeof fotoUlasan !== 'string') {
      return { valid: false };
    }

    const dataUrl = fotoUlasan.trim();
    if (!dataUrl) {
      return { valid: true, fotoUlasan: null };
    }
    const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if (!match || dataUrl.length > MAX_FOTO_ULASAN_LENGTH) {
      return { valid: false };
    }

    const image = Buffer.from(match[1], 'base64');
    if (
      image.length < 12 ||
      image.toString('ascii', 0, 4) !== 'RIFF' ||
      image.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      return { valid: false };
    }

    return { valid: true, fotoUlasan: dataUrl };
  }

  #formatKomentarDenganTag(komentar, tags) {
    const teks = typeof komentar === 'string' ? komentar.trim() : '';
    const tagsValid = Array.isArray(tags)
      ? tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
      : [];
    if (tagsValid.length === 0) return teks || null;
    return teks ? `${teks} [Kelebihan: ${tagsValid.join(', ')}]` : `[Kelebihan: ${tagsValid.join(', ')}]`;
  }

  async kirimUlasan(req, res) {
    const idPembeli = Number(req.user?.id);
    const idPesanan = Number(req.body?.idPesanan);
    const validation = this.#validasiRating(req.body?.rating);

    if (req.user?.role !== 'Pembeli' || !Number.isSafeInteger(idPembeli) || idPembeli <= 0) {
      return res.status(403).json({ success: false, message: 'Hanya Pembeli yang dapat mengirim ulasan.' });
    }
    if (!Number.isSafeInteger(idPesanan) || idPesanan <= 0) {
      return res.status(400).json({ success: false, message: 'ID Pesanan wajib berupa angka positif.' });
    }
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const komentar = this.#formatKomentarDenganTag(req.body?.komentar, req.body?.tags);
    if (komentar && komentar.length > 2000) {
      return res.status(400).json({ success: false, message: 'Ulasan maksimal 2000 karakter.' });
    }
    const fotoValidation = this.#validasiFotoUlasan(req.body?.fotoUlasan);
    if (!fotoValidation.valid) {
      return res.status(400).json({
        success: false,
        message: 'Foto ulasan harus berupa gambar WebP dan maksimal 60 KB.',
      });
    }
    const fotoUlasan = fotoValidation.fotoUlasan;

    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();

      const [pesananRows] = await connection.execute(
        `SELECT idPesanan, idPembeli, idPenjual, statusPesanan
         FROM Pesanan
         WHERE idPesanan = ?
         FOR UPDATE`,
        [idPesanan]
      );
      if (pesananRows.length === 0) {
        throw this.#buatError(404, `Pesanan #${idPesanan} tidak ditemukan.`);
      }

      const pesanan = pesananRows[0];
      if (Number(pesanan.idPembeli) !== idPembeli) {
        throw this.#buatError(403, 'Anda tidak memiliki akses untuk mengulas pesanan ini.');
      }
      if (!String(pesanan.statusPesanan || '').toLowerCase().includes('selesai')) {
        throw this.#buatError(409, 'Ulasan hanya dapat diberikan untuk pesanan yang telah selesai.');
      }

      const [ulasanLama] = await connection.execute(
        `SELECT idUlasan FROM Ulasan WHERE idPesanan = ? FOR UPDATE`,
        [idPesanan]
      );
      if (ulasanLama.length > 0) {
        throw this.#buatError(409, 'Pesanan ini sudah memiliki ulasan.');
      }

      const [menuRows] = await connection.execute(
        `SELECT DISTINCT dp.idMenu, m.namaMenu
         FROM DetailPesanan dp
         JOIN Menu m ON m.idMenu = dp.idMenu
         WHERE dp.idPesanan = ?`,
        [idPesanan]
      );
      if (menuRows.length === 0) {
        throw this.#buatError(409, 'Pesanan tidak memiliki menu yang dapat diberi ulasan.');
      }

      const [insertResult] = await connection.execute(
        `INSERT INTO Ulasan (idPembeli, idPesanan, rating, komentar, fotoUlasan, tanggalUlasan)
         VALUES (?, ?, ?, ?, ?, NOW())`,
        [idPembeli, idPesanan, validation.rating, komentar, fotoUlasan]
      );

      const [tokoStatsRows] = await connection.execute(
        `SELECT ROUND(AVG(u.rating), 2) AS rataRata, COUNT(u.idUlasan) AS totalUlasan
         FROM Ulasan u
         JOIN Pesanan p ON p.idPesanan = u.idPesanan
         WHERE p.idPenjual = ?`,
        [pesanan.idPenjual]
      );
      const tokoStats = tokoStatsRows[0];
      const rataRataToko = Number(tokoStats?.rataRata || 0);
      const totalUlasanToko = Number(tokoStats?.totalUlasan || 0);
      await connection.execute(
        `UPDATE Penjual
         SET ratingRataRata = ?, jumlahUlasan = ?
         WHERE idPenjual = ?`,
        [rataRataToko, totalUlasanToko, pesanan.idPenjual]
      );

      const rekapMenu = [];
      for (const menu of menuRows) {
        const [menuStatsRows] = await connection.execute(
          `SELECT ROUND(AVG(review.rating), 2) AS rataRata,
                  COUNT(review.idUlasan) AS totalUlasan
           FROM Menu m
           LEFT JOIN (
             SELECT DISTINCT dp.idMenu, u.idUlasan, u.rating
             FROM DetailPesanan dp
             JOIN Ulasan u ON u.idPesanan = dp.idPesanan
           ) review ON review.idMenu = m.idMenu
           WHERE m.idMenu = ?
           GROUP BY m.idMenu`,
          [menu.idMenu]
        );
        const menuStats = menuStatsRows[0] || {};
        const rataRataMenu = Number(menuStats.rataRata || 0);
        const totalUlasanMenu = Number(menuStats.totalUlasan || 0);
        await connection.execute(
          `UPDATE Menu
           SET ratingRataRata = ?, jumlahUlasan = ?
           WHERE idMenu = ?`,
          [rataRataMenu, totalUlasanMenu, menu.idMenu]
        );
        rekapMenu.push({
          idMenu: menu.idMenu,
          namaMenu: menu.namaMenu,
          rataRata: rataRataMenu,
          totalUlasan: totalUlasanMenu,
        });
      }

      await connection.commit();
      return res.status(200).json({
        success: true,
        message: 'Terima Kasih Atas Ulasan Anda',
        data: {
          idUlasan: insertResult.insertId,
          idPesanan,
          idPenjual: pesanan.idPenjual,
          rating: validation.rating,
          komentar,
          fotoUlasan,
          rekapitulasiRating: {
            toko: {
              idPenjual: pesanan.idPenjual,
              rataRata: rataRataToko,
              totalUlasan: totalUlasanToko,
            },
            menu: rekapMenu,
          },
        },
      });
    } catch (error) {
      if (connection) {
        await connection.rollback().catch((rollbackError) => {
          console.error('[UlasanController.kirimUlasan] Gagal membatalkan transaksi:', rollbackError);
        });
      }
      if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ success: false, message: 'Pesanan ini sudah memiliki ulasan.' });
      }
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      console.error('[UlasanController.kirimUlasan] Error:', error);
      return res.status(500).json({
        success: false,
        message: 'Gagal menyimpan rating dan ulasan.',
      });
    } finally {
      if (connection) connection.release();
    }
  }

  async getKonteksUlasan(req, res) {
    const idPembeli = Number(req.user?.id);
    const idPesanan = Number(req.params.idPesanan);
    if (req.user?.role !== 'Pembeli' || !Number.isSafeInteger(idPembeli) || idPembeli <= 0) {
      return res.status(403).json({ success: false, message: 'Hanya Pembeli yang dapat membuka form ulasan.' });
    }
    if (!Number.isSafeInteger(idPesanan) || idPesanan <= 0) {
      return res.status(400).json({ success: false, message: 'ID Pesanan wajib berupa angka positif.' });
    }

    try {
      const [pesananRows] = await db.execute(
        `SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.statusPesanan,
                penj.namaToko
         FROM Pesanan p
         JOIN Penjual penj ON penj.idPenjual = p.idPenjual
         WHERE p.idPesanan = ? AND p.idPembeli = ?`,
        [idPesanan, idPembeli]
      );
      if (pesananRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
      }
      const pesanan = pesananRows[0];
      if (!String(pesanan.statusPesanan || '').toLowerCase().includes('selesai')) {
        return res.status(409).json({ success: false, message: 'Form ulasan hanya tersedia untuk pesanan selesai.' });
      }

      const [menuRows] = await db.execute(
        `SELECT DISTINCT m.idMenu, m.namaMenu, dp.jumlah, COALESCE(m.fotoUrl, m.foto) AS fotoUrl
         FROM DetailPesanan dp
         JOIN Menu m ON m.idMenu = dp.idMenu
         WHERE dp.idPesanan = ?
         ORDER BY m.namaMenu`,
        [idPesanan]
      );
      const [ulasanRows] = await db.execute(
        `SELECT idUlasan, rating, komentar, fotoUlasan, tanggalUlasan
         FROM Ulasan
         WHERE idPesanan = ?`,
        [idPesanan]
      );

      return res.status(200).json({
        success: true,
        data: {
          idPesanan: pesanan.idPesanan,
          idPenjual: pesanan.idPenjual,
          statusPesanan: pesanan.statusPesanan,
          orderNumber: `MKD-${String(pesanan.idPesanan).padStart(5, '0')}`,
          namaToko: pesanan.namaToko,
          items: menuRows,
          sudahDiulas: ulasanRows.length > 0,
          review: ulasanRows[0] || null,
        },
      });
    } catch (error) {
      console.error('[UlasanController.getKonteksUlasan] Error:', error);
      return res.status(500).json({
        success: false,
        message: 'Gagal mengambil konteks pesanan untuk ulasan.',
      });
    }
  }

  // 2. AMBIL ULASAN BERDASARKAN ID PESANAN
  async getUlasanByPesanan(req, res) {
    const { idPesanan } = req.params;

    try {
      const [rows] = await db.execute(
        `SELECT u.idUlasan, u.idPembeli, u.idPesanan, u.rating, u.komentar, u.fotoUlasan, u.tanggalUlasan,
                p.nama AS namaPembeli,
                pes.idPenjual, penj.namaToko
         FROM Ulasan u
         LEFT JOIN Pembeli p ON u.idPembeli = p.idPembeli
         LEFT JOIN Pesanan pes ON u.idPesanan = pes.idPesanan
         LEFT JOIN Penjual penj ON pes.idPenjual = penj.idPenjual
         WHERE u.idPesanan = ?`,
        [idPesanan]
      );

      if (rows.length === 0) {
        return res.status(200).json({
          success: true,
          data: null,
          message: 'Belum ada ulasan untuk pesanan ini.',
        });
      }

      return res.status(200).json({
        success: true,
        data: rows[0],
      });
    } catch (error) {
      console.error('[UlasanController.getUlasanByPesanan] Error:', error);
      return res.status(500).json({
        success: false,
        message: 'Gagal mengambil ulasan pesanan.',
      });
    }
  }

  // 3. AMBIL DAFTAR ULASAN TOKO
  async getUlasanByToko(req, res) {
    const { idPenjual } = req.params;

    try {
      const [rows] = await db.execute(
        `SELECT u.idUlasan, u.idPesanan, u.rating, u.komentar, u.fotoUlasan, u.tanggalUlasan,
                p.nama AS namaPembeli
         FROM Ulasan u
         JOIN Pesanan pes ON u.idPesanan = pes.idPesanan
         LEFT JOIN Pembeli p ON u.idPembeli = p.idPembeli
         WHERE pes.idPenjual = ?
         ORDER BY u.tanggalUlasan DESC
         LIMIT 50`,
        [idPenjual]
      );

      const [stat] = await db.execute(
        `SELECT ROUND(AVG(u.rating), 1) AS rataRataRating, COUNT(u.idUlasan) AS totalUlasan
         FROM Ulasan u
         JOIN Pesanan pes ON u.idPesanan = pes.idPesanan
         WHERE pes.idPenjual = ?`,
        [idPenjual]
      );

      return res.status(200).json({
        success: true,
        data: {
          daftarUlasan: rows,
          statistik: {
            rataRataRating: Number(stat[0]?.rataRataRating || 0),
            totalUlasan: Number(stat[0]?.totalUlasan || 0),
          },
        },
      });
    } catch (error) {
      console.error('[UlasanController.getUlasanByToko] Error:', error);
      return res.status(500).json({
        success: false,
        message: 'Gagal mengambil ulasan toko.',
      });
    }
  }
}

module.exports = new UlasanController();
