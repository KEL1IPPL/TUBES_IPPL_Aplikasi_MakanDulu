'use strict';

const reservasiStokPesanan = async (connection, idPesanan, jumlahPerMenu) => {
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

    await connection.execute(
      `INSERT INTO ReservasiStokPesanan (idPesanan, idMenu, jumlah, statusReservasi)
       VALUES (?, ?, ?, 'reserved')`,
      [idPesanan, idMenu, jumlah]
    );
  }

  return null;
};

const tandaiReservasiStokTerpakai = async (connection, idPesanan) => {
  await connection.execute(
    `UPDATE ReservasiStokPesanan
     SET statusReservasi = 'committed'
     WHERE idPesanan = ? AND statusReservasi = 'reserved'`,
    [idPesanan]
  );
};

const lepaskanReservasiStok = async (connection, idPesanan) => {
  const [reservasiRows] = await connection.execute(
    `SELECT idMenu, jumlah
     FROM ReservasiStokPesanan
     WHERE idPesanan = ? AND statusReservasi = 'reserved'
     FOR UPDATE`,
    [idPesanan]
  );

  for (const reservasi of reservasiRows) {
    const [hasilRestok] = await connection.execute(
      'UPDATE Menu SET stok = stok + ? WHERE idMenu = ?',
      [reservasi.jumlah, reservasi.idMenu]
    );
    if (hasilRestok.affectedRows !== 1) {
      throw new Error(`Menu ${reservasi.idMenu} tidak ditemukan saat mengembalikan stok.`);
    }

    const [hasilLepas] = await connection.execute(
      `UPDATE ReservasiStokPesanan
       SET statusReservasi = 'released'
       WHERE idPesanan = ? AND idMenu = ? AND statusReservasi = 'reserved'`,
      [idPesanan, reservasi.idMenu]
    );
    if (hasilLepas.affectedRows !== 1) {
      throw new Error(`Reservasi stok pesanan ${idPesanan} berubah saat diproses.`);
    }
  }

  return reservasiRows.reduce((total, row) => total + Number(row.jumlah), 0);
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
      `SELECT p.statusPesanan, b.statusPembayaran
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
    const statusPembayaranTerminal = ['Kadaluarsa', 'Pembayaran Dibatalkan'];
    const belumDibayar = pesanan.statusPembayaran === 'Menunggu Pembayaran';
    const sebelumnyaDibatalkan =
      pesanan.statusPesanan === 'Dibatalkan' &&
      statusPembayaranTerminal.includes(pesanan.statusPembayaran);

    if (
      (!belumDibayar && !sebelumnyaDibatalkan) ||
      !['Menunggu Pembayaran', 'Dibatalkan'].includes(pesanan.statusPesanan)
    ) {
      await connection.commit();
      transactionFinished = true;
      return { skipped: true, reason: 'Pesanan tidak lagi menunggu pembayaran.' };
    }

    await connection.execute(
      'UPDATE Pembayaran SET statusPembayaran = ?, tanggalPembayaran = NOW() WHERE idPesanan = ?',
      [statusPembayaranBaru, idPesanan]
    );
    await connection.execute(
      `UPDATE Pesanan SET statusPesanan = 'Dibatalkan'
       WHERE idPesanan = ? AND statusPesanan IN ('Menunggu Pembayaran', 'Dibatalkan')`,
      [idPesanan]
    );
    const jumlahDilepas = await lepaskanReservasiStok(connection, idPesanan);
    await connection.commit();
    transactionFinished = true;

    return {
      success: true,
      idPesanan: Number(idPesanan),
      statusPembayaran: statusPembayaranBaru,
      statusPesanan: 'Dibatalkan',
      jumlahStokDikembalikan: jumlahDilepas,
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
  tandaiReservasiStokTerpakai,
  lepaskanReservasiStok,
  batalkanPesananBelumDibayar,
};
