const db = require('../config/db');

const periodeLaporan = {
  harian: {
    filter: 'p.tanggalPemesanan >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)',
    label: "DATE_FORMAT(p.tanggalPemesanan, '%Y-%m-%d')",
  },
  mingguan: {
    filter: 'p.tanggalPemesanan >= DATE_SUB(CURDATE(), INTERVAL 11 WEEK)',
    label:
      "DATE_FORMAT(DATE_SUB(DATE(p.tanggalPemesanan), INTERVAL WEEKDAY(p.tanggalPemesanan) DAY), '%Y-%m-%d')",
  },
  bulanan: {
    filter: 'p.tanggalPemesanan >= DATE_SUB(CURDATE(), INTERVAL 11 MONTH)',
    label: "DATE_FORMAT(p.tanggalPemesanan, '%Y-%m')",
  },
};

const ambilLaporanPenjualan = async (req, res) => {
  if (req.user?.role !== 'Penjual') {
    return res.status(403).json({ success: false, message: 'Laporan ini hanya tersedia untuk penjual.' });
  }

  const idPenjual = Number(req.user?.id);
  if (!Number.isInteger(idPenjual) || idPenjual <= 0) {
    return res.status(401).json({ success: false, message: 'Sesi penjual tidak valid.' });
  }

  const periode = req.query.periode || 'harian';
  const konfigurasiPeriode =
    typeof periode === 'string' && Object.prototype.hasOwnProperty.call(periodeLaporan, periode)
      ? periodeLaporan[periode]
      : null;
  if (!konfigurasiPeriode) {
    return res.status(400).json({
      success: false,
      message: 'Periode laporan harus harian, mingguan, atau bulanan.',
    });
  }

  try {
    const filterPesanan = `p.idPenjual = ? AND p.statusPesanan = 'Pesanan Selesai' AND ${konfigurasiPeriode.filter}`;
    const [[ringkasanRows], [menuRows], [trenRows], [jumlahItemRows], [saldoRows]] = await Promise.all([
      db.execute(
        `SELECT
           COUNT(DISTINCT p.idPesanan) AS jumlahPesanan,
           COALESCE(SUM(COALESCE(pb.totalBayar, p.totalHarga)), 0) AS totalPendapatan
         FROM Pesanan p
         LEFT JOIN Pembayaran pb ON pb.idPesanan = p.idPesanan
         WHERE ${filterPesanan}`,
        [idPenjual]
      ),
      db.execute(
        `SELECT
           m.idMenu,
           m.namaMenu,
           COALESCE(SUM(dp.jumlah), 0) AS jumlahTerjual,
           COALESCE(SUM(dp.subtotal), 0) AS pendapatan
         FROM Pesanan p
         JOIN DetailPesanan dp ON dp.idPesanan = p.idPesanan
         JOIN Menu m ON m.idMenu = dp.idMenu
         WHERE ${filterPesanan}
         GROUP BY m.idMenu, m.namaMenu
         ORDER BY jumlahTerjual DESC, pendapatan DESC
         LIMIT 10`,
        [idPenjual]
      ),
      db.execute(
        `SELECT
           ${konfigurasiPeriode.label} AS label,
           COUNT(DISTINCT p.idPesanan) AS jumlahPesanan,
           COALESCE(SUM(COALESCE(pb.totalBayar, p.totalHarga)), 0) AS totalPendapatan
         FROM Pesanan p
         LEFT JOIN Pembayaran pb ON pb.idPesanan = p.idPesanan
         WHERE ${filterPesanan}
         GROUP BY label
         ORDER BY label ASC`,
        [idPenjual]
      ),
      db.execute(
        `SELECT COALESCE(SUM(dp.jumlah), 0) AS totalMenuTerjual
         FROM Pesanan p
         JOIN DetailPesanan dp ON dp.idPesanan = p.idPesanan
         WHERE ${filterPesanan}`,
        [idPenjual]
      ),
      db.execute(
        `SELECT COALESCE(
           (SELECT saldo FROM Penjual WHERE idPenjual = ?),
           0
         ) AS saldoDompet`,
        [idPenjual]
      ),
    ]);

    const [ringkasan] = ringkasanRows;
    const [jumlahItem] = jumlahItemRows;
    const [saldo] = saldoRows;

    return res.json({
      success: true,
      data: {
        periode,
        totalPendapatan: Number(ringkasan.totalPendapatan || 0),
        saldoDompet: Number(saldo.saldoDompet || 0),
        jumlahPesanan: Number(ringkasan.jumlahPesanan || 0),
        totalMenuTerjual: Number(jumlahItem.totalMenuTerjual || 0),
        menuTerlaris: menuRows.map((menu) => ({
          idMenu: Number(menu.idMenu),
          namaMenu: menu.namaMenu,
          jumlahTerjual: Number(menu.jumlahTerjual || 0),
          pendapatan: Number(menu.pendapatan || 0),
        })),
        trenPenjualan: trenRows.map((titik) => ({
          label: titik.label,
          jumlahPesanan: Number(titik.jumlahPesanan || 0),
          totalPendapatan: Number(titik.totalPendapatan || 0),
        })),
      },
    });
  } catch (error) {
    console.error('Gagal mengambil laporan penjualan:', error);
    return res.status(500).json({
      success: false,
      message: 'Laporan penjualan gagal dimuat.',
    });
  }
};

module.exports = { ambilLaporanPenjualan };
