'use strict';

const express = require('express');
const router = express.Router();
const { ambilLaporanPenjualan } = require('../controller/laporan_penjualan_controller');
const { autentikasiJWT } = require('../middleware/autentikasiJWT');

router.get('/', autentikasiJWT, ambilLaporanPenjualan);

module.exports = router;
