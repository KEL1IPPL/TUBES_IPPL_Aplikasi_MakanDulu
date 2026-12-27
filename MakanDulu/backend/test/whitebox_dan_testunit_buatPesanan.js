const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/db');
const { snap } = require('../src/services/layanan_midtrans');
const timer = require('../src/controller/timer_controller');
const notifikasi = require('../src/services/layanan_notifikasi');

const {
  buatPesanan
} = require('../src/controller/pemesanan_controller');

function buatResponse() {
  return {
    status(code) {
      this.code = code;
      return this;
    },
    json(data) {
      this.data = data;
    }
  };
}

const pembeli = { idPembeli: 1, nama: 'Ayu', email: 'ayu@example.test' };
const menu = {
  idMenu: 11, idPenjual: 7, namaMenu: 'Nasi Goreng', harga: 15000,
  stok: 5, statusAktif: 1, statusToko: 1,
};
const minuman = { ...menu, idMenu: 12, namaMenu: 'Es Teh', harga: 5000 };
const voucher = {
  idVoucher: 3, idPenjual: 7, kodeVoucher: 'HEMAT10',
  jenisDiskon: 'Persentase', nilaiDiskon: 10, minimalBelanja: 30000,
  statusAktif: 1, masihBerlaku: 1, kuota: 1,
};
const pesanan = {
  metodePembayaran: 'COD',
  alamatPengantaran: 'Jl. Melati 10',
  items: [{ idMenu: 11, qty: 2 }, { idMenu: 12, qty: 1 }],
};
const pakaiVoucher = { kodeVoucher: 'HEMAT10' };
const nonTunai = { metodePembayaran: 'E-Wallet (GoPay)' };

async function checkout(t, { role = 'Pembeli', body = pesanan, kondisi = {} }) {
  const transaksi = [];
  const query = [];
  const connection = {
    beginTransaction() { transaksi.push('begin'); },
    commit() { transaksi.push('commit'); },
    rollback() { transaksi.push('rollback'); },
    release() { transaksi.push('release'); },
    async execute(sql, params) {
      sql = sql.trim().replace(/\s+/g, ' ');
      query.push({ sql, params });
      if (sql.includes('FROM Pembeli ')) {
        return [kondisi.tanpaPembeli || params[0] !== pembeli.idPembeli ? [] : [pembeli]];
      }
      if (sql.includes('FROM Menu ')) {
        const daftar = kondisi.menu ?? [menu, minuman];
        return [daftar.filter(m => params.includes(m.idMenu))];
      }
      if (sql.includes('FROM Voucher ')) {
        return [params[0] === voucher.kodeVoucher ? [{ ...voucher, ...kondisi.voucher }] : []];
      }
      if (sql.startsWith('UPDATE Voucher ')) {
        return [{ affectedRows: kondisi.kuotaBerubah ? 0 : 1 }];
      }
      if (sql.startsWith('INSERT INTO Pesanan ')) return [{ insertId: 101 }];
      if (sql.startsWith('UPDATE Menu ')) {
        return [{ affectedRows: params[1] === kondisi.gagalReservasi ? 0 : 1 }];
      }
      if (sql.startsWith('INSERT INTO Pembayaran ')) return [{ insertId: 202 }];
      if (/^(INSERT INTO DetailPesanan |DELETE ik |UPDATE Keranjang |UPDATE Pembayaran )/.test(sql)) {
        return [{ affectedRows: 1 }];
      }
      throw new Error('Query tidak dikenali: ' + sql);
    },
  };

  const get = t.mock.method(db, 'getConnection', async () => connection);
  const batas = t.mock.method(db, 'execute', async () => [[{ sisaDetikDb: 600 }]]);
  const mulaiTimer = t.mock.method(timer, 'start_timer', () => {});
  const kirim = t.mock.method(notifikasi, 'kirimNotifikasiPesananMasuk', async () => {});
  const snapMock = t.mock.method(snap, 'createTransaction', async () => {
    if (kondisi.midtransGagal) throw new Error('Snap tidak tersedia');
    return { token: 'token-uji', redirect_url: 'https://example.test/bayar' };
  });
  if (kondisi.midtransGagal) t.mock.method(console, 'error', () => {});

  const req = { user: { id: 1, role }, body: structuredClone(body) };
  const res = buatResponse();
  await buatPesanan(req, res);

  const parameter = awal => query.filter(q => q.sql.startsWith(awal)).map(q => q.params);
  return { res, transaksi, parameter, get, query, batas, mulaiTimer, kirim, snapMock };
}

