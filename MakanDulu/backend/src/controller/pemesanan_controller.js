'use strict';

const db = require('../config/db');
const {
  buatTransaksiSnap,
  cekStatusTransaksi,
  verifikasiNotifikasi,
} = require('../services/layanan_midtrans');
const timerController = require('./timer_controller');
const layananNotifikasi = require('../services/layanan_notifikasi');
const {
  reservasiStokPesanan,
  batalkanPesananBelumDibayar,
} = require('../services/layanan_reservasi_stok');
const {
  BIAYA_ONGKIR_DAN_LAYANAN,
  normalisasiIdMenu,
  validasiVoucherCheckout,
} = require('../services/layanan_voucher');
const { autoCancelPesanan } = require('./pesanan_controller');

const isMetodeCOD = (metode = '') => {
  const upper = String(metode || '').toUpperCase();
  return !upper.includes('NON-COD') && (upper === 'COD' || upper.startsWith('COD') || upper.includes('TUNAI') || upper.includes('BAYAR DI TEMPAT'));
};

/**
 * Helper idempoten untuk meneruskan pesanan Non-COD ke Penjual SETELAH pembayaran berhasil.
 * Mengubah status -> "Menunggu Konfirmasi Penjual", mulai timer 10 menit, dan kirim notifikasi ke Penjual.
 */
const aktifkanPesananSetelahPembayaran = async (idPesanan) => {
  const id = Number(idPesanan);
  const connection = await db.getConnection();
  let shouldStartTimer = false;
  let shouldNotifySeller = false;
  let transactionStarted = false;
  let transactionFinished = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [rows] = await connection.execute(
      `SELECT p.idPesanan, p.idPenjual, p.idPembeli, p.statusPesanan, p.batasKonfirmasiAt, p.totalHarga,
              b.metodePembayaran, b.statusPembayaran,
              pemb.nama AS namaPembeli
       FROM Pesanan p
       JOIN Pembayaran b ON p.idPesanan = b.idPesanan
       LEFT JOIN Pembeli pemb ON p.idPembeli = pemb.idPembeli
       WHERE p.idPesanan = ?
       FOR UPDATE`,
      [id]
    );

    if (rows.length === 0) {
      await connection.commit();
      transactionStarted = false;
      return null;
    }

    const pesanan = rows[0];
    if (
      ['Kadaluarsa', 'Pembayaran Dibatalkan'].includes(pesanan.statusPembayaran) ||
      ['Dibatalkan', 'Dibatalkan Otomatis'].includes(pesanan.statusPesanan)
    ) {
      await connection.commit();
      transactionStarted = false;
      return {
        skipped: true,
        statusPesanan: pesanan.statusPesanan,
        statusPembayaran: pesanan.statusPembayaran,
      };
    }

    await connection.execute(
      `UPDATE Pembayaran
       SET statusPembayaran = 'Pembayaran Berhasil', tanggalPembayaran = NOW()
       WHERE idPesanan = ?`,
      [id]
    );

    if (pesanan.statusPesanan === 'Menunggu Pembayaran') {
      await connection.execute(
        `UPDATE Pesanan
         SET statusPesanan = 'Menunggu Konfirmasi Penjual',
             batasKonfirmasiAt = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
         WHERE idPesanan = ?`,
        [id]
      );
      shouldStartTimer = true;
      shouldNotifySeller = true;
    } else if (
      pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual' &&
      !pesanan.batasKonfirmasiAt
    ) {
      await connection.execute(
        `UPDATE Pesanan
         SET batasKonfirmasiAt = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
         WHERE idPesanan = ?`,
        [id]
      );
      shouldStartTimer = true;
    }

    await connection.commit();
    transactionStarted = false;
    transactionFinished = true;

    if (shouldStartTimer) {
      timerController.start_timer(id, timerController.DURASI_KONFIRMASI_MS);
    }
    if (shouldNotifySeller) {
      try {
        await layananNotifikasi.kirimNotifikasiPesananMasuk({
          idPesanan: id,
          idPenjual: pesanan.idPenjual,
          namaPembeli: pesanan.namaPembeli || 'Pembeli',
          totalHarga: Number(pesanan.totalHarga),
          metodePembayaran: pesanan.metodePembayaran || 'Midtrans',
          isLunas: true,
        });
      } catch (error) {
        console.error(
          `[aktifkanPesananSetelahPembayaran] Pesanan #${id} tersimpan, tetapi notifikasi penjual gagal:`,
          error
        );
      }
    }
  } catch (error) {
    if (transactionStarted && !transactionFinished) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [updated] = await db.execute(
    `SELECT statusPesanan,
            GREATEST(0, COALESCE(TIMESTAMPDIFF(SECOND, NOW(), batasKonfirmasiAt), 0)) AS sisaDetikDb
     FROM Pesanan WHERE idPesanan = ?`,
    [id]
  );
  const row = updated[0];
  const sisa = Number(row?.sisaDetikDb ?? 600);
  return {
    statusPesanan: row?.statusPesanan || 'Menunggu Konfirmasi Penjual',
    batasKonfirmasiAt: new Date(Date.now() + sisa * 1000).toISOString(),
  };
};

