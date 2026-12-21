'use strict';

const BIAYA_ONGKIR_DAN_LAYANAN = 12000;

const normalisasiIdMenu = (nilai) => {
  const angka = typeof nilai === 'number'
    ? nilai
    : Number(String(nilai ?? '').replace(/\D/g, ''));
  return Number.isSafeInteger(angka) && angka > 0 ? angka : null;
};

const ambilItemCheckout = async (executor, items, { kunciMenu = false } = {}) => {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      error: {
        status: 400,
        code: 'ITEMS_INVALID',
        message: 'Keranjang belanja kosong. Pilih minimal satu menu.',
      },
    };
  }

  const jumlahPerMenu = new Map();
  for (const item of items) {
    const idMenu = normalisasiIdMenu(item?.idMenu ?? item?.menuId ?? item?.id);
    const jumlah = Number(item?.qty ?? item?.jumlah);
    if (!idMenu || !Number.isSafeInteger(jumlah) || jumlah <= 0) {
      return {
        error: {
          status: 400,
          code: 'ITEMS_INVALID',
          message: 'Data menu atau jumlah pesanan tidak valid.',
        },
      };
    }
    const total = (jumlahPerMenu.get(idMenu) || 0) + jumlah;
    if (!Number.isSafeInteger(total)) {
      return {
        error: {
          status: 400,
          code: 'ITEMS_INVALID',
          message: 'Jumlah menu yang dipesan terlalu besar.',
        },
      };
    }
    jumlahPerMenu.set(idMenu, total);
  }

  const idMenuList = [...jumlahPerMenu.keys()].sort((a, b) => a - b);
  const placeholders = idMenuList.map(() => '?').join(', ');
  const [menuRows] = await executor.execute(
    `SELECT idMenu, idPenjual, namaMenu, harga, stok, statusAktif
     FROM Menu
     WHERE idMenu IN (${placeholders})
     ORDER BY idMenu ${kunciMenu ? 'FOR UPDATE' : ''}`,
    idMenuList
  );
  const menuMap = new Map(menuRows.map((menu) => [Number(menu.idMenu), menu]));
  if (menuMap.size !== idMenuList.length) {
    return {
      error: {
        status: 404,
        code: 'MENU_NOT_FOUND',
        message: 'Satu atau beberapa menu tidak ditemukan.',
      },
    };
  }

  const pemilikMenu = new Set(menuRows.map((menu) => Number(menu.idPenjual)));
  if (pemilikMenu.size !== 1) {
    return {
      error: {
        status: 400,
        code: 'MULTIPLE_STORES',
        message: 'Dalam satu pesanan, menu harus berasal dari toko yang sama.',
      },
    };
  }

  let subtotal = 0;
  for (const [idMenu, jumlah] of jumlahPerMenu) {
    const menu = menuMap.get(idMenu);
    const stok = Number(menu.stok || 0);
    if (Number(menu.statusAktif) !== 1 || stok < jumlah) {
      return {
        error: {
          status: 409,
          code: 'STOCK_INSUFFICIENT',
          message: stok <= 0
            ? `Menu "${menu.namaMenu}" sudah habis.`
            : `Stok "${menu.namaMenu}" tersisa ${stok} porsi, sedangkan Anda meminta ${jumlah}.`,
        },
      };
    }

    const harga = Math.round(Number(menu.harga));
    if (!Number.isSafeInteger(harga) || harga < 0) {
      return {
        error: {
          status: 409,
          code: 'MENU_PRICE_INVALID',
          message: `Harga menu "${menu.namaMenu}" tidak valid.`,
        },
      };
    }
    subtotal += harga * jumlah;
    if (!Number.isSafeInteger(subtotal)) {
      return {
        error: {
          status: 400,
          code: 'ORDER_TOTAL_INVALID',
          message: 'Total pesanan melebihi batas yang dapat diproses.',
        },
      };
    }
  }

  return {
    value: {
      idPenjual: [...pemilikMenu][0],
      subtotal,
      items: [...jumlahPerMenu].map(([idMenu, qty]) => ({
        idMenu, qty, hargaSatuan: Math.round(Number(menuMap.get(idMenu).harga)),
      })),
    },
  };
};

