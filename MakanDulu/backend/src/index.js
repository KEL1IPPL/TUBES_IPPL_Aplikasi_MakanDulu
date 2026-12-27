
'use strict';

require('dotenv').config();

// ERROR HANDLING PROCESS

process.on('uncaughtException', (err) => {
    console.error('UNCAUGHT EXCEPTION:', err);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    console.error('UNHANDLED REJECTION:', reason);
    process.exit(1);
});

process.on('exit', (code) => {
    console.log('PROSES BERHENTI DENGAN CODE:', code);
});

// IMPORT MODULE

const express = require('express');
const cors = require('cors');
const path = require('path');

// IMPORT ROUTES

const menuRoutes = require('./routes/pencarianMenu');
const katalogRoutes = require('./routes/katalog_routes');
const authRoutes = require('./routes/autentikasiperan');
const preferenceRoutes = require('./routes/halaman_preferensi_makanan');
const ocrRoutes = require('./routes/pembaca_foto');
const pemesananRoutes = require('./routes/pemesanan_routes');
const pembayaranRoutes = require('./routes/pembayaran_routes');
const pesananRoutes = require('./routes/pesanan_routes');
const trackingRoutes = require('./routes/tracking_routes');
const formBuktiPengantaranRoutes = require('./routes/form_bukti_pengantaran_routes');
const keranjangRoutes = require('./routes/keranjang_routes');
const ulasanRoutes = require('./routes/ulasan_routes');
const laporanPenjualanRoutes = require('./routes/laporan_penjualan_routes');
const voucherRoutes = require('./routes/voucher_routes');
const statusTokoRoutes = require('./routes/status_toko_routes');

// IMPORT SERVICES DAN CONTROLLER

const { verifikasiMailer } = require('./services/mailtrap');

const {
    pulihkanTimerSaatStartup
} = require('./controller/timer_controller');

const {
    mulaiSchedulerAutoComplete
} = require('./controller/controller_auto_complete');

// VALIDASI ENVIRONMENT

if (!process.env.JWT_SECRET) {
    throw new Error('Konfigurasi JWT_SECRET belum diatur.');
}

// INISIALISASI EXPRESS

const app = express();
app.disable('x-powered-by');

const PORT = Number(process.env.PORT || 3001);
const HOST = '0.0.0.0';

// KONFIGURASI CORS

const allowedOrigins = [
    'http://localhost:3000',
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',

    // Domain frontend production
    ...(process.env.FRONTEND_URL || '')
        .split(',')
        .map(url => url.trim())
        .filter(Boolean)
];

app.use(cors({
    origin: allowedOrigins,
    credentials: true
}));

// Menu memeriksa identitas penjual sebelum membaca foto dalam JSON atau multipart.
app.use('/api/menu', menuRoutes);

// MIDDLEWARE

app.use(express.json({
    limit: '1mb'
}));

app.use(express.urlencoded({
    extended: true,
    limit: '1mb'
}));

// STATIC FILE

const uploadDirectory =
    process.env.UPLOAD_DIR ||
    path.join(__dirname, '../uploads');

app.use('/uploads', express.static(uploadDirectory));

// ROOT ENDPOINT

app.get('/', (req, res) => {
    res.status(200).send(
        'Backend MakanDulu berhasil berjalan!'
    );
});

// HEALTH CHECK

app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Backend MakanDulu berhasil terhubung',
        environment: process.env.NODE_ENV || 'development',
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    });
});

// API ROUTES

app.use('/api/auth', authRoutes);

app.use('/api/katalog', katalogRoutes);

app.use(
    '/api/halaman-preferensi-makanan',
    preferenceRoutes
);

app.use('/api/pemesanan', pemesananRoutes);

app.use('/api/pembayaran', pembayaranRoutes);

app.use('/api/pesanan', pesananRoutes);

app.use('/api/tracking', trackingRoutes);

app.use(
    '/api/form-bukti-pengantaran',
    formBuktiPengantaranRoutes
);

app.use('/api/keranjang', keranjangRoutes);

app.use('/api/ulasan', ulasanRoutes);

app.use(
    '/api/laporan-penjualan',
    laporanPenjualanRoutes
);

app.use('/api/voucher', voucherRoutes);
app.use('/api/status-toko', statusTokoRoutes);

// OCR DOKUMEN LEGALITAS

app.use('/api/dokumen', ocrRoutes);

app.use('/api/v1/dokumen', ocrRoutes);

// WEBHOOK MIDTRANS

app.post('/api/midtrans/webhook', require('./controller/pemesanan_controller').notifikasiMidtrans);

// ERROR 404

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message:
            `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`
    });
});

// GLOBAL EXPRESS ERROR HANDLER

app.use((err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }
    if (err.status === 413) {
        return res.status(413).json({ success: false, message: 'Ukuran permintaan terlalu besar.' });
    }
    console.error('[SERVER ERROR]', err.message);

    res.status(err.status || 500).json({
        success: false,
        message:
            process.env.NODE_ENV === 'production'
                ? 'Terjadi kesalahan pada server.'
                : err.message
    });
});

// STARTUP SERVER

const startServer = async () => {
    try {
        // Pulihkan timer pesanan dari database
        await pulihkanTimerSaatStartup();

        console.log('[TIMER] Timer berhasil dipulihkan');

        // Jalankan scheduler auto complete
        mulaiSchedulerAutoComplete();

        console.log('[SCHEDULER] Scheduler aktif');

        // Jalankan HTTP server
        app.listen(PORT, HOST, () => {
            console.log('================================');
            console.log('BACKEND MAKANDULU BERJALAN');
            console.log(`Host : ${HOST}`);
            console.log(`Port : ${PORT}`);
            console.log(
                `Mode : ${process.env.NODE_ENV || 'development'}`
            );
            console.log('================================');
        });

        // Verifikasi layanan email
        try {
            await verifikasiMailer();

            console.log('[MAILER] SMTP siap digunakan');

        } catch (error) {
            console.error('[MAILER] SMTP tidak siap:', {
                code: error.code,
                responseCode: error.responseCode,
                command: error.command,
                response: error.response
            });
        }

    } catch (error) {
        console.error('[STARTUP ERROR]', error);

        process.exit(1);
    }
};

// JALANKAN SERVER

if (require.main === module) {
    startServer();
}

module.exports = app;
