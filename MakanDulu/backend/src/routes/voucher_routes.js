'use strict';

const express = require('express');
const router = express.Router();
const { autentikasiJWT } = require('../middleware/autentikasiJWT');
const {
  validasiVoucherPembeli,
  getVoucherPenjual,
  getDetailVoucherPenjual,
  tambahVoucher,
  perbaruiVoucher,
  aturStatusVoucher,
  hapusVoucher,
} = require('../controller/voucher_controller');

const hanyaPenjual = (req, res, next) => {
  if (req.user?.role !== 'Penjual') {
    return res.status(403).json({
      success: false,
      message: 'Pengelolaan voucher hanya tersedia untuk penjual.',
    });
  }
  return next();
};

const hanyaPembeli = (req, res, next) => {
  if (req.user?.role !== 'Pembeli') {
    return res.status(403).json({
      success: false,
      message: 'Validasi voucher hanya tersedia untuk pembeli.',
    });
  }
  return next();
};

router.post('/validate', autentikasiJWT, hanyaPembeli, validasiVoucherPembeli);
router.use(autentikasiJWT, hanyaPenjual);
router.get('/', getVoucherPenjual);
router.get('/:id', getDetailVoucherPenjual);
router.post('/', tambahVoucher);
router.put('/:id', perbaruiVoucher);
router.patch('/:id/status', aturStatusVoucher);
router.delete('/:id', hapusVoucher);

module.exports = router;
