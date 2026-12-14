'use strict';

const { kembalikanKuotaVoucher } = require('./layanan_voucher');
const layananNotifikasi = require('./layanan_notifikasi');

const reservasiStokPesanan = async (connection, jumlahPerMenu) => {
  const reservasi = [...jumlahPerMenu.entries()].sort(([idA], [idB]) => idA - idB);

  for (const [idMenu, jumlah] of reservasi) {
    const [hasilUpdate] = await connection.execute(
      `UPDATE Menu
       SET stok = stok - ?
       WHERE idMenu = ? AND statusAktif = 1 AND stok >= ?`,
      [jumlah, idMenu, jumlah]
    );

    if (hasilUpdate.affectedRows !== 1) {
      return { idMenu };
    }
  }

  return null;
};

const kembalikanStokPesanan = async (connection, idPesanan) => {
  const [detailRows] = await connection.execute(
    `SELECT idMenu, SUM(jumlah) AS jumlah
     FROM DetailPesanan
     WHERE idPesanan = ?
     GROUP BY idMenu
     ORDER BY idMenu`,
    [idPesanan]
  );

  for (const detail of detailRows) {
    const [hasilRestok] = await connection.execute(
      'UPDATE Menu SET stok = stok + ? WHERE idMenu = ?',
      [detail.jumlah, detail.idMenu]
    );
    if (hasilRestok.affectedRows !== 1) {
      throw new Error(`Menu ${detail.idMenu} tidak ditemukan saat mengembalikan stok pesanan ${idPesanan}.`);
    }
  }

  return detailRows.reduce((total, row) => total + Number(row.jumlah), 0);
};

const batalkanPesananBelumDibayar = async (idPesanan, statusPembayaranBaru) => {
  const db = require('../config/db');
  const connection = await db.getConnection();
  let transactionStarted = false;
  let transactionFinished = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [pesananRows] = await connection.execute(
      `SELECT p.statusPesanan, p.idPembeli, p.idVoucher, b.statusPembayaran
       FROM Pesanan p
       JOIN Pembayaran b ON b.idPesanan = p.idPesanan
       WHERE p.idPesanan = ?
       FOR UPDATE`,
      [idPesanan]
    );

    if (pesananRows.length === 0) {
      await connection.commit();
      transactionFinished = true;
      return { skipped: true, reason: 'Pesanan atau pembayaran tidak ditemukan.' };
    }

    const pesanan = pesananRows[0];
    if (
      pesanan.statusPembayaran !== 'Menunggu Pembayaran' ||
      pesanan.statusPesanan !== 'Menunggu Pembayaran'
    ) {
      await connection.commit();
      transactionFinished = true;
      return { skipped: true, reason: 'Pesanan tidak lagi menunggu pembayaran.' };
    }

    const [updatePembayaran] = await connection.execute(
      `UPDATE Pembayaran
       SET statusPembayaran = ?, tanggalPembayaran = NOW()
       WHERE idPesanan = ? AND statusPembayaran = 'Menunggu Pembayaran'`,
      [statusPembayaranBaru, idPesanan]
    );
    const [updatePesanan] = await connection.execute(
      `UPDATE Pesanan SET statusPesanan = 'Dibatalkan'
       WHERE idPesanan = ? AND statusPesanan = 'Menunggu Pembayaran'`,
      [idPesanan]
    );
    if (updatePembayaran.affectedRows !== 1 || updatePesanan.affectedRows !== 1) {
      throw new Error(`Status pesanan ${idPesanan} berubah ketika pembatalan diproses.`);
    }

    const jumlahStokDikembalikan = await kembalikanStokPesanan(connection, idPesanan);
    const kuotaVoucherDikembalikan = await kembalikanKuotaVoucher(
      connection,
      pesanan.idVoucher
    );
    await connection.commit();
    transactionFinished = true;

    try {
      await layananNotifikasi.kirimNotifikasiPembayaranDibatalkan({
        idPesanan,
        idPembeli: pesanan.idPembeli,
        statusPembayaran: statusPembayaranBaru,
      });
    } catch (error) {
      console.error(
        `[layanan_reservasi_stok] Gagal mengirim notifikasi pembatalan pembayaran pesanan #${idPesanan}:`,
        error
      );
    }

    return {
      success: true,
      idPesanan: Number(idPesanan),
      idPembeli: Number(pesanan.idPembeli),
      statusPembayaran: statusPembayaranBaru,
      statusPesanan: 'Dibatalkan',
      jumlahStokDikembalikan,
      kuotaVoucherDikembalikan,
    };
  } catch (error) {
    if (transactionStarted && !transactionFinished) {
      await connection.rollback();
    }
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = {
  reservasiStokPesanan,
  kembalikanStokPesanan,
  batalkanPesananBelumDibayar,
};
