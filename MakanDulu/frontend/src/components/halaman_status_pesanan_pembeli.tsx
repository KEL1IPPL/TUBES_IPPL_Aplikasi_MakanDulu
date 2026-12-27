import React, { useState, useEffect, useRef, useCallback } from 'react';
import { OrderRecord, TrackingProgressBar } from '../types';
import { COURIER_AVATAR_URL, POD_PHOTO_URL } from '../data/assets';
import FormUlasan from './form_ulasan';
import {
  getStatusPesananTracking,
  cekStatusPembayaran,
  konfirmasiPembayaranSelesai,
  konfirmasiPesananDiterima,
  selesaikanPesananPembeli,
  kirimUlasan,
} from '../services/apiClient';
import { getEnabledSnapPayments, sudahLunas } from '../utils/pembayaranMidtrans';

/**
 * Boundary Object: halaman_status_pesanan_pembeli
 *
 * Digunakan pada Diagram Sequence:
 * - Tracking Pesanan (Top Flow): Pembeli membuka menu "Pesanan Saya" -> getStatusPesanan(idPesanan) -> Progress Bar (Dibuat - Disiapkan - Diantar - Selesai)
 * - Tracking Pesanan (Bottom Flow): Push SSE saat Penjual ubah ke "Sedang Diantar"
 * - Unggah Bukti Pengantaran: Menampilkan status "Menunggu Konfirmasi Pembeli", foto bukti pengantaran, dan tombol konfirmasi diterima
 */

export type TrackingUiStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_konfirmasi'
  | 'dimasak'
  | 'diantar'
  | 'menunggu_konfirmasi_pembeli'
  | 'selesai'
  | 'dibatalkan'
  | 'ditolak_cod'
  | 'auto_batal_10mnt';

const buildLocalProgressBar = (status: TrackingUiStatus): TrackingProgressBar => {
  if (status === 'auto_batal_10mnt' || status === 'ditolak_cod' || status === 'dibatalkan') {
    return {
      currentStage: 'Dibatalkan',
      progressPersen: 0,
      isCancelled: true,
      steps: [
        { key: 'dibuat', label: 'Dibuat', done: true, active: false },
        { key: 'disiapkan', label: 'Disiapkan', done: false, active: false },
        { key: 'diantar', label: 'Diantar', done: false, active: false },
        { key: 'selesai', label: 'Selesai', done: false, active: false },
      ],
    };
  }

  let activeIdx = 0;
  let currentStage = 'Dibuat';
  let progressPersen = 25;
  if (status === 'selesai') {
    activeIdx = 3;
    currentStage = 'Selesai';
    progressPersen = 100;
  } else if (status === 'menunggu_konfirmasi_pembeli') {
    activeIdx = 2;
    currentStage = 'Menunggu Konfirmasi Pembeli';
    progressPersen = 85;
  } else if (status === 'diantar') {
    activeIdx = 2;
    currentStage = 'Diantar';
    progressPersen = 75;
  } else if (status === 'dimasak') {
    activeIdx = 1;
    currentStage = 'Disiapkan';
    progressPersen = 50;
  } else if (status === 'menunggu_pembayaran') {
    progressPersen = 15;
  }

  const stageLabels: Array<{ key: 'dibuat' | 'disiapkan' | 'diantar' | 'selesai'; label: string }> = [
    { key: 'dibuat', label: 'Dibuat' },
    { key: 'disiapkan', label: 'Disiapkan' },
    { key: 'diantar', label: 'Diantar' },
    { key: 'selesai', label: 'Selesai' },
  ];

  return {
    currentStage,
    progressPersen,
    isCancelled: false,
    steps: stageLabels.map((st, idx) => ({
      key: st.key,
      label: st.label,
      done: idx <= activeIdx,
      active: idx === activeIdx,
    })),
  };
};

const mapDbStatusToUi = (statusDb?: string, fallback?: OrderRecord['status']): TrackingUiStatus => {
  const s = String(statusDb || '').toLowerCase();
  if (s === 'dibatalkan') return fallback === 'ditolak_cod' ? 'ditolak_cod' : 'dibatalkan';
  if (s.includes('batal')) return 'auto_batal_10mnt';
  if (s.includes('selesai')) return 'selesai';
  if (s.includes('menunggu konfirmasi pembeli')) return 'menunggu_konfirmasi_pembeli';
  if (s.includes('antar')) return 'diantar';
  if (s.includes('sedang disiapkan') || s.includes('diterima') || s.includes('disiapkan')) return 'dimasak';
  if (s === 'diproses' || s.includes('menunggu konfirmasi')) return 'menunggu_konfirmasi';
  if (s.includes('menunggu pembayaran')) return 'menunggu_pembayaran';
  if (fallback === 'dibatalkan') return 'dibatalkan';
  return (fallback as TrackingUiStatus) || 'menunggu_konfirmasi';
};

export interface HalamanStatusPesananPembeliProps {
  currentOrder: OrderRecord | null;
  onUpdateOrder?: (updated: OrderRecord) => void;
  onNavigateToCatalog: () => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
  isMerchantView?: boolean;
  onOrderCompleted?: (orderId: string) => void;
  onReviewSubmitted?: () => void;
}