// 1. BUAT PESANAN (Checkout & Inisialisasi Pembayaran Midtrans)
const buatPesanan = async (req, res) => {
  const idPembeli = Number(req.user?.id);
  if (req.user?.role !== 'Pembeli' || !Number.isSafeInteger(idPembeli) || idPembeli <= 0) {
    return res.status(403).json({
      success: false,
      message: 'Hanya pembeli yang dapat membuat pesanan.',
    });
  }

  const connection = await db.getConnection();
  let transactionStarted = false;
  let transactionCommitted = false;
  try {
    const {
      idVoucher: idVoucherBody,
      items = [],
      alamatPengantaran,
      kodeVoucher,
      metodePembayaran = 'Midtrans',
      catatan,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Keranjang belanja kosong. Pilih minimal satu menu.',
      });
    }

    if (!alamatPengantaran || !String(alamatPengantaran).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Alamat pengantaran wajib diisi.',
      });
    }

    // Ambil data Pembeli (nama, email, no hp) untuk rincian Midtrans
    const [pembeliRows] = await connection.execute(
      'SELECT idPembeli, nama, email, nomorTelepon, alamat FROM Pembeli WHERE idPembeli = ?',
      [idPembeli]
    );
    const pembeli = pembeliRows[0];
    if (!pembeli) {
      return res.status(401).json({
        success: false,
        message: 'Akun pembeli tidak ditemukan. Silakan login kembali.',
      });
    }

    // Ambil semua idMenu dari items
    const menuIds = items.map((item) =>
      normalisasiIdMenu(item?.idMenu ?? item?.menuId ?? item?.id)
    );

    if (menuIds.some((idMenu) => !idMenu)) {
      return res.status(400).json({
        success: false,
        message: 'Menu yang dipilih tidak valid.',
      });
    }

    // --- LANGKAH 11 & 12: Cek Stok Menu (Entity Menu) ---
    const placeholders = menuIds.map(() => '?').join(',');
    await connection.beginTransaction();
    transactionStarted = true;
    const [menuRows] = await connection.execute(
      `SELECT idMenu, idPenjual, namaMenu, harga, stok, statusAktif
       FROM Menu
       WHERE idMenu IN (${placeholders})
       ORDER BY idMenu
       FOR UPDATE`,
      menuIds
    );

    const menuMap = new Map();
    menuRows.forEach((m) => menuMap.set(m.idMenu, m));

    const qtyPerMenu = new Map();
    const itemMenuIds = [];
    for (const [index, it] of items.entries()) {
      const mId = menuIds[index];
      const menuDb = menuMap.get(mId);

      if (!menuDb) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(404).json({
          success: false,
          message: `Menu dengan ID ${mId} tidak ditemukan di sistem.`,
        });
      }

      const jumlah = Number(it.qty ?? it.jumlah ?? 1);
      if (!Number.isSafeInteger(jumlah) || jumlah <= 0) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(400).json({
          success: false,
          message: `Jumlah menu "${menuDb.namaMenu}" harus berupa bilangan bulat positif.`,
        });
      }

      itemMenuIds.push({ idMenu: mId, jumlah });
      qtyPerMenu.set(mId, (qtyPerMenu.get(mId) || 0) + jumlah);
    }

    const konflikStok = [...qtyPerMenu.entries()]
      .map(([idMenu, jumlahDiminta]) => {
        const menu = menuMap.get(idMenu);
        const stokTersedia = Number(menu.stok ?? 0);
        return {
          idMenu,
          namaMenu: menu.namaMenu,
          jumlahDiminta,
          stokTersedia,
          tersedia: Number(menu.statusAktif) === 1 && stokTersedia >= jumlahDiminta,
        };
      })
      .filter((menu) => !menu.tersedia);

    if (konflikStok.length > 0) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({
        success: false,
        code: 'STOCK_INSUFFICIENT',
        message: konflikStok
          .map((menu) =>
            menu.stokTersedia <= 0
              ? `Menu "${menu.namaMenu}" sudah habis.`
              : `Stok "${menu.namaMenu}" tersisa ${menu.stokTersedia} porsi, sedangkan Anda meminta ${menu.jumlahDiminta}.`
          )
          .join(' '),
        data: { items: konflikStok },
      });
    }

    // Tentukan idPenjual dari hidangan yang dipesan
    const pemilikMenu = Number(menuRows[0]?.idPenjual);
    if (menuRows.some((menu) => Number(menu.idPenjual) !== pemilikMenu)) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({
        success: false,
        message: 'Dalam satu pesanan, menu harus berasal dari toko yang sama.',
      });
    }
    const idPenjual = pemilikMenu;

    // Hitung subtotal item dari harga resmi database
    let totalHargaItem = 0;
    const detailItems = items.map((it, index) => {
      const { idMenu: mId, jumlah: qty } = itemMenuIds[index];
      const menuDb = menuMap.get(mId);
      const hargaSatuan = Math.round(Number(menuDb.harga));
      const subtotal = hargaSatuan * qty;
      totalHargaItem += subtotal;

      return {
        idMenu: mId,
        namaMenu: menuDb.namaMenu,
        jumlah: qty,
        hargaSatuan,
        subtotal,
      };
    });

    // Validate and reserve the voucher quota in the same transaction as the order.
    let idVoucher = null;
    let totalDiskon = 0;
    let kodeVoucherAktif = null;

    const adaKodeVoucher = kodeVoucher !== undefined && kodeVoucher !== null;
    const adaIdVoucher =
      idVoucherBody !== undefined && idVoucherBody !== null && idVoucherBody !== '';
    if (adaKodeVoucher || adaIdVoucher) {
      const hasilVoucher = await validasiVoucherCheckout(connection, {
        idVoucher: idVoucherBody,
        kodeVoucher,
        idPenjual,
        subtotal: totalHargaItem,
        lock: true,
      });
      if (hasilVoucher.error) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(hasilVoucher.error.status).json({
          success: false,
          code: hasilVoucher.error.code,
          message: hasilVoucher.error.message,
        });
      }

      const voucher = hasilVoucher.value;
      idVoucher = voucher.idVoucher;
      kodeVoucherAktif = voucher.kodeVoucher;
      totalDiskon = voucher.nominalDiskon;

      const [kuotaResult] = await connection.execute(
        `UPDATE Voucher
         SET kuota = kuota - 1
         WHERE idVoucher = ? AND statusAktif = 1 AND kuota > 0 AND tanggalBerakhir >= NOW()`,
        [idVoucher]
      );
      if (kuotaResult.affectedRows !== 1) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(409).json({
          success: false,
          code: 'VOUCHER_UNAVAILABLE',
          message: 'Voucher sudah tidak tersedia. Pilih voucher lain sebelum checkout.',
        });
      }
    }

    // Total akhir yang harus dibayar pembeli (Item - Diskon + Ongkir)
    const biayaOngkir = BIAYA_ONGKIR_DAN_LAYANAN;
    const totalBayar = Math.max(0, totalHargaItem - totalDiskon + biayaOngkir);

    // Tentukan status awal berdasarkan metode pembayaran:
    // - COD -> langsung "Menunggu Konfirmasi Penjual" + timer 10 menit
    // - Non-COD (Midtrans) -> "Menunggu Pembayaran" (belum masuk ke penjual sampai pembayaran lunas!)
    const isCOD = isMetodeCOD(metodePembayaran);
    const statusAwalPesanan = isCOD ? 'Menunggu Konfirmasi Penjual' : 'Menunggu Pembayaran';
    const statusAwalPembayaran = isCOD ? 'Belum Dibayar (COD)' : 'Menunggu Pembayaran';

    // --- LANGKAH 15 & 16: Simpan Pesanan (Entity Pesanan) ---
    const [pesananResult] = await connection.execute(
      `INSERT INTO Pesanan 
        (idPembeli, idPenjual, idVoucher, tanggalPemesanan, kodeVoucher, alamatPengantaran, catatan, statusPesanan, batasKonfirmasiAt, totalHarga, totalDiskon) 
       VALUES (?, ?, ?, NOW(), ?, ?, ?, ?, ${isCOD ? 'DATE_ADD(NOW(), INTERVAL 10 MINUTE)' : 'NULL'}, ?, ?)`,
      [
        idPembeli,
        idPenjual,
        idVoucher,
        kodeVoucherAktif,
        String(alamatPengantaran).trim(),
        catatan ? String(catatan).trim() : null,
        statusAwalPesanan,
        totalBayar,
        totalDiskon,
      ]
    );

    const idPesanan = pesananResult.insertId;
    const orderId = `MD-${idPesanan}-${Date.now().toString().slice(-6)}`;

    const konflikReservasi = await reservasiStokPesanan(connection, qtyPerMenu);
    if (konflikReservasi) {
      const menu = menuMap.get(konflikReservasi.idMenu);
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({
        success: false,
        code: 'STOCK_INSUFFICIENT',
        message: menu
          ? `Stok "${menu.namaMenu}" baru saja berubah. Muat ulang keranjang dan sesuaikan jumlah sebelum checkout.`
          : 'Stok menu baru saja berubah. Muat ulang keranjang sebelum checkout.',
        data: {
          items: [
            {
              idMenu: konflikReservasi.idMenu,
              namaMenu: menu?.namaMenu || 'Menu',
              jumlahDiminta: qtyPerMenu.get(konflikReservasi.idMenu),
              stokTersedia: Number(menu?.stok ?? 0),
              tersedia: false,
            },
          ],
        },
      });
    }

    // --- LANGKAH 17–20: Simpan Detail Pesanan dari Keranjang (Entity DetailPesanan) ---
    for (const d of detailItems) {
      await connection.execute(
        `INSERT INTO DetailPesanan 
          (idPesanan, idMenu, jumlah, hargaSatuan, subtotal) 
         VALUES (?, ?, ?, ?, ?)`,
        [idPesanan, d.idMenu, d.jumlah, d.hargaSatuan, d.subtotal]
      );
    }

    // --- LANGKAH 21 & 22: Simpan Data Pembayaran (Entity Pembayaran) ---
    const [pembayaranResult] = await connection.execute(
      `INSERT INTO Pembayaran 
        (idPesanan, midtransOrderId, metodePembayaran, statusPembayaran, totalBayar, tanggalPembayaran) 
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [idPesanan, isCOD ? null : orderId, metodePembayaran, statusAwalPembayaran, totalBayar]
    );

    const idPembayaran = pembayaranResult.insertId;

    // --- LANGKAH 23 & 24: Hapus Data Keranjang (Entity Keranjang & ItemKeranjang) ---
    try {
      await connection.execute(
        `DELETE ik FROM ItemKeranjang ik 
         JOIN Keranjang k ON ik.idKeranjang = k.idKeranjang 
         WHERE k.idPembeli = ?`,
        [idPembeli]
      );
      await connection.execute(
        'UPDATE Keranjang SET totalHarga = 0 WHERE idPembeli = ?',
        [idPembeli]
      );
    } catch (cartErr) {
      // Abaikan jika keranjang local belum pernah disinkronkan ke DB
      console.warn('[buatPesanan] Keranjang DB tidak ditemukan/sudah kosong:', cartErr.message);
    }

    // --- LANGKAH 25 & 26: Proses Pembayaran via Layanan Midtrans [eksternal] ---
    // Inisialisasi Snap dilakukan sebelum commit agar gagal Midtrans tidak meninggalkan pesanan/keranjang menggantung
    let snapToken = null;
    let redirectUrl = null;
    let statusPesananFinal = statusAwalPesanan;
    let statusPembayaranFinal = statusAwalPembayaran;

    if (!isCOD && totalBayar > 0) {
      try {
        const itemSnapDetails = detailItems.map((item) => ({
          id: `MENU-${item.idMenu}`,
          price: Math.round(item.hargaSatuan),
          quantity: item.jumlah,
          name: item.namaMenu,
        }));

        if (totalDiskon > 0) {
          itemSnapDetails.push({
            id: 'DISKON-VOUCHER',
            price: -Math.round(totalDiskon),
            quantity: 1,
            name: `Potongan Voucher (${kodeVoucherAktif || 'Diskon'})`,
          });
        }

        if (biayaOngkir > 0) {
          itemSnapDetails.push({
            id: 'ONGKIR',
            price: Math.round(biayaOngkir),
            quantity: 1,
            name: 'Ongkos Kirim & Layanan MakanDulu',
          });
        }

        const sumItems = itemSnapDetails.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const midtransGross = sumItems > 0 ? sumItems : Math.round(totalBayar);

        const midtransRes = await buatTransaksiSnap({
          orderId,
          grossAmount: midtransGross,
          itemDetails: itemSnapDetails,
          customerDetails: {
            nama: pembeli.nama,
            email: pembeli.email,
            nomorTelepon: pembeli.nomorTelepon,
            alamat: alamatPengantaran,
          },
        });

        snapToken = midtransRes.token;
        redirectUrl = midtransRes.redirect_url;
      } catch (midtransError) {
        console.error('[buatPesanan] Gagal inisialisasi Midtrans Snap:', midtransError.message);
        if (transactionStarted) {
          await connection.rollback();
          transactionStarted = false;
        }
        return res.status(502).json({
          success: false,
          message: 'Gagal inisialisasi Midtrans Snap: ' + midtransError.message,
        });
      }
    }

    // Commit transaksi pesanan ke database
    await connection.commit();
    transactionCommitted = true;

    // Jika Non-COD namun totalBayar === 0 (100% terpotong voucher & ongkir 0), langsung aktifkan ke Penjual
    let batasKonfirmasiAt = null;
    if (!isCOD && totalBayar === 0) {
      const aktif = await aktifkanPesananSetelahPembayaran(idPesanan);
      statusPesananFinal = aktif?.statusPesanan || 'Menunggu Konfirmasi Penjual';
      statusPembayaranFinal = 'Pembayaran Berhasil';
      batasKonfirmasiAt = aktif?.batasKonfirmasiAt || null;
    }

    // Jika COD: langsung mulai timer 10 menit dan beri tahu penjual
    if (isCOD) {
      const [batasRows] = await db.execute(
        `SELECT GREATEST(0, COALESCE(TIMESTAMPDIFF(SECOND, NOW(), batasKonfirmasiAt), 600)) AS sisaDetikDb
         FROM Pesanan WHERE idPesanan = ?`,
        [idPesanan]
      );
      const sisaDetik = Number(batasRows[0]?.sisaDetikDb ?? 600);
      batasKonfirmasiAt = new Date(Date.now() + sisaDetik * 1000).toISOString();
      timerController.start_timer(idPesanan, timerController.DURASI_KONFIRMASI_MS);
      try {
        await layananNotifikasi.kirimNotifikasiPesananMasuk({
          idPesanan,
          idPenjual,
          namaPembeli: pembeli.nama,
          totalHarga: totalBayar,
          metodePembayaran,
          isLunas: false,
        });
      } catch (notificationError) {
        console.error(
          `[buatPesanan] Pesanan COD #${idPesanan} tersimpan, tetapi notifikasi penjual gagal:`,
          notificationError
        );
      }
    }

    // --- LANGKAH 27: Menampilkan Halaman Pembayaran ---
    return res.status(201).json({
      success: true,
      message: isCOD
        ? 'Pesanan COD berhasil dibuat dan diteruskan ke penjual.'
        : totalBayar === 0
        ? 'Pesanan berhasil dibuat dan diteruskan ke penjual.'
        : 'Pesanan berhasil dibuat. Silakan selesaikan pembayaran via Midtrans agar pesanan diteruskan ke penjual.',
      data: {
        idPesanan,
        orderNumber: `MKD-${String(idPesanan).padStart(5, '0')}`,
        idPembayaran,
        orderId,
        totalBayar,
        totalHargaItem,
        totalDiskon,
        biayaOngkir,
        metodePembayaran,
        statusPesanan: statusPesananFinal,
        statusPembayaran: statusPembayaranFinal,
        batasKonfirmasiAt,
        snapToken,
        redirectUrl,
      },
    });
  } catch (error) {
    if (transactionStarted && !transactionCommitted) {
      try {
        await connection.rollback();
      } catch {
        // Abaikan error rollback sekunder
      }
    }
    console.error('[PemesananController.buatPesanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat membuat pesanan: ' + error.message,
    });
  } finally {
    connection.release();
  }
};

