'use strict';

const sudahLunas = (status) => ['settlement', 'Pembayaran Berhasil'].includes(status);
const menungguPenjual = (status) => ['diproses', 'Menunggu Konfirmasi Penjual'].includes(status);
const nomorPesanan = (id) => `MKD-${String(id).padStart(5, '0')}`;

module.exports = { sudahLunas, menungguPenjual, nomorPesanan };