const ringkasan = { berhasil: 0, gagal: 0 };

function ujiPath(kasus, periksa) {
  const { path, nama, status } = kasus;
  const label = `Path ${path} (TC${String(path).padStart(2, '0')})`;
  test(`${label} - ${nama}`, async (t) => {
    let hasil;
    t.after(() => {
      const aktual = hasil?.res.code ?? 'tanpa respons';
      const lulus = t.passed;
      ringkasan[lulus ? 'berhasil' : 'gagal']++;
      t.diagnostic(`${label} | ${lulus ? 'BERHASIL' : 'GAGAL'} | HTTP harapan ${status}, aktual ${aktual}`);
    });

    hasil = await checkout(t, kasus);
    assert.equal(hasil.res.code, status, hasil.res.data?.message);
    assert.equal(hasil.res.data.success, status === 201);
    await periksa(hasil, kasus);
  });
}

test.after((t) => {
  t.diagnostic(`Total ${ringkasan.berhasil + ringkasan.gagal} path | BERHASIL ${ringkasan.berhasil} | GAGAL ${ringkasan.gagal}`);
});

const ditolak = [
  {
    path: 1, nama: 'Pengguna bukan pembeli (role Penjual)',
    role: 'Penjual', body: {}, status: 403, pesan: /Hanya pembeli/,
    tanpaKoneksi: true, tanpaQuery: true,
  },
  {
    path: 2, nama: 'Metode pembayaran XYZ tidak valid',
    body: { metodePembayaran: 'XYZ' }, status: 400, pesan: /tidak didukung/,
    tanpaQuery: true,
  },
  {
    path: 3, nama: 'Keranjang kosong (items = [])',
    body: { items: [] }, status: 400, pesan: /Keranjang belanja kosong/,
    tanpaQuery: true,
  },
  {
    path: 4, nama: 'Alamat pengantaran hanya berisi spasi',
    body: { items: [{ idMenu: 1 }], alamatPengantaran: ' ' },
    status: 400, pesan: /Alamat pengantaran/, tanpaQuery: true,
  },
  {
    path: 5, nama: 'Akun pembeli ID 1 tidak ditemukan',
    kondisi: { tanpaPembeli: true }, status: 401, pesan: /Akun pembeli tidak ditemukan/,
    sebelumTransaksi: true,
  },
  {
    path: 6, nama: 'ID menu 0 tidak valid',
    body: { ...pesanan, items: [{ idMenu: 0, qty: 1 }] }, status: 400, pesan: /Menu yang dipilih tidak valid/,
    sebelumTransaksi: true,
  },
  {
    path: 7, nama: 'Toko tutup (statusToko = 0)',
    kondisi: { menu: [{ ...menu, statusToko: 0 }, minuman] }, status: 409, kode: 'TOKO_TUTUP',
  },
  {
    path: 8, nama: 'Menu ID 99 tidak ditemukan',
    body: { ...pesanan, items: [{ idMenu: 99, qty: 1 }] }, status: 404, pesan: /Menu dengan ID 99 tidak ditemukan/,
  },
  {
    path: 9, nama: 'Jumlah menu ID 11 nol',
    body: { ...pesanan, items: [{ idMenu: 11, qty: 0 }] }, status: 400, pesan: /bilangan bulat positif/,
  },
  {
    path: 10, nama: 'Menu ID 11 dipesan 3 + 3 porsi, stok 5',
    body: { ...pesanan, items: [{ idMenu: 11, qty: 3 }, { idMenu: 11, qty: 3 }] },
    status: 409, kode: 'STOCK_INSUFFICIENT', pesan: /tersisa 5 porsi.*meminta 6/,
  },
  {
    path: 11, nama: 'Menu ID 11 tidak aktif meskipun stok cukup',
    kondisi: { menu: [{ ...menu, statusAktif: 0 }, minuman] }, status: 409, kode: 'STOCK_INSUFFICIENT',
  },
  {
    path: 12, nama: 'Menu dari dua penjual berbeda (ID 7 dan 8)',
    kondisi: { menu: [menu, { ...minuman, idPenjual: 8 }] }, status: 400, pesan: /toko yang sama/,
  },
  {
    path: 13, nama: 'Kode voucher SALAH tidak ditemukan',
    body: { ...pesanan, kodeVoucher: 'SALAH' }, status: 404, kode: 'VOUCHER_INVALID',
  },
  {
    path: 14, nama: 'Kuota HEMAT10 sudah habis saat diperiksa',
    body: { ...pesanan, ...pakaiVoucher }, kondisi: { voucher: { kuota: 0 } }, status: 409, kode: 'VOUCHER_EXHAUSTED',
  },
  {
    path: 15, nama: 'HEMAT10 valid tetapi pengurangan kuota gagal',
    body: { ...pesanan, ...pakaiVoucher }, kondisi: { kuotaBerubah: true }, status: 409, kode: 'VOUCHER_UNAVAILABLE',
  },
  {
    path: 16, nama: 'Reservasi menu ID 12 gagal setelah HEMAT10 dipakai',
    body: { ...pesanan, ...pakaiVoucher }, kondisi: { gagalReservasi: 12 },
    status: 409, kode: 'STOCK_INSUFFICIENT', pesan: /baru saja berubah/,
  },
];

