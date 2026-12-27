const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('node:crypto');
const { MAX_FILE_SIZE_BYTES, cocokDenganTipe, ekstensiFotoValid } = require('../validation/foto');

const { searchMenu } = require('../controller/pencarianMenu');
const {
  tambahMenu,
  getMenuPenjual,
  updateMenu,
  toggleStatusMenu,
  hapusMenu,
  uploadFotoMenu,
  cekStatusMenu,
} = require('../controller/menu_controller');
const { autentikasiJWT, hanyaPenjual } = require('../middleware/autentikasiJWT');

const uploadDir = path.join(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'), 'menu');

const uploadMenu = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1, fields: 0, parts: 1 },
});

async function simpanFoto(req, res, next) {
  const file = req.file;
  if (!file) return next();
  const ext = ekstensiFotoValid(file.mimetype, path.extname(file.originalname).toLowerCase());
  if (!ext || !cocokDenganTipe(file.buffer, file.mimetype)) {
    return res.status(400).json({ success: false, message: 'Format atau isi foto menu tidak sesuai.' });
  }
  file.filename = `menu-${randomUUID()}${ext}`;
  await fs.promises.mkdir(uploadDir, { recursive: true });
  await fs.promises.writeFile(path.join(uploadDir, file.filename), file.buffer, { flag: 'wx' });
  next();
}

// Foto 5 MB membutuhkan sekitar 6,67 MB setelah dikodekan dalam Base64.
const bacaMenu = [express.json({ limit: '7mb' }), express.urlencoded({ extended: true, limit: '1mb' })];
router.post('/upload-foto', autentikasiJWT, hanyaPenjual, uploadMenu.single('fotoMenu'), simpanFoto, uploadFotoMenu);

router.get('/search', searchMenu);
router.get('/status', cekStatusMenu);

router.get('/', autentikasiJWT, getMenuPenjual);
router.post('/', autentikasiJWT, hanyaPenjual, bacaMenu, tambahMenu);
router.put('/:idMenu', autentikasiJWT, hanyaPenjual, bacaMenu, updateMenu);
router.patch('/:idMenu/stok', autentikasiJWT, express.json(), express.urlencoded({ extended: true }), toggleStatusMenu);
router.delete('/:idMenu', autentikasiJWT, hapusMenu);

// Error handler khusus multer di rute menu
router.use((err, _req, res, next) => {
  if (!(err instanceof multer.MulterError)) return next(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto menu maksimal 5 MB.' : 'Unggah satu berkas foto menu.';
  return res.status(400).json({ success: false, message });
});

module.exports = router;
