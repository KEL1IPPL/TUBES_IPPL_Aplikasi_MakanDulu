'use strict';

const db = require('../config/db');

class StatusTokoController {
  constructor() {
    this.bukaToko = this.bukaToko.bind(this);
    this.tutupToko = this.tutupToko.bind(this);
    this.getStatusToko = this.getStatusToko.bind(this);
  }

  async getStatusToko(req, res) {
    try {
      // Pembeli perlu melihat status semua toko, termasuk toko tanpa menu.
      const [toko] = await db.execute('SELECT idPenjual, statusToko FROM Penjual');
      const data = toko.map((item) => ({
        idPenjual: item.idPenjual,
        statusToko: Boolean(item.statusToko),
      }));
      return res.json({ success: true, data });
    } catch (error) {
      console.error('[getStatusToko]', error.message);
      return res.status(500).json({ success: false, message: 'Gagal memuat status toko.' });
    }
  }

  bukaToko(req, res) {
    return this.#ubahStatusToko(req, res, true);
  }

  tutupToko(req, res) {
    return this.#ubahStatusToko(req, res, false);
  }

  async #ubahStatusToko(req, res, buka) {
    // Identitas toko selalu mengikuti akun yang sedang login.
    const idPenjual = Number(req.user?.id);
    if (req.user?.role !== 'Penjual' || !Number.isSafeInteger(idPenjual) || idPenjual <= 0) {
      return res.status(403).json({ success: false, message: 'Hanya penjual yang dapat mengubah status toko.' });
    }

    try {
      const [hasil] = await db.execute(
        'UPDATE Penjual SET statusToko = ? WHERE idPenjual = ?',
        [buka, idPenjual]
      );
      if (hasil.affectedRows === 0) {
        return res.status(404).json({ success: false, message: 'Toko tidak ditemukan.' });
      }
      return res.json({
        success: true,
        message: buka ? 'Toko sudah menerima pesanan kembali.' : 'Toko ditutup sementara. Pesanan baru dinonaktifkan.',
        data: { idPenjual, statusToko: buka },
      });
    } catch (error) {
      console.error('[ubahStatusToko]', error.message);
      return res.status(500).json({ success: false, message: 'Gagal mengubah status toko.' });
    }
  }
}

module.exports = new StatusTokoController();
