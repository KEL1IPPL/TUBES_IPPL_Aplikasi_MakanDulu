'use strict';

const midtransClient = require('midtrans-client');
require('dotenv').config();

const serverKey = (
  process.env.MIDTRANS_SERVER_KEY ||
  process.env.api_key_midtrans || ''
).trim();

const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';

const normalisasiMetodePembayaran = (metodePembayaran) => {
  const metode = String(metodePembayaran || '').trim().toLowerCase();

  if (metode.includes('cod') && !metode.includes('non-cod')) {
    return { metodePembayaran: 'COD', enabledPayments: [] };
  }
  if (
    metode.includes('ewallet') ||
    metode.includes('e-wallet') ||
    metode.includes('qris') ||
    metode.includes('gopay') ||
    metode.includes('dana') ||
    metode.includes('ovo') ||
    metode === 'midtrans'
  ) {
    const penyedia = ['gopay', 'dana', 'ovo'].find((name) => metode.includes(name));
    const namaPenyedia = penyedia === 'gopay' ? 'GoPay' : penyedia?.toUpperCase();
    const enabledPayment = penyedia || (metode.includes('qris') ? 'qris' : 'gopay');
    return {
      metodePembayaran: namaPenyedia
        ? `E-Wallet (${namaPenyedia})`
        : enabledPayment === 'qris'
        ? 'E-Wallet (QRIS)'
        : 'E-Wallet (GoPay)',
      enabledPayments: [enabledPayment],
    };
  }
  if (metode.includes('bank bca')) {
    return { metodePembayaran: 'Transfer Bank (Bank BCA)', enabledPayments: ['bca_va'] };
  }
  if (metode.includes('bank bni')) {
    return { metodePembayaran: 'Transfer Bank (Bank BNI)', enabledPayments: ['bni_va'] };
  }
  if (metode.includes('bank mandiri')) {
    return { metodePembayaran: 'Transfer Bank (Bank Mandiri)', enabledPayments: ['echannel'] };
  }
  if (metode.includes('bank lainnya')) {
    return { metodePembayaran: 'Transfer Bank (Bank Lainnya)', enabledPayments: ['other_va'] };
  }

  return null;
};

// Inisialisasi Midtrans Snap API Client
const snap = new midtransClient.Snap({
  isProduction: isProduction,
  serverKey: serverKey,
  clientKey: (process.env.MIDTRANS_CLIENT_KEY || '').trim(),
});

// DANA memerlukan SNAP_API untuk mendapatkan order_id merchant. GoPay QRIS
// mengembalikan 404 dengan header itu, jadi pisahkan klien untuk request paralel.
const snapDana = new midtransClient.Snap(snap.apiConfig.get());
snapDana.httpClient.http_client.defaults.headers.get['transaction-source'] = 'SNAP_API';

// Sertakan webhook publik saat checkout lokal tanpa mengganti tujuan di dashboard.
const notificationUrl = process.env.MIDTRANS_NOTIFICATION_URL?.trim();
if (notificationUrl) {
  const url = new URL(notificationUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || notificationUrl.includes(',')) {
    throw new Error('MIDTRANS_NOTIFICATION_URL harus berupa satu URL HTTPS.');
  }
  snap.httpClient.http_client.defaults.headers.post['X-Append-Notification'] = url.href;
}

/**
 * Buat transaksi Snap Midtrans untuk pembayaran online (E-Wallet, VA, QRIS, Kartu).
 * @param {Object} params
 * @param {string} params.orderId
 * @param {number} params.grossAmount
 * @param {Array} params.itemDetails
 * @param {Object} params.customerDetails
 * @returns {Promise<{token: string, redirect_url: string}>}
 */
const buatTransaksiSnap = async ({
  orderId,
  grossAmount,
  itemDetails = [],
  customerDetails = {},
  enabledPayments,
}) => {
  if (!Array.isArray(enabledPayments) || enabledPayments.length === 0) {
    throw new Error('Metode pembayaran Midtrans yang diizinkan wajib ditentukan.');
  }

  const parameter = {
    enabled_payments: enabledPayments,
    transaction_details: {
      order_id: orderId,
      gross_amount: Math.round(grossAmount),
    },
    customer_details: {
      first_name: customerDetails.nama || 'Pelanggan MakanDulu',
      email: customerDetails.email || 'pelanggan@makandulu.id',
      phone: customerDetails.nomorTelepon || customerDetails.phone || '081234567890',
      billing_address: {
        address: customerDetails.alamat || 'Indonesia',
      },
      shipping_address: {
        address: customerDetails.alamat || 'Indonesia',
      },
    },
  };

  if (itemDetails.length > 0) {
    parameter.item_details = itemDetails.map((item) => ({
      id: String(item.id || item.idMenu || 'item').substring(0, 50),
      price: Math.round(Number(item.price ?? item.hargaSatuan ?? 0)),
      quantity: Math.max(1, Math.round(Number(item.quantity ?? item.qty ?? item.jumlah ?? 1))),
      name: String(item.name || item.namaMenu || 'Hidangan').substring(0, 50),
    }));

    // Pastikan transaction_details.gross_amount selalu sama persis dengan jumlah item_details
    parameter.transaction_details.gross_amount = parameter.item_details.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );
  }

  const res = await snap.createTransaction(parameter);
  return {
    token: res.token,
    redirect_url: res.redirect_url,
  };
};

/**
 * Cek status transaksi pembayaran langsung dari server Midtrans.
 * @param {string} referensi transaction_id atau order_id
 * @param {string} [metodePembayaran] Metode yang tersimpan saat checkout
 * @returns {Promise<Object>}
 */
const cekStatusTransaksi = async (referensi, metodePembayaran = '') => {
  if (typeof referensi !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(referensi)) {
    throw new Error('Referensi transaksi Midtrans tidak valid.');
  }
  const client = /dana/i.test(metodePembayaran) ? snapDana : snap;
  return client.transaction.status(referensi);
};

const normalisasiWaktuKadaluarsaMidtrans = (expiryTime) => {
  if (!expiryTime) return null;

  const timestamp = String(expiryTime).trim();
  const timestampWithSeparator = timestamp.includes('T')
    ? timestamp
    : timestamp.replace(' ', 'T');
  const timestampWithTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestampWithSeparator)
    ? timestampWithSeparator
    : `${timestampWithSeparator}+07:00`;
  const parsed = new Date(timestampWithTimezone);

  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const isTransaksiBerhasil = (transactionStatus, fraudStatus) => {
  const status = String(transactionStatus || '').toLowerCase();
  const fraud = String(fraudStatus || '').toLowerCase();
  return ['settlement', 'capture'].includes(status) && (!fraud || fraud === 'accept');
};

module.exports = {
  snap,
  normalisasiMetodePembayaran,
  buatTransaksiSnap,
  cekStatusTransaksi,
  normalisasiWaktuKadaluarsaMidtrans,
  isTransaksiBerhasil,
};
