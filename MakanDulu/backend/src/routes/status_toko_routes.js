'use strict';

const express = require('express');
const { autentikasiJWT } = require('../middleware/autentikasiJWT');
const { getStatusToko, bukaToko, tutupToko } = require('../controller/status_toko_controller');

const router = express.Router();

router.get('/', getStatusToko);
router.patch('/buka', autentikasiJWT, bukaToko);
router.patch('/tutup', autentikasiJWT, tutupToko);

module.exports = router;
