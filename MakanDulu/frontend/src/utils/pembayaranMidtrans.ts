import type { Dispatch, SetStateAction } from 'react';
import {
  CartItem,
  OrderSuccessMeta,
  PaymentMethod,
} from '../types';
import {
  ApiError,
  buatPesanan,
  cekStatusMenu,
  cekStatusPembayaran,
  konfirmasiPembayaranSelesai,
  PesananPayload,
} from '../services/apiClient';

export const sudahLunas = (status?: string | null) =>
  status === 'settlement' || status === 'Pembayaran Berhasil';

export function urlPembayaranMidtrans(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname !== 'app.midtrans.com' && url.hostname !== 'app.sandbox.midtrans.com') return null;
    return url.pathname.startsWith('/snap/') ? url.href : null;
  } catch {
    return null;
  }
}

interface JalankanCheckoutParams {
  payload: PesananPayload;
  cart: CartItem[];
  setCart: Dispatch<SetStateAction<CartItem[]>>;
  totalPayment: number;
  paymentMethod: PaymentMethod;
  providerLabel: string;
  onOrderSuccess: (
    items: CartItem[],
    total: number,
    paymentMethod: PaymentMethod,
    selectedProvider?: string,
    meta?: OrderSuccessMeta
  ) => void;
  onFinishUi: () => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
}

export const getEnabledSnapPayments = (
  paymentMethod: PaymentMethod,
  providerLabel: string
): string[] => {
  if (paymentMethod === 'ewallet') {
    const provider = providerLabel.toLowerCase();
    if (provider.includes('dana')) return ['dana'];
    if (provider.includes('ovo')) return ['ovo'];
    if (provider.includes('qris')) return ['qris'];
    return ['gopay'];
  }
  if (paymentMethod !== 'bank_va') return [];

  const provider = providerLabel.toLowerCase();
  if (provider.includes('bni')) return ['bni_va'];
  if (provider.includes('mandiri')) return ['echannel'];
  if (provider.includes('lainnya')) return ['other_va'];
  return ['bca_va'];
};

async function perbaruiStokKeranjang(setCart: JalankanCheckoutParams['setCart']) {
  const statusMenu = await cekStatusMenu();
  const stokPerMenu = new Map<number, (typeof statusMenu.data)[number]>();
  statusMenu.data.forEach((menu) => stokPerMenu.set(Number(menu.idMenu), menu));
  setCart((itemsSaatIni) =>
    itemsSaatIni.map((item) => {
      const idMenu = Number(String(item.menuId || item.id).replace(/\D/g, ''));
      const statusMenuTerbaru = stokPerMenu.get(idMenu);
      return {
        ...item,
        stok: statusMenuTerbaru ? Number(statusMenuTerbaru.stok) : 0,
        statusAktif: statusMenuTerbaru?.statusAktif ?? false,
        statusToko: statusMenuTerbaru?.statusToko ?? item.statusToko,
        isAvailable: statusMenuTerbaru?.isAvailable ?? false,
      };
    })
  );
}

async function kirimPesanan(payload: PesananPayload, setCart: JalankanCheckoutParams['setCart']) {
  try {
    return await buatPesanan(payload);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    if ((error.responseBody as { code?: string })?.code === 'TOKO_TUTUP') throw error;

    try {
      await perbaruiStokKeranjang(setCart);
    } catch (refreshError) {
      console.error('Gagal memperbarui stok keranjang setelah checkout ditolak:', refreshError);
      throw error;
    }
    throw new ApiError(
      `${error.message} Stok terbaru sudah diperbarui di keranjang. Sesuaikan jumlah sebelum mencoba lagi.`,
      error.status,
      error.responseBody
    );
  }
}