const validasiVoucherCheckout = async (
  executor,
  { idVoucher, kodeVoucher, idPenjual, subtotal, lock = false }
) => {
  const kode = typeof kodeVoucher === 'string' ? kodeVoucher.trim().toUpperCase() : '';
  if (!kode) {
    return {
      error: {
        status: 400,
        code: 'VOUCHER_INVALID',
        message: 'Kode voucher tidak valid.',
      },
    };
  }

  const parsedVoucherId = idVoucher === undefined || idVoucher === null || idVoucher === ''
    ? null
    : Number(idVoucher);
  if (parsedVoucherId !== null && (!Number.isSafeInteger(parsedVoucherId) || parsedVoucherId <= 0)) {
    return {
      error: {
        status: 400,
        code: 'VOUCHER_INVALID',
        message: 'Kode voucher tidak valid.',
      },
    };
  }

  const [rows] = await executor.execute(
    `SELECT idVoucher, idPenjual, kodeVoucher, jenisDiskon, nilaiDiskon, minimalBelanja,
            kuota, statusAktif, tanggalBerakhir, (tanggalBerakhir >= NOW()) AS masihBerlaku
     FROM Voucher
     WHERE UPPER(kodeVoucher) = ?
     ORDER BY idVoucher${lock ? ' FOR UPDATE' : ''}`,
    [kode]
  );
  if (rows.length === 0) {
    return {
      error: {
        status: 404,
        code: 'VOUCHER_INVALID',
        message: 'Kode voucher tidak valid.',
      },
    };
  }

  const voucher = parsedVoucherId === null
    ? rows.find((row) => Number(row.idPenjual) === Number(idPenjual))
    : rows.find((row) => Number(row.idVoucher) === parsedVoucherId);
  if (!voucher) {
    return {
      error: {
        status: parsedVoucherId === null ? 409 : 404,
        code: parsedVoucherId === null ? 'VOUCHER_STORE_MISMATCH' : 'VOUCHER_INVALID',
        message: parsedVoucherId === null
          ? 'Voucher tidak berlaku untuk toko ini.'
          : 'Kode voucher tidak valid.',
      },
    };
  }
  if (Number(voucher.idPenjual) !== Number(idPenjual)) {
    return {
      error: {
        status: 409,
        code: 'VOUCHER_STORE_MISMATCH',
        message: 'Voucher tidak berlaku untuk toko ini.',
      },
    };
  }
  if (Number(voucher.statusAktif) !== 1) {
    return {
      error: {
        status: 409,
        code: 'VOUCHER_INACTIVE',
        message: 'Voucher sudah tidak aktif.',
      },
    };
  }
  if (Number(voucher.masihBerlaku) !== 1) {
    return {
      error: {
        status: 409,
        code: 'VOUCHER_EXPIRED',
        message: 'Voucher sudah kedaluwarsa.',
      },
    };
  }
  if (Number(voucher.kuota) <= 0) {
    return {
      error: {
        status: 409,
        code: 'VOUCHER_EXHAUSTED',
        message: 'Kuota voucher sudah habis.',
      },
    };
  }

  const nilaiDiskon = Number(voucher.nilaiDiskon);
  const minimalBelanja = Number(voucher.minimalBelanja);
  const subtotalTransaksi = Number(subtotal);
  if (
    !Number.isSafeInteger(minimalBelanja) ||
    minimalBelanja < 0 ||
    !Number.isFinite(nilaiDiskon) ||
    nilaiDiskon <= 0 ||
    !Number.isSafeInteger(subtotalTransaksi) ||
    subtotalTransaksi < 0
  ) {
    return {
      error: {
        status: 409,
        code: 'VOUCHER_INVALID',
        message: 'Data voucher atau total transaksi tidak valid.',
      },
    };
  }

  if (subtotalTransaksi < minimalBelanja) {
    const kurang = minimalBelanja - subtotalTransaksi;
    return {
      error: {
        status: 422,
        code: 'VOUCHER_MIN_SPEND',
        message: `Minimal belanja Rp${minimalBelanja.toLocaleString('id-ID')}. Tambah menu senilai Rp${kurang.toLocaleString('id-ID')} lagi untuk memakai voucher ini.`,
      },
    };
  }

  const nominalDiskon = Math.min(
    voucher.jenisDiskon === 'Persentase'
      ? Math.round((subtotalTransaksi * nilaiDiskon) / 100)
      : Math.round(nilaiDiskon),
    subtotalTransaksi
  );

  return {
    value: {
      idVoucher: Number(voucher.idVoucher),
      idPenjual: Number(voucher.idPenjual),
      kodeVoucher: voucher.kodeVoucher,
      jenisDiskon: voucher.jenisDiskon,
      nilaiDiskon,
      minimalBelanja,
      kuota: Number(voucher.kuota),
      tanggalBerakhir: voucher.tanggalBerakhir,
      subtotal: subtotalTransaksi,
      nominalDiskon,
      biayaOngkir: BIAYA_ONGKIR_DAN_LAYANAN,
      totalBayar: Math.max(0, subtotalTransaksi - nominalDiskon + BIAYA_ONGKIR_DAN_LAYANAN),
    },
  };
};

const kembalikanKuotaVoucher = async (executor, idVoucher) => {
  if (idVoucher === null || idVoucher === undefined) return false;

  const [hasil] = await executor.execute(
    'UPDATE Voucher SET kuota = kuota + 1 WHERE idVoucher = ?',
    [idVoucher]
  );
  if (hasil.affectedRows !== 1) {
    throw new Error(`Voucher ${idVoucher} tidak ditemukan saat mengembalikan kuota.`);
  }
  return true;
};

module.exports = {
  BIAYA_ONGKIR_DAN_LAYANAN,
  normalisasiIdMenu,
  ambilItemCheckout,
  validasiVoucherCheckout,
  kembalikanKuotaVoucher,
};