for (const kasus of ditolak) {
  ujiPath(kasus, (hasil) => {
    const { kondisi, pesan, kode, tanpaKoneksi, tanpaQuery, sebelumTransaksi } = kasus;
    const { res, transaksi, parameter, get, query, snapMock, mulaiTimer, kirim } = hasil;
    assert.equal(get.mock.callCount(), tanpaKoneksi ? 0 : 1);
    if (tanpaQuery) assert.equal(query.length, 0);
    if (kode) assert.equal(res.data.code, kode);
    if (pesan) assert.match(res.data.message, pesan);
    if (tanpaKoneksi) assert.deepEqual(transaksi, []);
    else if (tanpaQuery || sebelumTransaksi) assert.deepEqual(transaksi, ['release']);
    else assert.deepEqual(transaksi, ['begin', 'rollback', 'release']);
    if (kondisi?.gagalReservasi) {
      assert.deepEqual(parameter('UPDATE Voucher'), [[3]]);
      assert.deepEqual(parameter('UPDATE Menu'), [[2, 11, 2], [1, 12, 1]]);
      assert.deepEqual(parameter('INSERT INTO DetailPesanan'), []);
    }
    assert.deepEqual(parameter('INSERT INTO Pembayaran'), []);
    assert.equal(snapMock.mock.callCount(), 0);
    assert.equal(mulaiTimer.mock.callCount(), 0);
    assert.equal(kirim.mock.callCount(), 0);
  });
}

function periksaPesananBerhasil(hasil, diskon, total) {
  const { res, transaksi, parameter } = hasil;
  const data = res.data.data;
  assert.equal(data.totalHargaItem, 35000);
  assert.equal(data.biayaOngkir, 12000);
  assert.equal(data.totalDiskon, diskon);
  assert.equal(data.totalBayar, total);
  assert.deepEqual(parameter('UPDATE Voucher'), diskon ? [[3]] : []);
  assert.deepEqual(parameter('UPDATE Menu'), [[2, 11, 2], [1, 12, 1]]);
  assert.deepEqual(parameter('INSERT INTO DetailPesanan'), [
    [101, 11, 2, 15000, 30000],
    [101, 12, 1, 5000, 5000],
  ]);
  assert.deepEqual(transaksi, ['begin', 'commit', 'release']);
  return data;
}