// 2. WEBHOOK NOTIFIKASI MIDTRANS (LANGKAH 29–34)
const notifikasiMidtrans = async (req, res) => {
  try {
    let notif;
    try {
      notif = await verifikasiNotifikasi(req.body);
    } catch (error) {
      console.error('[Midtrans Webhook] Verifikasi notifikasi gagal:', error.message);
      return res.status(401).json({
        success: false,
        message: 'Notifikasi Midtrans tidak valid.',
      });
    }

    const orderId = notif.order_id;
    const transactionStatus = notif.transaction_status;
    const fraudStatus = notif.fraud_status;

    if (!orderId) {
      return res.status(400).json({ success: false, message: 'order_id tidak ditemukan.' });
    }

    // Ambil idPesanan dari orderId (misal: "MD-12-123456" -> 12)
    const match = orderId.match(/^MD-(\d+)/);
    const idPesanan = match ? Number(match[1]) : null;

    if (!idPesanan) {
      return res.status(400).json({ success: false, message: 'Format order_id tidak valid.' });
    }

    let statusBaruPembayaran = null;
    let statusBaruPesanan = null;

    if ((transactionStatus === 'capture' && fraudStatus === 'accept') || transactionStatus === 'settlement') {
      // --- LANGKAH 30–34: Pembayaran Non-COD Berhasil -> teruskan ke penjual & mulai timer 10 menit ---
      const aktif = await aktifkanPesananSetelahPembayaran(idPesanan);
      statusBaruPembayaran = aktif?.statusPembayaran || 'Pembayaran Berhasil';
      statusBaruPesanan = aktif?.statusPesanan || 'Menunggu Konfirmasi Penjual';
    } else if (['cancel', 'deny', 'expire'].includes(transactionStatus)) {
      const pembatalan = await batalkanPesananBelumDibayar(
        idPesanan,
        transactionStatus === 'expire' ? 'Kadaluarsa' : 'Pembayaran Dibatalkan'
      );
      statusBaruPembayaran = pembatalan.statusPembayaran || null;
      statusBaruPesanan = pembatalan.statusPesanan || null;
    } else if (transactionStatus === 'pending') {
      statusBaruPembayaran = 'Menunggu Pembayaran';
      await db.execute(
        `UPDATE Pembayaran SET statusPembayaran = ?
         WHERE idPesanan = ? AND statusPembayaran = 'Menunggu Pembayaran'`,
        [statusBaruPembayaran, idPesanan]
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Status pembayaran berhasil disinkronkan dari Midtrans.',
      data: { idPesanan, statusBaruPembayaran, statusBaruPesanan },
    });
  } catch (error) {
    console.error('[PemesananController.notifikasiMidtrans] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memproses webhook Midtrans: ' + error.message,
    });
  }
};