export const jalankanCheckoutDanPembayaran = async ({
  payload,
  cart,
  setCart,
  totalPayment,
  paymentMethod,
  providerLabel,
  onOrderSuccess,
  onFinishUi,
  showToast,
}: JalankanCheckoutParams): Promise<void> => {
  const response = await kirimPesanan(payload, setCart);
  const {
    idPesanan,
    orderNumber,
    orderId,
    totalBayar,
    totalHargaItem,
    totalDiskon,
    biayaOngkir,
    statusPesanan,
    statusPembayaran,
    batasKonfirmasiAt,
    snapToken,
    redirectUrl,
  } = response.data;

  const authoritativeTotal = typeof totalBayar === 'number' ? totalBayar : totalPayment;
  const formattedOrderNumber = orderNumber || `MKD-${String(idPesanan).padStart(5, '0')}`;

  // Jika metode COD: langsung teruskan ke penjual & masuk halaman status pesanan
  if (paymentMethod === 'cod') {
    onFinishUi();
    onOrderSuccess(cart, authoritativeTotal, paymentMethod, providerLabel, {
      idPesanan,
      orderNumber: formattedOrderNumber,
      statusPesanan: statusPesanan || 'Menunggu Konfirmasi Penjual',
      statusPembayaran: statusPembayaran || 'Belum Dibayar (COD)',
      batasKonfirmasiAt: batasKonfirmasiAt || null,
      catatan: payload.catatan,
      totalBayar: authoritativeTotal,
      totalHargaItem,
      totalDiskon,
      biayaOngkir,
      kodeVoucher: payload.kodeVoucher,
    });
    showToast(
      'Pesanan COD Berhasil Dibuat!',
      'Pesanan Anda telah dikirim ke penjual dan menunggu konfirmasi.'
    );
    return;
  }

  // Jika totalBayar === 0 (terpotong penuh oleh voucher) -> langsung terverifikasi tanpa Midtrans
  if (authoritativeTotal === 0 || sudahLunas(statusPembayaran)) {
    onFinishUi();
    onOrderSuccess(cart, authoritativeTotal, paymentMethod, providerLabel, {
      idPesanan,
      orderNumber: formattedOrderNumber,
      midtransOrderId: orderId,
      statusPesanan: statusPesanan || 'Menunggu Konfirmasi Penjual',
      statusPembayaran: statusPembayaran || 'Pembayaran Berhasil',
      batasKonfirmasiAt: batasKonfirmasiAt || null,
      catatan: payload.catatan,
      totalBayar: authoritativeTotal,
      totalHargaItem,
      totalDiskon,
      biayaOngkir,
      kodeVoucher: payload.kodeVoucher,
    });
    showToast(
      'Pesanan Berhasil Dibuat!',
      'Pesanan terverifikasi dan telah diteruskan ke penjual untuk segera dikonfirmasi.'
    );
    return;
  }

  // Jika metode Non-COD: buka popup Midtrans Snap
  if (typeof window !== 'undefined' && window.snap && snapToken) {
    const perbaruiDariServer = async (result?: unknown) => {
      let data: Awaited<ReturnType<typeof konfirmasiPembayaranSelesai>>['data'] | undefined;
      try {
        const response = result
          ? await konfirmasiPembayaranSelesai(idPesanan, result)
          : await cekStatusPembayaran(idPesanan);
        data = response.data;
      } catch (error) {
        console.warn('Status pembayaran belum dapat diverifikasi:', error);
      }

      onFinishUi();
      onOrderSuccess(cart, authoritativeTotal, paymentMethod, providerLabel, {
        idPesanan,
        orderNumber: formattedOrderNumber,
        midtransOrderId: orderId,
        statusPesanan: data?.statusPesanan || 'Menunggu Pembayaran',
        statusPembayaran: data?.statusPembayaran || 'Menunggu Pembayaran',
        batasKonfirmasiAt: data?.batasKonfirmasiAt || null,
        snapToken,
        catatan: payload.catatan,
        totalBayar: authoritativeTotal,
        totalHargaItem,
        totalDiskon,
        biayaOngkir,
        kodeVoucher: payload.kodeVoucher,
      });
      if (data?.statusPesanan?.includes('Dibatalkan')) {
        showToast('Pesanan Dibatalkan', data.statusPesanan, true);
      } else if (sudahLunas(data?.statusPembayaran)) {
        showToast('Pembayaran Berhasil!', 'Pembayaran terverifikasi. Pesanan sudah masuk ke penjual.');
      } else {
        showToast('Menunggu Verifikasi', 'Status pembayaran akan diperbarui otomatis. Jika saldo sudah terpotong, jangan membayar ulang.');
      }
    };

    window.snap.pay(snapToken, {
      enabledPayments: getEnabledSnapPayments(paymentMethod, providerLabel),
      onSuccess: perbaruiDariServer,
      onPending: perbaruiDariServer,
      onClose: () => perbaruiDariServer(),
      onError: () => {
        onFinishUi();
        showToast('Pembayaran Gagal', 'Periksa status pesanan sebelum mencoba pembayaran lagi.', true);
      },
    });
    return;
  }

  if (redirectUrl) {
    const tujuan = urlPembayaranMidtrans(redirectUrl);
    onFinishUi();
    if (!tujuan) {
      showToast('Tautan pembayaran tidak valid', 'Periksa status pesanan sebelum mencoba pembayaran lagi.', true);
      return;
    }
    window.location.assign(tujuan);
    return;
  }

  onFinishUi();
  showToast(
    'Pembayaran Midtrans Tidak Tersedia',
    'Token pembayaran gagal dibuat. Silakan coba lagi atau pilih metode COD.',
    true
  );
};
