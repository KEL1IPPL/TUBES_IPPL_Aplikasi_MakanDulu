'use strict';

const express = require('express');
const router = express.Router();
const {
  getStatusPesanan,
  getPesananAktifPembeliTracking,
  perbaruiStatusPesanan,
  streamStatusPesanan,
} = require('../controller/tracking_pesanan_controller');
const { autentikasiJWT } = require('../middleware/autentikasiJWT');

const autentikasiOpsional = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return autentikasiJWT(req, res, next);
  }
  next();
};

// GET /api/tracking/pembeli/aktif -> Pesanan aktif pembeli untuk menu "Pesanan Saya"
router.get('/pembeli/aktif', autentikasiOpsional, getPesananAktifPembeliTracking);

// GET /api/tracking/:idPesanan/stream -> Push SSE saat status pesanan aktif berubah
router.get('/:idPesanan/stream', streamStatusPesanan);

// GET /api/tracking/:idPesanan -> getStatusPesanan(idPesanan) + indikator progress bar
router.get('/:idPesanan', autentikasiOpsional, getStatusPesanan);

// PATCH / POST /api/tracking/:idPesanan/status -> Pembaruan status ("Disiapkan" -> "Sedang Diantar")
router.patch('/:idPesanan/status', autentikasiOpsional, perbaruiStatusPesanan);
router.post('/:idPesanan/status', autentikasiOpsional, perbaruiStatusPesanan);

module.exports = router;