// 3. KONFIRMASI STATUS PEMBAYARAN SUKSES DARI FRONTEND (LANGKAH 30–35)
const konfirmasiPembayaranSelesai = async (req, res) => {
  const { idPesanan } = req.params;

  try {
    const [rows] = await db.execute(
      'SELECT idPesanan, statusPesanan FROM Pesanan WHERE idPesanan = ?',
      [idPesanan]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
    }

    // --- LANGKAH 31–34: Ubah Status Pembayaran -> "Pembayaran Berhasil", Pesanan -> "Menunggu Konfirmasi Penjual", mulai timer & notif penjual ---
    const aktif = await aktifkanPesananSetelahPembayaran(idPesanan);

    return res.status(200).json({
      success: true,
      message: 'Pembayaran berhasil diverifikasi. Pesanan diteruskan ke penjual.',
      data: {
        idPesanan: Number(idPesanan),
        orderNumber: `MKD-${String(idPesanan).padStart(5, '0')}`,
        statusPembayaran: 'Pembayaran Berhasil',
        statusPesanan: aktif?.statusPesanan || 'Menunggu Konfirmasi Penjual',
        batasKonfirmasiAt: aktif?.batasKonfirmasiAt || null,
      },
    });
  } catch (error) {
    console.error('[PemesananController.konfirmasiPembayaranSelesai] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status pembayaran: ' + error.message,
    });
  }
};