export const HalamanStatusPesananPembeli: React.FC<HalamanStatusPesananPembeliProps> = ({
  currentOrder,
  onUpdateOrder,
  onNavigateToCatalog,
  showToast,
  isMerchantView = false,
  onOrderCompleted,
  onReviewSubmitted,
}) => {
  const [orderStatus, setOrderStatus] = useState<TrackingUiStatus>(() =>
    mapDbStatusToUi(currentOrder?.statusPesananDb, currentOrder?.status)
  );
  const [statusPembayaranLive, setStatusPembayaranLive] = useState<string>(
    currentOrder?.statusPembayaran || ''
  );
  const [paymentExpiresAt, setPaymentExpiresAt] = useState<string | null>(
    currentOrder?.paymentExpiresAt || null
  );
  const [paymentRemainingSecs, setPaymentRemainingSecs] = useState<number | null>(null);
  const [batasKonfirmasiAt, setBatasKonfirmasiAt] = useState<string | null>(
    currentOrder?.batasKonfirmasiAt || null
  );
  const [remainingSecs, setRemainingSecs] = useState<number>(
    currentOrder?.merchantTimerSeconds ?? 600
  );
  const [progressBar, setProgressBar] = useState<TrackingProgressBar>(() =>
    currentOrder?.progressBar ||
    buildLocalProgressBar(mapDbStatusToUi(currentOrder?.statusPesananDb, currentOrder?.status))
  );
  const [podImageUrlLive, setPodImageUrlLive] = useState<string | null>(
    currentOrder?.podImageUrl || null
  );
  const [catatanPengantaranLive, setCatatanPengantaranLive] = useState<string | null>(
    currentOrder?.catatanPengantaran || null
  );
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [resumingPayment, setResumingPayment] = useState(false);
  const [isConfirmingReceipt, setIsConfirmingReceipt] = useState(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  const [isPodModalOpen, setIsPodModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState<'rusak' | 'tidak_sesuai' | 'basi'>('rusak');
  const [rejectNote, setRejectNote] = useState('');
  const [rejectionSummary, setRejectionSummary] = useState<string | null>(null);

  const prevStatusRef = useRef<TrackingUiStatus>(orderStatus);
  const reviewFormRef = useRef<HTMLDivElement | null>(null);
  const focusReviewAfterConfirmationRef = useRef(false);

  // Sinkronisasi awal saat currentOrder prop berubah
  useEffect(() => {
    if (!currentOrder) return;
    const mapped = mapDbStatusToUi(currentOrder.statusPesananDb, currentOrder.status);
    setOrderStatus(mapped);
    prevStatusRef.current = mapped;
    setStatusPembayaranLive(currentOrder.statusPembayaran || '');
    setPaymentExpiresAt(currentOrder.paymentExpiresAt || null);
    setBatasKonfirmasiAt(currentOrder.batasKonfirmasiAt || null);
    setRemainingSecs(currentOrder.merchantTimerSeconds ?? 600);
    setProgressBar(currentOrder.progressBar || buildLocalProgressBar(mapped));
    setPodImageUrlLive(currentOrder.podImageUrl || null);
    setCatatanPengantaranLive(currentOrder.catatanPengantaran || null);
  }, [
    currentOrder?.id,
    currentOrder?.idPesanan,
    currentOrder?.status,
    currentOrder?.statusPesananDb,
    currentOrder?.paymentExpiresAt,
  ]);

  useEffect(() => {
    if (orderStatus === 'selesai' && focusReviewAfterConfirmationRef.current) {
      focusReviewAfterConfirmationRef.current = false;
      reviewFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [orderStatus]);

  // Terapkan data tracking terbaru dari tracking_pesanan_controller (REST atau SSE push)
  const terapkanDataTracking = useCallback(
    (d: any) => {
      if (!d || !currentOrder) return;

      const nextStatus = mapDbStatusToUi(d.statusPesanan, currentOrder.status);
      const prevStatus = prevStatusRef.current;
      if (nextStatus === 'menunggu_pembayaran' && prevStatus !== 'menunggu_pembayaran') return;
      const nextProgressBar: TrackingProgressBar = d.progressBar || buildLocalProgressBar(nextStatus);
      const nextPodUrl = d.podImageUrl || d.buktiPengantaran?.pathFile || null;
      const nextCatatanBukti = d.buktiPengantaran?.catatanPengantaran || null;

      setProgressBar(nextProgressBar);
      if (d.statusPembayaran) {
        setStatusPembayaranLive(d.statusPembayaran);
      }
      if (d.paymentExpiresAt !== undefined) {
        setPaymentExpiresAt(d.paymentExpiresAt || null);
      }
      if (d.batasKonfirmasiAt !== undefined) {
        setBatasKonfirmasiAt(d.batasKonfirmasiAt);
      }
      if (typeof d.remainingSeconds === 'number') {
        setRemainingSecs(d.remainingSeconds);
      }
      if (nextPodUrl) {
        setPodImageUrlLive(nextPodUrl);
      }
      if (nextCatatanBukti) {
        setCatatanPengantaranLive(nextCatatanBukti);
      }

      if (
        nextStatus !== prevStatus ||
        (nextPodUrl && nextPodUrl !== currentOrder.podImageUrl) ||
        (d.snapToken && d.snapToken !== currentOrder.snapToken)
      ) {
        if (nextStatus !== prevStatus) {
          prevStatusRef.current = nextStatus;
          setOrderStatus(nextStatus);

          if (nextStatus === 'menunggu_konfirmasi' && prevStatus === 'menunggu_pembayaran') {
            showToast(
              'Pembayaran Berhasil!',
              'Pembayaran terverifikasi. Pesanan Anda kini masuk ke penjual dan menunggu konfirmasi.'
            );
          } else if (nextStatus === 'dimasak') {
            showToast(
              'Pesanan Diterima Penjual!',
              `Resto telah mengonfirmasi pesanan. Status saat ini: Sedang Disiapkan.`
            );
          } else if (nextStatus === 'diantar') {
            showToast(
              'Pesanan Sedang Diantar!',
              'Penjual mengubah status ke Sedang Diantar. Kurir sedang menuju alamat pengantaran Anda.'
            );
          } else if (nextStatus === 'menunggu_konfirmasi_pembeli') {
            showToast(
              'Pesanan Sudah Sampai!',
              'Penjual telah mengunggah bukti pengantaran. Status saat ini: Menunggu Konfirmasi Pembeli.'
            );
          } else if (nextStatus === 'selesai') {
            showToast(
              'Pesanan Selesai!',
              `Pesanan telah diterima.`
            );
          } else if (nextStatus === 'auto_batal_10mnt') {
            showToast(
              'Pesanan Dibatalkan Otomatis',
              'Batas waktu konfirmasi penjual 10 menit telah habis. Pesanan dibatalkan secara otomatis oleh sistem.',
              true
            );
          } else if (nextStatus === 'dibatalkan') {
            showToast(
              d.statusPembayaran === 'Kadaluarsa' ? 'Pembayaran Kedaluwarsa' : 'Pesanan Dibatalkan',
              'Pesanan dibatalkan. Waktu untuk melakukan pembayaran sudah lewat.',
              true
            );
          }
        }

        if (onUpdateOrder) {
          onUpdateOrder({
            ...currentOrder,
            status: nextStatus,
            statusPesananDb: d.statusPesanan,
            snapToken: d.snapToken || currentOrder.snapToken,
            progressBar: nextProgressBar,
            statusPembayaran: d.statusPembayaran,
            paymentExpiresAt: d.paymentExpiresAt ?? currentOrder.paymentExpiresAt,
            batasKonfirmasiAt: d.batasKonfirmasiAt,
            podImageUrl: nextPodUrl || currentOrder.podImageUrl,
            catatanPengantaran: nextCatatanBukti || currentOrder.catatanPengantaran,
            merchantTimerSeconds: d.remainingSeconds ?? currentOrder.merchantTimerSeconds,
          });
        }
      }
    },
    [currentOrder, onUpdateOrder, showToast]
  );

  // Ambil status dari tracking_pesanan_controller.getStatusPesanan(idPesanan)
  const sinkronkanStatusDariServer = useCallback(async () => {
    const idPesanan = currentOrder?.idPesanan;
    if (!idPesanan) return;

    try {
      const res = await getStatusPesananTracking(idPesanan);
      if (res?.data) {
        terapkanDataTracking(res.data);
      }
    } catch {
      // Abaikan gangguan jaringan sementara
    }
  }, [currentOrder?.idPesanan, terapkanDataTracking]);

  const sinkronkanRef = useRef(sinkronkanStatusDariServer);
  sinkronkanRef.current = sinkronkanStatusDariServer;
  const terapkanRef = useRef(terapkanDataTracking);
  terapkanRef.current = terapkanDataTracking;

  // Muat status pesanan saat halaman "Pesanan Saya" dibuka/di-refresh (tidak memuat ulang pesanan selesai)
  useEffect(() => {
    if (!currentOrder?.idPesanan) return;
    const statusAwal = mapDbStatusToUi(currentOrder.statusPesananDb, currentOrder.status);
    if (['selesai', 'dibatalkan', 'ditolak_cod', 'auto_batal_10mnt'].includes(statusAwal)) return;

    sinkronkanRef.current();
  }, [currentOrder?.idPesanan]);

  useEffect(() => {
    if (orderStatus !== 'menunggu_pembayaran') return;
    const timer = setInterval(() => sinkronkanRef.current(), 15000);
    return () => clearInterval(timer);
  }, [currentOrder?.idPesanan, orderStatus]);

  // Event-driven push (SSE) dari tracking_pesanan_controller saat Penjual memperbarui status / unggah bukti
  // Hanya aktif selama pesanan masih berjalan (otomatis ditutup saat Selesai / Dibatalkan)
  const isOrderTerminal = ['selesai', 'dibatalkan', 'ditolak_cod', 'auto_batal_10mnt'].includes(orderStatus);
  useEffect(() => {
    const idPesanan = currentOrder?.idPesanan;
    if (!idPesanan || isOrderTerminal || typeof EventSource === 'undefined') return;

    const eventSource = new EventSource(`/api/tracking/${idPesanan}/stream`);
    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        terapkanRef.current(payload);
        const rawStatus = String(payload?.statusPesanan || '').toLowerCase();
        if (rawStatus.includes('selesai') || rawStatus.includes('batal') || rawStatus.includes('tolak')) {
          eventSource.close();
        }
      } catch {
        // Abaikan event non-JSON
      }
    };
    eventSource.onerror = () => {
      // Biarkan browser mencoba reconnect SSE seperlunya atau berhenti saat komponen unmount
    };

    return () => {
      eventSource.close();
    };
  }, [currentOrder?.idPesanan, isOrderTerminal]);

  // Countdown tick lokal tiap detik saat menunggu konfirmasi penjual (tanpa auto-refresh ke server)
  useEffect(() => {
    if (orderStatus !== 'menunggu_konfirmasi') return;
    const ticker = setInterval(() => {
      if (batasKonfirmasiAt) {
        const diff = Math.max(
          0,
          Math.floor((new Date(batasKonfirmasiAt).getTime() - Date.now()) / 1000)
        );
        setRemainingSecs(diff);
      } else {
        setRemainingSecs((s) => Math.max(0, s - 1));
      }
    }, 1000);
    return () => clearInterval(ticker);
  }, [orderStatus, batasKonfirmasiAt]);

  useEffect(() => {
    if (orderStatus !== 'menunggu_pembayaran' || !paymentExpiresAt) {
      setPaymentRemainingSecs(null);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(paymentExpiresAt).getTime() - Date.now()) / 1000)
      );
      setPaymentRemainingSecs(remaining);
    };
    updateRemaining();
    const ticker = setInterval(updateRemaining, 1000);
    return () => clearInterval(ticker);
  }, [orderStatus, paymentExpiresAt]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatPaymentTimer = (secs: number) => {
    const hours = Math.floor(secs / 3600);
    const minutes = Math.floor((secs % 3600) / 60);
    const seconds = secs % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${minutes}:${String(seconds).padStart(2, '0')}`;
  };

  const handleLanjutkanPembayaranSnap = async () => {
    if (!currentOrder?.idPesanan) return;
    setResumingPayment(true);

    try {
      const response = await getStatusPesananTracking(currentOrder.idPesanan);
      const latestOrder = response?.data;
      if (latestOrder) {
        terapkanDataTracking(latestOrder);
      }

      if (sudahLunas(latestOrder?.statusPembayaran)) {
        showToast('Pembayaran Sudah Berhasil', 'Pesanan telah diperbarui dari server.');
        return;
      }
      if (
        latestOrder?.statusPesanan &&
        latestOrder.statusPesanan !== 'Menunggu Pembayaran'
      ) {
        showToast(
          'Pesanan Tidak Menunggu Pembayaran',
          `Status pesanan saat ini: ${latestOrder.statusPesanan}.`
        );
        return;
      }

      const snapToken = latestOrder?.snapToken || currentOrder.snapToken;
      if (!snapToken) {
        showToast(
          'Pembayaran Tidak Tersedia',
          'Token pembayaran belum tersedia. Periksa status pembayaran atau muat ulang halaman.',
          true
        );
        return;
      }
      if (!window.snap) {
        showToast('Pembayaran Belum Siap', 'Layanan pembayaran belum dimuat. Coba lagi sebentar.', true);
        return;
      }

      const idPesanan = currentOrder.idPesanan;
      const verifikasiSnap = async (result: unknown) => {
        try {
          await konfirmasiPembayaranSelesai(idPesanan, result);
        } catch (err) {
          console.warn('Status pembayaran belum terverifikasi:', err);
        }
        await sinkronkanStatusDariServer();
      };
      window.snap.pay(snapToken, {
        enabledPayments: getEnabledSnapPayments(
          currentOrder.paymentMethod,
          currentOrder.selectedProvider || ''
        ),
        onSuccess: verifikasiSnap,
        onPending: verifikasiSnap,
        onError: () => {
          showToast('Pembayaran Gagal', 'Transaksi Midtrans gagal atau dibatalkan.', true);
        },
        onClose: () => {
          sinkronkanStatusDariServer();
        },
      });
    } catch (error) {
      showToast(
        'Gagal Melanjutkan Pembayaran',
        error instanceof Error ? error.message : 'Tidak dapat memuat ulang data pembayaran.',
        true
      );
    } finally {
      setResumingPayment(false);
    }
  };

  const handlePeriksaStatusPembayaran = async () => {
    if (!currentOrder?.idPesanan) return;
    setCheckingPayment(true);
    try {
      const res = await cekStatusPembayaran(currentOrder.idPesanan);
      if (sudahLunas(res?.data?.statusPembayaran)) {
        await sinkronkanStatusDariServer();
      } else {
        showToast(
          'Status Pembayaran',
          `Status saat ini: ${res?.data?.statusPembayaran || 'Menunggu Pembayaran'}. Jika saldo sudah terpotong, jangan membayar ulang.`
        );
      }
    } catch {
      showToast('Gagal Memeriksa', 'Tidak dapat terhubung ke server pembayaran.', true);
    } finally {
      setCheckingPayment(false);
    }
  };

  const paymentMethod = currentOrder?.paymentMethod || 'cod';

  // Jika tidak ada pesanan aktif (atau pesanan sudah selesai & diulas):
  if (!currentOrder && !isMerchantView) {
    return (
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-12 py-16">
        <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-[#dee8ff] shadow-sm flex flex-col items-center justify-center gap-4">
          <div className="w-20 h-20 rounded-3xl bg-[#6ffbbe]/20 text-[#006c49] flex items-center justify-center">
            <span className="material-symbols-outlined text-4xl">task_alt</span>
          </div>
          <span className="px-3.5 py-1 rounded-full bg-[#6ffbbe]/30 text-[#004d33] text-xs font-black uppercase tracking-wider">
            Pesanan Saya • Selesai
          </span>
          <h2 className="text-2xl font-extrabold text-[#111c2d]">Tidak Ada Pesanan yang Sedang Diantar</h2>
          <p className="text-xs sm:text-sm text-[#5a4138] max-w-lg leading-relaxed">
            Semua pesanan Anda telah selesai dan diterima dengan baik. Saat ini tidak ada pesanan aktif yang sedang dalam proses pengantaran kurir.
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-3 mt-4">
            <button
              type="button"
              onClick={onNavigateToCatalog}
              className="px-6 py-3 rounded-2xl bg-[#cc4900] text-white text-xs font-bold shadow-md hover:bg-[#a33900] transition-all flex items-center gap-2 active:scale-95"
            >
              <span className="material-symbols-outlined text-base">restaurant_menu</span>
              <span>Pilih Hidangan dari Katalog</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const order: OrderRecord = currentOrder || {
    id: 'ord-demo-1',
    orderNumber: 'MKD-998214',
    items: [
      {
        id: 'c-1',
        menuId: 'menu-1',
        name: 'Nasi Bebek Sinjay Madura Krispi',
        price: 38000,
        qty: 2,
        sublabel: 'Pedas Sedang • Sambal Terpisah',
        restaurant: 'Resto Bebek Juara',
      },
      {
        id: 'c-2',
        menuId: 'menu-4',
        name: 'Es Jeruk Nipis Madu Selasih',
        price: 12000,
        qty: 1,
        sublabel: 'Kurang Manis • Es Sedang',
        restaurant: 'Minuman Segar Dingin',
      },
    ],
    subtotal: 88000,
    shippingFee: 10000,
    serviceFee: 2000,
    discount: 0,
    total: 100000,
    paymentMethod,
    address: {
      label: 'Rumah',
      street: 'Jl. Sudirman No. 42 (Gedung B Lt. 3)',
      details: 'Kebayoran Baru, Jakarta Selatan',
      notes: 'Titip di meja resepsionis',
    },
    status: 'diantar',
    orderTime: '12:45 WIB',
    estimatedDeliveryTime: '12-15 Menit',
    driverName: 'Ahmad Fauzi',
    driverPhone: '0812-9981-2231',
    driverPlate: 'B 4821 KOP (Honda Vario 160)',
    driverRating: 4.9,
    podImageUrl: POD_PHOTO_URL,
    merchantTimerSeconds: 480,
  };

  const isCOD = paymentMethod === 'cod';
  const restaurantName = order.items?.[0]?.restaurant || 'Mitra MakanDulu';
  const effectivePodPhoto = podImageUrlLive || order.podImageUrl || POD_PHOTO_URL;
  const hasRealUploadedProof = Boolean(podImageUrlLive && podImageUrlLive !== POD_PHOTO_URL);

  const handleConfirmRejectCOD = async () => {
    const reasonText =
      rejectReason === 'rusak'
        ? 'Makanan rusak / kemasan hancur atau tumpah'
        : rejectReason === 'tidak_sesuai'
        ? 'Pesanan tidak sesuai dengan yang dipesan (salah menu / porsi kurang)'
        : 'Makanan basi atau dingin tidak layak konsumsi';

    if (order.idPesanan) {
      try {
        await selesaikanPesananPembeli(order.idPesanan, true);
      } catch {
        // fallback ke state lokal
      }
    }

    setRejectionSummary(reasonText + (rejectNote ? ` (${rejectNote})` : ''));
    setOrderStatus('ditolak_cod');
    setProgressBar(buildLocalProgressBar('ditolak_cod'));
    setIsRejectModalOpen(false);

    showToast(
      'Pesanan COD Ditolak',
      'Pesanan berhasil ditolak. Kurir membatalkan penagihan tunai dan Anda tidak perlu membayar.',
      true
    );
  };

  const handleConfirmPesananDiterima = async () => {
    if (!order.idPesanan) {
      showToast('Konfirmasi Gagal', 'ID pesanan tidak tersedia. Muat ulang halaman dan coba kembali.', true);
      return;
    }

    setIsConfirmingReceipt(true);
    try {
      await konfirmasiPesananDiterima(order.idPesanan);
      focusReviewAfterConfirmationRef.current = true;
      prevStatusRef.current = 'selesai';
      setOrderStatus('selesai');
      setProgressBar(buildLocalProgressBar('selesai'));
      if (onUpdateOrder && currentOrder) {
        onUpdateOrder({
          ...currentOrder,
          status: 'selesai',
          statusPesananDb: 'Pesanan Selesai',
          progressBar: buildLocalProgressBar('selesai'),
        });
      }
      showToast(
        'Pesanan Diterima!',
        'Pesanan berhasil diselesaikan. Silakan berikan ulasan dan rating kepuasan Anda.'
      );
    } catch (error) {
      showToast(
        'Konfirmasi Gagal',
        error instanceof Error ? error.message : 'Gagal mengonfirmasi penerimaan pesanan.',
        true
      );
    } finally {
      setIsConfirmingReceipt(false);
    }
  };

  const handleReviewSubmit = async (
    rating: number,
    tags: string[],
    comment: string,
    photoUrl?: string
  ) => {
    if (!order.idPesanan) {
      throw new Error('ID pesanan tidak tersedia. Muat ulang halaman dan coba kembali.');
    }

    setIsSubmittingReview(true);
    try {
      await kirimUlasan({
        idPesanan: order.idPesanan,
        rating,
        komentar: comment,
        tags,
        fotoUlasan: photoUrl,
      });
      onReviewSubmitted?.();
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const getHeaderBadge = () => {
    if (orderStatus === 'menunggu_pembayaran') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#ffddb8] text-[#825100] text-xs font-bold animate-pulse">
          Menunggu Pembayaran
        </span>
      );
    }
    if (orderStatus === 'menunggu_konfirmasi') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#ffddb8] text-[#a33900] text-xs font-bold animate-pulse">
          {statusPembayaranLive === 'settlement' ? 'Diproses' : 'Menunggu Konfirmasi Penjual'} • {formatTimer(remainingSecs)}
        </span>
      );
    }
    if (orderStatus === 'dimasak') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#6ffbbe] text-[#004d33] text-xs font-bold animate-pulse">
          Sedang Disiapkan Dapur
        </span>
      );
    }
    if (orderStatus === 'menunggu_konfirmasi_pembeli') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#e0e7ff] text-[#3730a3] text-xs font-bold animate-pulse">
          Menunggu Konfirmasi Pembeli
        </span>
      );
    }
    if (orderStatus === 'auto_batal_10mnt') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-xs font-bold">
          Dibatalkan Otomatis
        </span>
      );
    }
    if (orderStatus === 'dibatalkan') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-xs font-bold">
          Pesanan Dibatalkan
        </span>
      );
    }
    if (orderStatus === 'ditolak_cod') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-xs font-bold">
          Ditolak oleh Pembeli (COD)
        </span>
      );
    }
    if (orderStatus === 'selesai') {
      return (
        <span className="px-2.5 py-0.5 rounded-full bg-[#6ffbbe] text-[#002113] text-xs font-bold">
          Selesai Terkirim
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full bg-[#6ffbbe] text-[#002113] text-xs font-bold animate-pulse">
        Sedang Diantar
      </span>
    );
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-8">
      {/* Title & Status Header (Boundary: halaman_status_pesanan_pembeli) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#dee8ff]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="px-3 py-2 rounded-xl bg-white hover:bg-[#f0f3ff] border border-[#dee8ff] text-[#5a4138] flex items-center gap-1"
            title="Kembali ke katalog"
            aria-label="Kembali ke katalog"
          >
            <span className="material-symbols-outlined text-xl">arrow_back</span>
            <span className="text-xs font-bold">Kembali</span>
          </button>
          <div className="w-12 h-12 rounded-2xl bg-[#ffdbce] text-[#a33900] flex items-center justify-center font-bold text-xl shadow-xs">
            <span className="material-symbols-outlined text-2xl">
              {orderStatus === 'dimasak'
                ? 'soup_kitchen'
                : orderStatus === 'menunggu_konfirmasi'
                ? 'hourglass_top'
                : orderStatus === 'menunggu_konfirmasi_pembeli'
                ? 'fact_check'
                : 'moped'}
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-extrabold text-[#111c2d]">
                Status Pesanan
              </h1>
              {getHeaderBadge()}
            </div>
            <p className="text-xs text-[#5a4138] mt-0.5">
              {restaurantName} • Estimasi: <strong className="text-[#a33900]">{order.estimatedDeliveryTime}</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={sinkronkanStatusDariServer}
          className="px-4 py-2 rounded-xl bg-white hover:bg-[#f0f3ff] border border-[#dee8ff] text-xs font-bold text-[#111c2d] flex items-center gap-1.5 self-start md:self-auto"
        >
          <span className="material-symbols-outlined text-sm">refresh</span>
          <span>Segarkan Status</span>
        </button>
      </div>

      {/* Indikator Progress Bar Horizontal: Dibuat - Disiapkan - Diantar - Selesai */}
      <div className="mt-5 mb-6 bg-white p-5 sm:p-6 rounded-3xl shadow-sm border border-[#dee8ff]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div>
            <h2 className="text-sm font-extrabold text-[#111c2d]">
              Progress Pesanan Saya
            </h2>
            <p className="text-[11px] text-[#5a4138]">
              Pantauan langsung tahapan pesanan: Dibuat → Disiapkan → Diantar → Selesai
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-extrabold ${
              progressBar.isCancelled
                ? 'bg-[#ffdad6] text-[#93000a]'
                : orderStatus === 'selesai'
                ? 'bg-[#6ffbbe] text-[#004d33]'
                : orderStatus === 'menunggu_konfirmasi_pembeli'
                ? 'bg-[#e0e7ff] text-[#3730a3]'
                : 'bg-[#fff2e6] text-[#a33900]'
            }`}
          >
            Tahap: {progressBar.currentStage} ({progressBar.progressPersen}%)
          </span>
        </div>

        <div className="relative pt-1">
          <div className="hidden sm:block absolute top-5 left-[10%] right-[10%] h-1.5 bg-[#f0f3ff] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                progressBar.isCancelled
                  ? 'bg-[#ba1a1a]'
                  : orderStatus === 'selesai'
                  ? 'bg-[#006c49]'
                  : 'bg-gradient-to-r from-[#006c49] to-[#cc4900]'
              }`}
              style={{ width: `${progressBar.isCancelled ? 0 : progressBar.progressPersen}%` }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 relative z-10">
            {progressBar.steps.map((step) => {
              const iconMap: Record<string, string> = {
                dibuat: 'receipt_long',
                disiapkan: 'soup_kitchen',
                diantar: 'moped',
                selesai: 'task_alt',
              };
              const isCompletedStage = step.done && !step.active;
              return (
                <div key={step.key} className="flex flex-col items-center text-center gap-2">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all ${
                      progressBar.isCancelled && step.key !== 'dibuat'
                        ? 'bg-[#ffdad6]/40 border-[#ffdad6] text-[#ba1a1a]'
                        : step.active
                        ? 'bg-[#cc4900] border-[#ffdbcc] text-white shadow-md scale-105 ring-4 ring-[#ffdbcc]/60'
                        : isCompletedStage || step.done
                        ? 'bg-[#006c49] border-[#006c49] text-white'
                        : 'bg-[#f0f3ff] border-[#dee8ff] text-[#8d7167]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-lg">
                      {progressBar.isCancelled && step.key !== 'dibuat'
                        ? 'cancel'
                        : isCompletedStage
                        ? 'check'
                        : iconMap[step.key] || 'circle'}
                    </span>
                  </div>
                  <div>
                    <p
                      className={`text-xs font-extrabold ${
                        step.active
                          ? 'text-[#a33900]'
                          : step.done
                          ? 'text-[#111c2d]'
                          : 'text-[#8d7167]'
                      }`}
                    >
                      {step.label}
                    </p>
                    <p className="text-[10px] text-[#5a4138]">
                      {progressBar.isCancelled && step.key !== 'dibuat'
                        ? 'Dibatalkan'
                        : step.active
                        ? orderStatus === 'menunggu_konfirmasi_pembeli' && step.key === 'diantar'
                          ? 'Menunggu Konfirmasi Pembeli'
                          : 'Berlangsung'
                        : step.done
                        ? 'Selesai'
                        : 'Menunggu'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Banner: Menunggu Konfirmasi Pembeli (Setelah Penjual Unggah Bukti Pengantaran) */}
      {orderStatus === 'menunggu_konfirmasi_pembeli' && (
        <div className="my-6 p-6 rounded-3xl bg-[#eef2ff] border-2 border-[#a5b4fc] flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
          <div className="flex flex-col sm:flex-row items-start gap-4 flex-1">
            {effectivePodPhoto && (
              <button type="button" aria-label="Perbesar bukti pengantaran" className="shrink-0" onClick={() => setIsPodModalOpen(true)}>
                <img
                  src={effectivePodPhoto}
                  alt="Bukti Pengantaran dari Penjual"
                  className="w-24 h-24 rounded-2xl object-cover border-2 border-white shadow-md cursor-pointer shrink-0 hover:opacity-90"
                />
              </button>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-[#3730a3] text-white text-[10px] font-black uppercase tracking-wider">
                  Menunggu Konfirmasi Pembeli
                </span>
                {hasRealUploadedProof && (
                  <span className="text-[11px] font-bold text-[#006c49]">
                    ✓ Foto Bukti Pengantaran Diterima
                  </span>
                )}
              </div>
              <h2 className="text-base font-extrabold text-[#1e1b4b]">
                Pesanan Anda Sudah Tiba! Silakan Periksa & Konfirmasi
              </h2>
              <p className="text-xs text-[#312e81] leading-relaxed">
                Penjual ({restaurantName}) telah mengunggah foto bukti pengantaran.{' '}
                {catatanPengantaranLive ? (
                  <span>
                    Keterangan: <strong>"{catatanPengantaranLive}"</strong>.{' '}
                  </span>
                ) : null}
                Mohon periksa hidangan dan klik tombol konfirmasi apabila pesanan sudah Anda terima.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsPodModalOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#e0e7ff] text-[#3730a3] border border-[#c7d2fe] text-xs font-bold flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-base">photo_camera</span>
              <span>Lihat Bukti Foto</span>
            </button>
            <button
              type="button"
              onClick={handleConfirmPesananDiterima}
              disabled={isConfirmingReceipt}
              className="px-5 py-3 rounded-xl bg-[#006c49] hover:bg-[#005236] disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold shadow-md flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-base">check_circle</span>
              <span>{isConfirmingReceipt ? 'Memproses Konfirmasi...' : 'Konfirmasi Pesanan Telah Diterima'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Banner: Menunggu Pembayaran Non-COD */}
      {orderStatus === 'menunggu_pembayaran' && (
        <div className="my-6 p-6 rounded-3xl bg-[#fff7ed] border-2 border-[#fdba74] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#c2410c] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl">payments</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#9a3412]">
                Menunggu Penyelesaian Pembayaran
              </h2>
              <p className="text-xs text-[#5a4138] mt-1 leading-relaxed">
                Pesanan dengan metode <strong>{order.selectedProvider || 'Non-COD'}</strong> belum diteruskan ke penjual sebelum Anda menyelesaikan pembayaran.
              </p>
              <p className="text-xs text-[#9a3412] mt-2 font-semibold" aria-live="polite">
                {paymentRemainingSecs === null
                  ? 'Memuat batas waktu pembayaran...'
                  : paymentRemainingSecs > 0
                  ? `Sisa waktu pembayaran: ${formatPaymentTimer(paymentRemainingSecs)}`
                  : 'Batas waktu pembayaran tercapai. Status pesanan sedang diperbarui.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleLanjutkanPembayaranSnap}
              disabled={
                resumingPayment ||
                (paymentRemainingSecs !== null && paymentRemainingSecs <= 0)
              }
              className="px-4 py-2.5 bg-[#a33900] hover:bg-[#cc4900] disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl shadow-md transition-all"
            >
              {resumingPayment ? 'Memuat Pembayaran...' : 'Lanjutkan Pembayaran'}
            </button>
            <button
              type="button"
              disabled={checkingPayment}
              onClick={handlePeriksaStatusPembayaran}
              className="px-4 py-2.5 bg-white hover:bg-[#f0f3ff] border border-[#dee8ff] text-[#111c2d] text-xs font-bold rounded-xl transition-all"
            >
              {checkingPayment ? 'Memeriksa...' : 'Cek Status Bayar'}
            </button>
          </div>
        </div>
      )}

      {/* Banner: Menunggu Konfirmasi Penjual (Timer 10 Menit) */}
      {orderStatus === 'menunggu_konfirmasi' && (
        <div className="my-6 p-6 rounded-3xl bg-gradient-to-r from-[#fff7f4] to-[#fffbff] border-2 border-[#ffb95f] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#a33900] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl animate-pulse">hourglass_top</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#111c2d]">
                {isCOD ? 'Pesanan COD Diteruskan ke Penjual' : 'Pembayaran Lunas! Menunggu Konfirmasi Penjual'}
              </h2>
              <p className="text-xs text-[#5a4138] mt-1 leading-relaxed">
                Penjual sedang memeriksa rincian pesanan Anda. Bila penjual menekan <strong>"Terima Pesanan"</strong>, status otomatis berubah menjadi <strong>"Sedang Disiapkan"</strong>. Jika melewati batas 10 menit tanpa konfirmasi, sistem membatalkan pesanan secara otomatis.
              </p>
            </div>
          </div>

          <div className="px-4 py-2.5 rounded-2xl bg-[#ffdad6]/60 border border-[#ffb4ab] text-center shrink-0">
            <span className="text-[10px] font-bold text-[#ba1a1a] block">Batas Konfirmasi Resto</span>
            <span className="text-xl font-black font-mono text-[#ba1a1a]">
              {formatTimer(remainingSecs)}
            </span>
          </div>
        </div>
      )}

      {/* Banner: Sedang Disiapkan (Setelah Penjual Konfirmasi Pesanan) */}
      {orderStatus === 'dimasak' && (
        <div className="my-6 p-6 rounded-3xl bg-[#ecfdf5] border-2 border-[#6ee7b7] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#006c49] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl">soup_kitchen</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#004d33]">
                Pesanan Diterima Resto • Status: Sedang Disiapkan
              </h2>
              <p className="text-xs text-[#065f46] mt-1 leading-relaxed">
                Penjual ({restaurantName}) telah menekan <strong>"Terima Pesanan"</strong>! Hidangan Anda sedang dimasak dan akan segera diserahkan kepada kurir.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Banner: Dibatalkan Otomatis */}
      {orderStatus === 'auto_batal_10mnt' && (
        <div className="my-6 p-6 rounded-3xl bg-[#ffdad6] border-2 border-[#ffb4ab] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#ba1a1a] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl">event_busy</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#ba1a1a]">
                Pesanan Dibatalkan Secara Otomatis oleh Sistem
              </h2>
              <p className="text-xs text-[#111c2d] font-semibold mt-1">
                Alasan: Batas waktu tunggu konfirmasi penjual (10 menit) telah habis tanpa konfirmasi.
              </p>
              <p className="text-xs text-[#5a4138] mt-1 leading-relaxed">
                {!isCOD
                  ? `Dana pembayaran sebesar Rp ${order.total.toLocaleString('id-ID')} akan dikembalikan secara otomatis ke metode pembayaran asal.`
                  : 'Pesanan COD ini dibatalkan otomatis dan Anda tidak dikenakan biaya apa pun.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onOrderCompleted) onOrderCompleted(order.id);
              onNavigateToCatalog();
            }}
            className="px-5 py-2.5 bg-[#ba1a1a] hover:bg-[#93000a] text-white text-xs font-bold rounded-xl shadow-md transition-all shrink-0"
          >
            Pesan Menu Baru di Katalog
          </button>
        </div>
      )}

      {orderStatus === 'dibatalkan' && (
        <div className="my-6 p-6 rounded-3xl bg-[#ffdad6] border-2 border-[#ffb4ab] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#ba1a1a] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl">event_busy</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#ba1a1a]">
                {statusPembayaranLive === 'Kadaluarsa'
                  ? 'Batas Pembayaran Terlewati'
                  : 'Pembayaran Dibatalkan'}
              </h2>
              <p className="text-xs text-[#111c2d] font-semibold mt-1">
                Pesanan dibatalkan. Waktu pembayaran melewati batas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onOrderCompleted) onOrderCompleted(order.id);
              onNavigateToCatalog();
            }}
            className="px-5 py-2.5 bg-[#ba1a1a] hover:bg-[#93000a] text-white text-xs font-bold rounded-xl shadow-md transition-all shrink-0"
          >
            Kembali ke Katalog
          </button>
        </div>
      )}

      {/* Banner if Order is Rejected via COD */}
      {orderStatus === 'ditolak_cod' && (
        <div className="my-6 p-6 rounded-3xl bg-[#ffdad6] border-2 border-[#ffb4ab] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#ba1a1a] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl">cancel</span>
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#ba1a1a]">
                Pesanan Telah Ditolak oleh Pembeli (COD)
              </h2>
              <p className="text-xs text-[#111c2d] font-semibold mt-1">
                Alasan Penolakan: <span className="text-[#ba1a1a]">{rejectionSummary || 'Makanan rusak atau pesanan tidak sesuai.'}</span>
              </p>
              <p className="text-xs text-[#5a4138] mt-1 leading-relaxed">
                Kurir telah membatalkan tagihan tunai Rp {order.total.toLocaleString('id-ID')}. Anda tidak dikenakan biaya sepeser pun dan makanan dikembalikan ke pihak resto.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="px-5 py-2.5 bg-[#ba1a1a] hover:bg-[#93000a] text-white text-xs font-bold rounded-xl shadow-md transition-all shrink-0"
          >
            Pesan Menu Baru di Katalog
          </button>
        </div>
      )}

      {/* Active Rules Info Strip */}
      <div className="my-5 p-4 rounded-2xl border flex items-start gap-3 transition-all bg-white shadow-xs">
        <span
          className={`material-symbols-outlined text-xl mt-0.5 shrink-0 ${
            isCOD ? 'text-[#a33900]' : 'text-[#006c49]'
          }`}
        >
          {isCOD ? 'verified_user' : 'lock'}
        </span>
        <div className="text-xs leading-relaxed flex-1">
          {isCOD ? (
            <>
              <strong className="text-[#a33900]">Ketentuan COD (Bayar di Tempat):</strong> Pembeli berhak memeriksa makanan saat kurir tiba. <strong>Anda dapat menolak pesanan</strong> jika makanan rusak/tumpah atau isi pesanan tidak sesuai dengan yang dipesan. Tagihan tunai kurir otomatis dibatalkan.
            </>
          ) : (
            <>
              <strong className="text-[#006c49]">Ketentuan Non-COD (E-Wallet / Transfer Bank):</strong> Pesanan ini telah lunas dibayar di muka dan <strong>tidak dapat ditolak saat serah terima</strong>. Jika ada kendala fisik atau salah menu, silakan laporkan via ulasan bintang atau hubungi Pusat Bantuan MakanDulu untuk klaim pengembalian dana.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mt-4">
        {/* Left Column: Live Map Visual & Courier Details (Col-7) */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="relative w-full h-80 rounded-3xl overflow-hidden bg-[#cfdaf2] border border-[#dee8ff] shadow-sm flex flex-col justify-between p-4">
            <div className="absolute inset-0 opacity-40 bg-[radial-gradient(#a33900_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none"></div>

            <svg className="absolute inset-0 w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M 100 240 Q 250 80 480 180"
                fill="none"
                stroke={orderStatus === 'ditolak_cod' ? '#ba1a1a' : '#a33900'}
                strokeWidth="4"
                strokeDasharray="8 6"
                className={orderStatus === 'ditolak_cod' ? '' : 'animate-pulse'}
              />
            </svg>

            <div className="relative z-10 flex items-center justify-between">
              <span className="px-3 py-1 rounded-full bg-white/90 backdrop-blur-md text-[#111c2d] text-xs font-bold shadow-sm flex items-center gap-1.5">
                <span className="material-symbols-outlined text-sm text-[#006c49]">navigation</span>
                {orderStatus === 'ditolak_cod'
                  ? 'Pengantaran dibatalkan (Pesanan ditolak)'
                  : orderStatus === 'auto_batal_10mnt'
                  ? 'Dibatalkan Otomatis (Batas 10 Menit Habis)'
                  : orderStatus === 'dibatalkan'
                  ? 'Pesanan dibatalkan karena pembayaran'
                  : orderStatus === 'menunggu_pembayaran'
                  ? 'Menunggu pembayaran selesai'
                  : orderStatus === 'menunggu_konfirmasi'
                  ? 'Pesanan menunggu konfirmasi Penjual'
                  : orderStatus === 'dimasak'
                  ? 'Dapur resto sedang menyiapkan makanan Anda'
                  : orderStatus === 'menunggu_konfirmasi_pembeli'
                  ? 'Pesanan telah tiba di alamat tujuan (Bukti terunggah)'
                  : orderStatus === 'selesai'
                  ? 'Pesanan telah diterima pembeli'
                  : 'Kurir berjarak 600m dari lokasi Anda'}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#cc4900] text-white text-[11px] font-bold shadow-sm">
                Live Order Tracker
              </span>
            </div>

            <div className="relative z-10 flex items-center justify-between px-8">
              <div className="flex flex-col items-center">
                <div className="w-10 h-10 rounded-2xl bg-[#ffddb8] text-[#825100] flex items-center justify-center font-bold shadow-md border-2 border-white">
                  <span className="material-symbols-outlined text-lg">store</span>
                </div>
                <span className="text-[11px] font-bold text-[#111c2d] bg-white/90 px-2 py-0.5 rounded shadow-xs mt-1 max-w-[120px] truncate">
                  {restaurantName}
                </span>
              </div>

              <div className={`flex flex-col items-center ${orderStatus === 'diantar' ? 'animate-bounce' : ''}`}>
                <div
                  className={`w-12 h-12 rounded-full text-white flex items-center justify-center shadow-xl border-3 border-white ring-4 ${
                    orderStatus === 'ditolak_cod' || orderStatus === 'auto_batal_10mnt' || orderStatus === 'dibatalkan'
                      ? 'bg-[#ba1a1a] ring-[#ba1a1a]/25'
                      : orderStatus === 'dimasak' || orderStatus === 'selesai'
                      ? 'bg-[#006c49] ring-[#006c49]/25'
                      : orderStatus === 'menunggu_konfirmasi_pembeli'
                      ? 'bg-[#3730a3] ring-[#3730a3]/25'
                      : 'bg-[#a33900] ring-[#a33900]/25'
                  }`}
                >
                  <span className="material-symbols-outlined text-xl">
                    {orderStatus === 'ditolak_cod' || orderStatus === 'auto_batal_10mnt' || orderStatus === 'dibatalkan'
                      ? 'cancel'
                      : orderStatus === 'dimasak'
                      ? 'soup_kitchen'
                      : orderStatus === 'menunggu_konfirmasi'
                      ? 'hourglass_top'
                      : orderStatus === 'menunggu_konfirmasi_pembeli'
                      ? 'fact_check'
                      : orderStatus === 'selesai'
                      ? 'task_alt'
                      : 'two_wheeler'}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-bold text-white px-2 py-0.5 rounded-full shadow-sm mt-1 ${
                    orderStatus === 'ditolak_cod' || orderStatus === 'auto_batal_10mnt' || orderStatus === 'dibatalkan'
                      ? 'bg-[#ba1a1a]'
                      : orderStatus === 'dimasak' || orderStatus === 'selesai'
                      ? 'bg-[#006c49]'
                      : orderStatus === 'menunggu_konfirmasi_pembeli'
                      ? 'bg-[#3730a3]'
                      : 'bg-[#a33900]'
                  }`}
                >
                  {orderStatus === 'ditolak_cod'
                    ? 'Retur ke Resto'
                    : orderStatus === 'auto_batal_10mnt'
                    ? 'Batal Otomatis'
                    : orderStatus === 'dibatalkan'
                    ? 'Pesanan Dibatalkan'
                    : orderStatus === 'menunggu_pembayaran'
                    ? 'Belum Bayar'
                    : orderStatus === 'menunggu_konfirmasi'
                    ? 'Menunggu Resto'
                    : orderStatus === 'dimasak'
                    ? 'Sedang Disiapkan'
                    : orderStatus === 'menunggu_konfirmasi_pembeli'
                    ? 'Pesanan Tiba'
                    : orderStatus === 'selesai'
                    ? 'Selesai'
                    : 'Pak Ahmad (Sedang Diantar)'}
                </span>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-10 h-10 rounded-2xl bg-[#6ffbbe] text-[#002113] flex items-center justify-center font-bold shadow-md border-2 border-white">
                  <span className="material-symbols-outlined text-lg">home_pin</span>
                </div>
                <span className="text-[11px] font-bold text-[#111c2d] bg-white/90 px-2 py-0.5 rounded shadow-xs mt-1 max-w-[130px] truncate">
                  {order.address.street}
                </span>
              </div>
            </div>

            <div className="relative z-10 bg-white/95 backdrop-blur-md p-3 rounded-2xl flex items-center justify-between border border-[#dee8ff] shadow-sm">
              <div className="flex items-center gap-3">
                <img
                  src={COURIER_AVATAR_URL}
                  alt={order.driverName}
                  className="w-10 h-10 rounded-full object-cover border border-[#dee8ff]"
                />
                <div className="flex flex-col text-left">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#111c2d]">{order.driverName}</span>
                    <span className="text-[10px] text-amber-500 font-bold flex items-center">
                      ★ {order.driverRating}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#5a4138]">{order.driverPlate}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => showToast('Menghubungi Driver', `Memanggil ${order.driverName} (${order.driverPhone})...`)}
                  className="px-3 py-1.5 rounded-xl bg-[#e7eeff] hover:bg-[#dee8ff] text-[#111c2d] text-xs font-bold flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-sm">call</span>
                  <span>Telepon</span>
                </button>
                <button
                  type="button"
                  onClick={() => showToast('Chat Dibuka', `Kirim pesan ke ${order.driverName}`)}
                  className="px-3 py-1.5 rounded-xl bg-[#006c49] text-white hover:bg-[#005236] text-xs font-bold flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-sm">chat</span>
                  <span>Chat</span>
                </button>
              </div>
            </div>
          </div>

        </div>

        {/* Right Column: Order Details & Actions */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-[#dee8ff]">
            <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff]">
              <span className="text-sm font-bold text-[#111c2d]">Ringkasan Tagihan</span>
              <span className="text-sm font-extrabold text-[#a33900]">
                Rp {order.total.toLocaleString('id-ID')}
              </span>
            </div>

            <div className="divide-y divide-[#f0f3ff] my-2">
              {order.items.map((item) => (
                <div key={item.id} className="py-2.5 flex justify-between items-start">
                  <div>
                    <span className="text-xs font-bold text-[#111c2d]">
                      {item.qty}x {item.name}
                    </span>
                    <span className="block text-[11px] text-[#5a4138]">{item.sublabel}</span>
                  </div>
                  <span className="text-xs font-bold text-[#111c2d]">
                    Rp {(item.price * item.qty).toLocaleString('id-ID')}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-[#f0f3ff] text-[11px] text-[#5a4138] space-y-1.5">
              <div className="flex justify-between">
                <span>Subtotal Menu:</span>
                <span className="font-bold text-[#111c2d]">
                  Rp {(order.subtotal ?? order.items.reduce((s, it) => s + it.price * it.qty, 0)).toLocaleString('id-ID')}
                </span>
              </div>
              {order.shippingFee > 0 && (
                <div className="flex justify-between">
                  <span>Ongkos Kirim:</span>
                  <span className="font-bold text-[#111c2d]">Rp {order.shippingFee.toLocaleString('id-ID')}</span>
                </div>
              )}
              {order.serviceFee > 0 && (
                <div className="flex justify-between">
                  <span>Biaya Layanan:</span>
                  <span className="font-bold text-[#111c2d]">Rp {order.serviceFee.toLocaleString('id-ID')}</span>
                </div>
              )}
              {order.discount > 0 && (
                <div className="flex justify-between text-[#006c49] font-bold">
                  <span>Diskon Voucher{order.kodeVoucher ? ` (${order.kodeVoucher})` : ''}:</span>
                  <span>- Rp {order.discount.toLocaleString('id-ID')}</span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-[#f0f3ff]">
                <span>Alamat Antar:</span>
                <span className="font-bold text-[#111c2d] text-right max-w-[200px]">
                  {order.address.street}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span>Metode Pembayaran:</span>
                <span
                  className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                    isCOD
                      ? 'bg-[#ffdad6] text-[#ba1a1a]'
                      : 'bg-[#6ffbbe]/40 text-[#006c49]'
                  }`}
                >
                  {order.selectedProvider || (isCOD ? 'COD (Bayar Tunai di Tempat)' : 'Non-COD (Lunas Terbayar)')}
                </span>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#dee8ff]/80">
              {isCOD ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#111c2d]">Aksi Pembeli (COD):</span>
                    <span className="text-[10px] text-[#006c49] font-bold">Bebas Biaya Retur</span>
                  </div>

                  {orderStatus !== 'ditolak_cod' ? (
                    <button
                      type="button"
                      onClick={() => setIsRejectModalOpen(true)}
                      className="w-full py-3 rounded-2xl bg-[#ffdad6] hover:bg-[#ffb4ab] text-[#ba1a1a] text-xs font-bold transition-all flex items-center justify-center gap-2 border border-[#ffb4ab] shadow-xs active:scale-95"
                    >
                      <span className="material-symbols-outlined text-base">cancel</span>
                      <span>Tolak Pesanan COD (Makanan Rusak / Salah)</span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-2xl bg-[#ffdad6] text-[#ba1a1a] text-xs font-bold text-center border border-[#ffb4ab]">
                      Pesanan Ini Telah Ditolak oleh Anda
                    </div>
                  )}

                  <p className="text-[10px] text-[#5a4138] leading-tight">
                    *Karena Anda memilih metode COD, Anda dapat menolak pesanan jika makanan rusak atau salah menu saat kurir tiba tanpa kewajiban membayar.
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-[#f0f3ff] border border-[#dee8ff] space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#5a4138]">
                    <span className="material-symbols-outlined text-sm text-[#006c49]">lock</span>
                    <span>Pesanan Non-COD Tidak Dapat Ditolak</span>
                  </div>
                  <p className="text-[11px] text-[#5a4138] leading-relaxed">
                    Pesanan dengan metode pembayaran Non-COD ({order.selectedProvider || 'E-Wallet / Transfer Bank'}) telah lunas terbayar dan tidak dapat ditolak saat kurir tiba.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      showToast(
                        'Pusat Bantuan',
                        'Jika ada menu rusak atau salah pada pesanan Non-COD, laporkan melalui CS MakanDulu untuk pengembalian dana.'
                      )
                    }
                    className="text-[11px] font-bold text-[#a33900] hover:underline block pt-1"
                  >
                    Pelajari Prosedur Klaim Dana Non-COD →
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Konfirmasi Penerimaan & Form Ulasan */}
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-[#dee8ff]">
            {orderStatus !== 'selesai' ? (
              <div className="text-center py-4 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#f0f3ff] text-[#5a4138] flex items-center justify-center mx-auto border border-[#dee8ff]">
                  <span className="material-symbols-outlined text-2xl text-[#a33900]">
                    {orderStatus === 'menunggu_konfirmasi_pembeli' ? 'fact_check' : 'lock'}
                  </span>
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#111c2d]">
                    {orderStatus === 'menunggu_konfirmasi_pembeli'
                      ? 'Pesanan Menunggu Konfirmasi Pembeli'
                      : 'Ulasan & Rating Belum Tersedia'}
                  </h2>
                  <p className="text-xs text-[#5a4138] mt-1 leading-relaxed max-w-sm mx-auto">
                    {orderStatus === 'menunggu_konfirmasi_pembeli'
                      ? 'Bukti foto pengantaran sudah diunggah penjual. Konfirmasi penerimaan pesanan untuk menyelesaikan pesanan dan membuka ulasan.'
                      : 'Fitur ulasan dan penilaian bintang baru dapat diberikan '}
                    {orderStatus !== 'menunggu_konfirmasi_pembeli' && (
                      <strong>setelah pesanan tiba dan telah Anda terima</strong>
                    )}
                    {orderStatus !== 'menunggu_konfirmasi_pembeli' && '.'}
                  </p>
                </div>

                {orderStatus === 'menunggu_konfirmasi_pembeli' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleConfirmPesananDiterima}
                      disabled={isConfirmingReceipt}
                      className="w-full py-3 px-4 rounded-xl bg-[#006c49] hover:bg-[#005236] disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm active:scale-95"
                    >
                      <span className="material-symbols-outlined text-base">check_circle</span>
                      <span>{isConfirmingReceipt ? 'Memproses Konfirmasi...' : 'Konfirmasi Pesanan Telah Diterima'}</span>
                    </button>
                    <span className="text-[10px] text-[#5a4138] block mt-1.5">
                      Klik tombol di atas jika kurir telah menyerahkan pesanan kepada Anda
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div id="form_ulasan" ref={reviewFormRef}>
                <FormUlasan
                  restaurantName={restaurantName}
                  menuItems={(order.items || []).map((item: any) => ({
                    namaMenu: item.name,
                    jumlah: item.qty,
                  }))}
                  onSubmitReview={handleReviewSubmit}
                  onCancel={() => {
                    if (onOrderCompleted && order) {
                      onOrderCompleted(order.id);
                    } else {
                      onNavigateToCatalog();
                    }
                  }}
                  isSubmitting={isSubmittingReview}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL DIALOG: PENOLAKAN PESANAN COD */}
      {isRejectModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#111c2d]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white max-w-lg w-full rounded-3xl p-6 sm:p-8 shadow-2xl border border-[#dee8ff] flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#ffdad6] text-[#ba1a1a] flex items-center justify-center">
                  <span className="material-symbols-outlined text-xl">cancel</span>
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#111c2d]">Tolak Pesanan COD</h3>
                  <span className="text-xs text-[#ba1a1a] font-semibold">Penolakan Serah Terima Tunai</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f0f3ff] flex items-center justify-center text-[#5a4138] hover:text-[#111c2d]"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <p className="text-xs text-[#5a4138] leading-relaxed">
              Anda berhak menolak pesanan COD jika makanan rusak atau tidak sesuai dengan pesanan. Silakan tentukan alasan penolakan:
            </p>

            <div className="space-y-2.5">
              {[
                {
                  id: 'rusak',
                  title: 'Makanan Rusak / Kemasan Tumpah',
                  desc: 'Kemasan rusak, kuah tumpah berantakan, atau fisik makanan hancur saat tiba.',
                },
                {
                  id: 'tidak_sesuai',
                  title: 'Pesanan Tidak Sesuai (Salah Menu)',
                  desc: 'Menu yang diantar berbeda dari yang dipesan di keranjang atau porsi kurang.',
                },
                {
                  id: 'basi',
                  title: 'Kualitas Makanan Tidak Layak (Basi / Dingin)',
                  desc: 'Kondisi makanan basi, berbau tidak sedap, atau tidak higienis.',
                },
              ].map((item) => (
                <label
                  key={item.id}
                  htmlFor={`alasan-penolakan-${item.id}`}
                  aria-label={item.title}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                    rejectReason === item.id
                      ? 'border-[#ba1a1a] bg-[#ffdad6]/30 ring-1 ring-[#ba1a1a]'
                      : 'border-[#dee8ff] bg-[#f9f9ff] hover:bg-[#f0f3ff]'
                  }`}
                >
                  <input
                    type="radio"
                    id={`alasan-penolakan-${item.id}`}
                    name="reject_reason_choice"
                    value={item.id}
                    checked={rejectReason === item.id}
                    onChange={() => setRejectReason(item.id as any)}
                    className="accent-[#ba1a1a] mt-0.5"
                  />
                  <span>
                    <span className="text-xs font-bold text-[#111c2d] block">{item.title}</span>
                    <span className="text-[11px] text-[#5a4138] block mt-0.5">{item.desc}</span>
                  </span>
                </label>
              ))}
            </div>

            <div>
              <label htmlFor="penolakan-catatan" className="block text-xs font-semibold text-[#111c2d] mb-1">
                Catatan Tambahan untuk Kurir & Resto (Opsional)
              </label>
              <input id="penolakan-catatan"
                type="text"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Contoh: Sambal tumpah ke nasi dan bungkus robek..."
                className="w-full px-4 py-2.5 rounded-xl bg-[#f0f3ff] text-xs border border-[#dee8ff] outline-none focus:ring-2 focus:ring-[#ba1a1a]"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#f0f3ff]">
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-[#f0f3ff] text-[#111c2d] text-xs font-bold hover:bg-[#dee8ff]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmRejectCOD}
                className="px-5 py-2.5 rounded-xl bg-[#ba1a1a] text-white text-xs font-bold hover:bg-[#93000a] shadow-md transition-all flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-sm">cancel</span>
                <span>Konfirmasi Penolakan Pesanan COD</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proof of Delivery Photo Modal */}
      {isPodModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#111c2d]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white max-w-md w-full rounded-3xl p-6 shadow-2xl border border-[#dee8ff] flex flex-col gap-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#f0f3ff]">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#006c49]">photo_camera</span>
                <span className="text-sm font-bold text-[#111c2d]">Foto Bukti Pengantaran (POD)</span>
              </div>
              <button
                type="button"
                onClick={() => setIsPodModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f0f3ff] flex items-center justify-center text-[#5a4138] hover:text-[#111c2d]"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>
            <div className="w-full h-64 rounded-2xl overflow-hidden bg-gray-100">
              <img
                src={effectivePodPhoto}
                alt="Proof of delivery full"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="text-xs text-[#5a4138] space-y-1">
              <p>• Alamat: {order.address.street}</p>
              {catatanPengantaranLive && <p>• Keterangan: {catatanPengantaranLive}</p>}
              <p>• Status: {orderStatus === 'menunggu_konfirmasi_pembeli' ? 'Menunggu Konfirmasi Pembeli' : 'Pesanan Selesai'}</p>
            </div>
            <button
              type="button"
              onClick={() => setIsPodModalOpen(false)}
              className="w-full py-2.5 rounded-xl bg-[#a33900] text-white text-xs font-bold shadow-xs hover:bg-[#cc4900]"
            >
              Tutup Pratinjau
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const PelacakanPesanan = HalamanStatusPesananPembeli;
export const LiveTrackingView = HalamanStatusPesananPembeli;
export const TampilanPelacakanPesanan = HalamanStatusPesananPembeli;
export default HalamanStatusPesananPembeli;