ujiPath({
  path: 17, nama: 'COD tanpa voucher, harga klien Rp1 diabaikan', status: 201,
  body: { ...pesanan, items: pesanan.items.map(item => ({ ...item, harga: 1 })) },
}, (hasil) => {
  const data = periksaPesananBerhasil(hasil, 0, 47000);
  assert.equal(data.statusPesanan, 'Menunggu Konfirmasi Penjual');
  assert.equal(data.statusPembayaran, 'Belum Dibayar (COD)');
  assert.equal(data.snapToken, null);
  assert.equal(hasil.snapMock.mock.callCount(), 0);
  assert.deepEqual(hasil.parameter('INSERT INTO Pembayaran'), [
    [101, null, 'COD', 'Belum Dibayar (COD)', 47000],
  ]);
  assert.equal(hasil.batas.mock.callCount(), 1);
  assert.equal(hasil.mulaiTimer.mock.callCount(), 1);
  assert.deepEqual(hasil.mulaiTimer.mock.calls[0].arguments, [101, 600000]);
  assert.equal(hasil.kirim.mock.callCount(), 1);
  assert.equal(hasil.kirim.mock.calls[0].arguments[0].totalHarga, 47000);
});

for (const kasus of [
  {
    path: 18, nama: 'GoPay tanpa voucher, Snap berhasil', status: 201,
    body: { ...pesanan, ...nonTunai }, diskon: 0, total: 47000,
  },
  {
    path: 19, nama: 'GoPay dengan HEMAT10, kuota tersedia dan Snap berhasil', status: 201,
    body: { ...pesanan, ...nonTunai, ...pakaiVoucher }, diskon: 3500, total: 43500,
  },
]) {
  ujiPath(kasus, (hasil, { diskon, total }) => {
    const data = periksaPesananBerhasil(hasil, diskon, total);
    assert.equal(data.statusPesanan, 'Menunggu Pembayaran');
    assert.equal(data.statusPembayaran, 'Menunggu Pembayaran');
    assert.equal(data.snapToken, 'token-uji');
    assert.equal(data.redirectUrl, 'https://example.test/bayar');
    assert.equal(hasil.snapMock.mock.callCount(), 1);
    const tagihan = hasil.snapMock.mock.calls[0].arguments[0];
    assert.deepEqual(tagihan.enabled_payments, ['gopay']);
    assert.deepEqual(tagihan.transaction_details, { order_id: data.orderId, gross_amount: total });
    assert.deepEqual(tagihan.item_details.map(i => [i.id, i.price, i.quantity]), [
      ['MENU-11', 15000, 2],
      ['MENU-12', 5000, 1],
      ...(diskon ? [['DISKON-VOUCHER', -3500, 1]] : []),
      ['ONGKIR', 12000, 1],
    ]);
    assert.deepEqual(hasil.parameter('INSERT INTO Pembayaran'), [
      [101, data.orderId, 'E-Wallet (GoPay)', 'Menunggu Pembayaran', total],
    ]);
    assert.deepEqual(hasil.parameter('UPDATE Pembayaran'), [['token-uji', 202]]);
    assert.equal(hasil.mulaiTimer.mock.callCount(), 0);
    assert.equal(hasil.kirim.mock.callCount(), 0);
  });
}

ujiPath({
  path: 20, nama: 'GoPay dengan HEMAT10, Snap gagal setelah reservasi', status: 502,
  body: { ...pesanan, ...nonTunai, ...pakaiVoucher }, kondisi: { midtransGagal: true },
}, (hasil) => {
  assert.match(hasil.res.data.message, /Gagal inisialisasi Midtrans Snap: Snap tidak tersedia/);
  assert.equal(hasil.snapMock.mock.callCount(), 1);
  assert.deepEqual(hasil.parameter('UPDATE Voucher'), [[3]]);
  assert.deepEqual(hasil.parameter('UPDATE Menu'), [[2, 11, 2], [1, 12, 1]]);
  assert.deepEqual(hasil.parameter('UPDATE Pembayaran'), []);
  assert.deepEqual(hasil.transaksi, ['begin', 'rollback', 'release']);
  assert.equal(hasil.mulaiTimer.mock.callCount(), 0);
  assert.equal(hasil.kirim.mock.callCount(), 0);
});