// 4. CEK STATUS PESANAN & PEMBAYARAN (Sekaligus Sinkron Midtrans jika masih Menunggu Pembayaran)
const getStatusPesanan = async (req, res) => {
  const { idPesanan } = req.params;

  try {
    const querySql = `
      SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.tanggalPemesanan, p.alamatPengantaran,
             p.catatan, p.statusPesanan, p.batasKonfirmasiAt,
             TIMESTAMPDIFF(SECOND, NOW(), p.batasKonfirmasiAt) AS sisaDetikDb,
             p.dikonfirmasiAt, p.totalHarga, p.totalDiskon, p.kodeVoucher,
             b.idPembayaran, b.midtransOrderId, b.metodePembayaran, b.statusPembayaran, b.totalBayar, b.tanggalPembayaran,
             penj.namaToko, penj.alamatToko,
             bp.pathFile AS buktiPathFile, bp.catatanPengantaran AS buktiCatatanPengantaran, bp.diunggahPada AS buktiDiunggahPada
      FROM Pesanan p
      LEFT JOIN Pembayaran b ON p.idPesanan = b.idPesanan
      LEFT JOIN Penjual penj ON p.idPenjual = penj.idPenjual
      LEFT JOIN bukti_pengantaran bp ON p.idPesanan = bp.idPesanan
      WHERE p.idPesanan = ?`;

    let [rows] = await db.execute(querySql, [idPesanan]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
    }

    let pesanan = rows[0];

    // Jika Non-COD masih "Menunggu Pembayaran", cek status riil ke Midtrans API
    if (
      pesanan.statusPesanan === 'Menunggu Pembayaran' &&
      pesanan.statusPembayaran === 'Menunggu Pembayaran' &&
      pesanan.midtransOrderId
    ) {
      let tx;
      try {
        tx = await cekStatusTransaksi(pesanan.midtransOrderId);
      } catch (error) {
        console.warn('[PemesananController.getStatusPesanan] Status Midtrans belum tersedia:', error.message);
      }

      const txStatus = tx?.transaction_status;
      const fraud = tx?.fraud_status;
      if (txStatus) {
        if (txStatus === 'settlement' || (txStatus === 'capture' && fraud === 'accept')) {
          await aktifkanPesananSetelahPembayaran(idPesanan);
          [rows] = await db.execute(querySql, [idPesanan]);
          pesanan = rows[0];
        } else if (['cancel', 'deny', 'expire'].includes(txStatus)) {
          const stBayar = txStatus === 'expire' ? 'Kadaluarsa' : 'Pembayaran Dibatalkan';
          await batalkanPesananBelumDibayar(idPesanan, stBayar);
          [rows] = await db.execute(querySql, [idPesanan]);
          pesanan = rows[0];
        }
      }
    }

    // Jika sedang "Menunggu Konfirmasi Penjual" tapi timer 10 menit sudah habis -> jalankan Auto Cancel
    if (
      pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual' &&
      pesanan.batasKonfirmasiAt &&
      Number(pesanan.sisaDetikDb ?? 0) <= 0
    ) {
      await autoCancelPesanan(idPesanan);
      [rows] = await db.execute(querySql, [idPesanan]);
      pesanan = rows[0];
    }

    const [items] = await db.execute(
      `SELECT dp.idDetailPesanan, dp.idMenu, dp.jumlah, dp.hargaSatuan, dp.subtotal,
              m.namaMenu, COALESCE(m.fotoUrl, m.foto) AS fotoUrl
       FROM DetailPesanan dp
       JOIN Menu m ON dp.idMenu = m.idMenu
       WHERE dp.idPesanan = ?`,
      [idPesanan]
    );

    const remainingSeconds =
      pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual'
        ? timerController.getSisaDetik(pesanan.idPesanan, Math.max(0, Number(pesanan.sisaDetikDb ?? 0)))
        : 0;
    const batasIsoUtc =
      pesanan.statusPesanan === 'Menunggu Konfirmasi Penjual' && pesanan.batasKonfirmasiAt
        ? new Date(Date.now() + remainingSeconds * 1000).toISOString()
        : null;

    return res.status(200).json({
      success: true,
      data: {
        ...pesanan,
        batasKonfirmasiAt: batasIsoUtc,
        orderNumber: `MKD-${String(pesanan.idPesanan).padStart(5, '0')}`,
        remainingSeconds,
        podImageUrl: pesanan.buktiPathFile || null,
        catatanPengantaran: pesanan.buktiCatatanPengantaran || null,
        items,
      },
    });
  } catch (error) {
    console.error('[PemesananController.getStatusPesanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil status pesanan.',
    });
  }
};

