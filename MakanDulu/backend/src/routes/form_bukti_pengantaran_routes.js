'use strict';

const express = require('express');
const multer = require('multer');
const router = express.Router();
const {
  requestFormBukti,
  unggah_bukti,
  MAX_FILE_SIZE_BYTES,
} = require('../controller/form_bukti_pengantaran_controller');
const { autentikasiJWT, hanyaPenjual } = require('../middleware/autentikasiJWT');

router.use(autentikasiJWT, hanyaPenjual);

const uploadBuktiMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
    fields: 2,
    fieldSize: 4096,
    parts: 3,
  },
});

// requestFormBukti(idPesanan) -> halaman_form_bukti_pengantaran
router.get('/:idPesanan', requestFormBukti);

// unggah_bukti(file, idPesanan) -> validasi format + simpan bukti_pengantaran + update Pesanan
router.post('/:idPesanan/unggah', uploadBuktiMiddleware.single('file'), unggah_bukti);

// Error handler khusus upload berkas -> sesuai pesan diagram Alternative Flow #1
router.use((err, _req, res, next) => {
  if (!(err instanceof multer.MulterError)) return next(err);
  return res.status(400).json({
    success: false,
    message: 'Format/Ukuran Berkas Tidak Sesuai',
    detail: err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran berkas maksimal 5 MB.' : 'Periksa jumlah dan ukuran kolom unggahan.',
  });
});

module.exports = router;
