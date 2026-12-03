'use strict';

const express = require('express');
const multer = require('multer');
const router = express.Router();
const {
  requestFormBukti,
  unggah_bukti,
} = require('../controller/form_bukti_pengantaran_controller');
const { autentikasiJWT } = require('../middleware/autentikasiJWT');

const autentikasiOpsional = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return autentikasiJWT(req, res, next);
  }
  next();
};

// Gunakan memoryStorage agar seluruh validasi format & ukuran dieksekusi di controller
const uploadBuktiMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // Batas keras 20MB agar file >5MB masih masuk ke validasi controller
    files: 1,
  },
});

// requestFormBukti(idPesanan) -> halaman_form_bukti_pengantaran
router.get('/:idPesanan', autentikasiOpsional, requestFormBukti);

// unggah_bukti(file, idPesanan) -> validasi format + simpan bukti_pengantaran + update Pesanan
router.post('/:idPesanan/unggah', autentikasiOpsional, uploadBuktiMiddleware.single('file'), unggah_bukti);

// Error handler khusus upload berkas -> sesuai pesan diagram Alternative Flow #1
router.use((err, _req, res, _next) => {
  if (err) {
    return res.status(400).json({
      success: false,
      message: 'Format/Ukuran Berkas Tidak Sesuai',
      detail: err.message || 'Ukuran atau format berkas foto tidak didukung.',
    });
  }
  return res.status(500).json({
    success: false,
    message: 'Gagal memproses berkas bukti pengantaran.',
  });
});

module.exports = router;