// 5. AMBIL RIWAYAT PESANAN PEMBELI (Untuk Halaman Riwayat & Ulasan)
const getRiwayatPesanan = async (req, res) => {
  const idPembeliToken = req.user?.id;
  const idPembeliQuery = req.query.idPembeli;
  const idPembeli = idPembeliToken || idPembeliQuery || 1;

  try {
    const [pesananRows] = await db.execute(
      `SELECT p.idPesanan, p.idPembeli, p.idPenjual, p.tanggalPemesanan, p.alamatPengantaran,
              p.statusPesanan, p.totalHarga, p.totalDiskon, p.kodeVoucher,
              b.idPembayaran, b.metodePembayaran, b.statusPembayaran, b.totalBayar,
              penj.namaToko, penj.alamatToko,
              u.idUlasan, u.rating, u.komentar, u.fotoUlasan, u.tanggalUlasan,
              bp.pathFile AS buktiPathFile, bp.catatanPengantaran AS buktiCatatanPengantaran
       FROM Pesanan p
       LEFT JOIN Pembayaran b ON p.idPesanan = b.idPesanan
       LEFT JOIN Penjual penj ON p.idPenjual = penj.idPenjual
       LEFT JOIN Ulasan u ON p.idPesanan = u.idPesanan
       LEFT JOIN bukti_pengantaran bp ON p.idPesanan = bp.idPesanan
       WHERE p.idPembeli = ?
       ORDER BY p.idPesanan DESC`,
      [idPembeli]
    );

    if (pesananRows.length === 0) {
      return res.status(200).json({
        success: true,
        data: [],
      });
    }

    const idPesananList = pesananRows.map((p) => p.idPesanan);
    const placeholders = idPesananList.map(() => '?').join(',');

    const [itemRows] = await db.execute(
      `SELECT dp.idDetailPesanan, dp.idPesanan, dp.idMenu, dp.jumlah, dp.hargaSatuan, dp.subtotal,
              m.namaMenu, COALESCE(m.fotoUrl, m.foto) AS fotoUrl, m.kategori
       FROM DetailPesanan dp
       JOIN Menu m ON dp.idMenu = m.idMenu
       WHERE dp.idPesanan IN (${placeholders})`,
      idPesananList
    );

    const itemsByPesanan = {};
    for (const item of itemRows) {
      if (!itemsByPesanan[item.idPesanan]) {
        itemsByPesanan[item.idPesanan] = [];
      }
      itemsByPesanan[item.idPesanan].push({
        id: `c-${item.idDetailPesanan}`,
        menuId: `menu-${item.idMenu}`,
        idMenu: item.idMenu,
        name: item.namaMenu,
        price: Number(item.hargaSatuan),
        qty: item.jumlah,
        subtotal: Number(item.subtotal),
        imageUrl: item.fotoUrl,
        category: item.kategori,
      });
    }

    const formattedOrders = pesananRows.map((p) => {
      const items = itemsByPesanan[p.idPesanan] || [];
      const statusRaw = String(p.statusPesanan || '').toLowerCase();
      let statusMapped = 'dimasak';
      if (statusRaw.includes('selesai')) statusMapped = 'selesai';
      else if (statusRaw.includes('menunggu konfirmasi pembeli') || statusRaw.includes('antar')) statusMapped = 'diantar';
      else if (statusRaw.includes('siap') || statusRaw.includes('terima')) statusMapped = 'dimasak';
      else if (statusRaw.includes('batal')) statusMapped = 'batal';

      return {
        id: `ord-${p.idPesanan}`,
        idPesanan: p.idPesanan,
        orderNumber: `MKD-${String(p.idPesanan).padStart(5, '0')}`,
        orderTime: p.tanggalPemesanan
          ? new Date(p.tanggalPemesanan).toLocaleString('id-ID', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })
          : '',
        tanggalPemesanan: p.tanggalPemesanan,
        status: statusMapped,
        statusPesananDb: p.statusPesanan,
        restaurant: p.namaToko || 'Mitra MakanDulu',
        restaurantAddress: p.alamatToko || '',
        idPenjual: p.idPenjual,
        items: items.map((it) => ({
          ...it,
          restaurant: p.namaToko || 'Mitra MakanDulu',
        })),
        ...(() => {
          const itemsSubtotal = items.reduce(
            (sum, it) => sum + Number(it.subtotal ?? it.price * it.qty),
            0
          );
          const totalDiskonVal = Number(p.totalDiskon || 0);
          const totalTagihan = Number(p.totalBayar ?? p.totalHarga ?? 0);
          const biayaTambahan = Math.max(0, totalTagihan + totalDiskonVal - itemsSubtotal);
          const serviceFeeVal = biayaTambahan >= 2000 ? 2000 : 0;
          const shippingFeeVal = Math.max(0, biayaTambahan - serviceFeeVal);
          return {
            subtotal: itemsSubtotal,
            shippingFee: shippingFeeVal,
            serviceFee: serviceFeeVal,
            discount: totalDiskonVal,
            total: totalTagihan,
          };
        })(),
        kodeVoucher: p.kodeVoucher || null,
        podImageUrl: p.buktiPathFile || null,
        catatanPengantaran: p.buktiCatatanPengantaran || null,
        paymentMethod: (p.metodePembayaran || 'Midtrans').toLowerCase(),
        statusPembayaran: p.statusPembayaran || 'Belum Dibayar',
        address: {
          label: 'Alamat Pengantaran',
          street: p.alamatPengantaran || 'Alamat tujuan',
          details: '',
        },
        review: p.idUlasan
          ? {
              idUlasan: p.idUlasan,
              rating: p.rating,
              komentar: p.komentar,
              fotoUlasan: p.fotoUlasan,
              tanggalUlasan: p.tanggalUlasan,
            }
          : null,
      };
    });

    return res.status(200).json({
      success: true,
      data: formattedOrders,
    });
  } catch (error) {
    console.error('[PemesananController.getRiwayatPesanan] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil riwayat pesanan: ' + error.message,
    });
  }
};

module.exports = {
  buatPesanan,
  notifikasiMidtrans,
  konfirmasiPembayaranSelesai,
  getStatusPesanan,
  getRiwayatPesanan,
};
