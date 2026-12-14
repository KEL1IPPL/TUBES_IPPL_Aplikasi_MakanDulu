'use strict';

const express = require('express');
const db = require('./config/db');
const { notifikasiMidtrans } = require('./controller/pemesanan_controller');

if (!(process.env.MIDTRANS_SERVER_KEY || process.env.api_key_midtrans || '').trim()) {
  throw new Error('MIDTRANS_SERVER_KEY wajib diatur untuk webhook.');
}

// Proses publik terpisah dari API lokal, tanpa router pengguna, file, atau scheduler.
const app = express();
app.disable('x-powered-by');

app.get('/api/health', async (_req, res) => {
  try {
    await db.query(
      'SELECT b.midtransOrderId, b.midtransTransactionId, b.statusPembayaran, p.statusPesanan ' +
      'FROM Pembayaran b JOIN Pesanan p USING (idPesanan) LIMIT 0'
    );
    res.json({ success: true });
  } catch (error) {
    console.error('[health] Database tidak tersedia:', error.code);
    res.status(503).json({ success: false });
  }
});

app.post('/api/pembayaran/notifikasi', express.json({ limit: '128kb' }), (req, res) => {
  res.locals.webhookPublik = true;
  return notifikasiMidtrans(req, res);
});

app.use((_req, res) => res.sendStatus(404));
app.use((error, _req, res, _next) => {
  res.status(error.status || 500).json({ success: false });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3002);
  app.listen(port, '0.0.0.0', () => console.log('Webhook Midtrans aktif di port', port));
}

module.exports = app;
