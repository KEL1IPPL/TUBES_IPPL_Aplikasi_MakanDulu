'use strict';

const express = require('express');
const router = express.Router();
const {
  buatPesanan,
  getStatusPesanan,
  getRiwayatPesanan,
} = require('../controller/pemesanan_controller');
const { getVoucherAktif } = require('../controller/voucher_controller');
const { autentikasiJWT } = require('../middleware/autentikasiJWT');

const hanyaPembeli = (req, res, next) => {
  if (req.user?.role !== 'Pembeli') {
    return res.status(403).json({
      success: false,
      message: 'Hanya pembeli yang dapat membuat pesanan.',
    });
  }
  return next();
};

// Helper middleware opsional jika token ada
const autentikasiOpsional = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return autentikasiJWT(req, res, next);
  }
  next();
};

// POST /api/pemesanan -> Buat pesanan & inisialisasi Midtrans Snap
router.post('/', autentikasiJWT, hanyaPembeli, buatPesanan);

// GET /api/pemesanan/vouchers -> Ambil daftar voucher aktif dari DB
router.get('/vouchers', getVoucherAktif);

// GET /api/pemesanan/riwayat -> Ambil riwayat pesanan pembeli
router.get('/riwayat', autentikasiOpsional, getRiwayatPesanan);

// GET /api/pemesanan/:idPesanan -> Cek status pesanan & detail item
router.get('/:idPesanan', autentikasiOpsional, getStatusPesanan);

module.exports = router;
