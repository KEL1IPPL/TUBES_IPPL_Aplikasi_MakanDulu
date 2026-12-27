import React, { useState, useEffect, useCallback } from 'react';
import { MenuItem, UserProfile } from '../types';
import {
  getPesananPenjual,
  getStatistikUlasanToko,
  type StatistikUlasanToko,
  konfirmasiPesananPenjual,
  perbaruiStatusPesananTracking,
  simulasiWaktuHabis,
  PenjualOrderItem,
} from '../services/apiClient';
import HalamanDetailPesanan from './halaman_detail_pesanan';

interface HalamanDashboardPenjualProps {
  menuList: MenuItem[];
  isStoreOpen: boolean | undefined;
  sedangMenyimpan: boolean;
  onToggleStoreStatus: () => void;
  onNavigateToMenu: () => void;
  onNavigateToOrders: () => void;
  onNavigateToVoucher: () => void;
  onNavigateToReport: () => void;
  userProfile?: UserProfile | null;
  showToast?: (title: string, message: string, isError?: boolean) => void;
}

const HalamanDashboardPenjual: React.FC<HalamanDashboardPenjualProps> = ({
  menuList,
  isStoreOpen,
  sedangMenyimpan,
  onToggleStoreStatus,
  onNavigateToMenu,
  onNavigateToOrders,
  onNavigateToVoucher,
  onNavigateToReport,
  userProfile,
  showToast,
}) => {
  const [orders, setOrders] = useState<PenjualOrderItem[]>([]);
  const [statistik, setStatistik] = useState<StatistikUlasanToko | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [selectedDetailOrder, setSelectedDetailOrder] = useState<PenjualOrderItem | null>(null);

  useEffect(() => {
    setStatistik(null);
    if (!userProfile?.id) return;

    const controller = new AbortController();
    getStatistikUlasanToko(userProfile.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setStatistik(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.warn('Gagal memuat rating restoran.', error);
      });
    return () => controller.abort();
  }, [userProfile?.id]);

  const muatPesananPenjual = useCallback(async () => {
    try {
      const res = await getPesananPenjual(userProfile?.id);
      if (res.success && Array.isArray(res.data)) {
        setOrders(res.data);
      }
    } catch (err) {
      console.warn('[HalamanDashboardPenjual] Gagal memuat pesanan penjual:', err);
    }
  }, [userProfile?.id]);

  useEffect(() => {
    muatPesananPenjual();
    const refresh = setInterval(muatPesananPenjual, 15000);
    return () => clearInterval(refresh);
  }, [muatPesananPenjual]);

  // Countdown tick tiap 1 detik mengikuti batasKonfirmasiAt dari server
  useEffect(() => {
    const ticker = setInterval(() => {
      setOrders((prev) =>
        prev.map((ord) => {
          if (!['diproses', 'Menunggu Konfirmasi Penjual'].includes(ord.statusPesanan)) return ord;
          if (ord.batasKonfirmasiAt) {
            const sisa = Math.max(
              0,
              Math.floor((new Date(ord.batasKonfirmasiAt).getTime() - Date.now()) / 1000)
            );
            return { ...ord, remainingSeconds: sisa };
          }
          return { ...ord, remainingSeconds: Math.max(0, ord.remainingSeconds - 1) };
        })
      );
    }, 1000);
    return () => clearInterval(ticker);
  }, []);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  /**
   * Main Flow Sequence Diagram:
   * Penjual -> halaman_dashboard_penjual: Memeriksa rincian pesanan dan menekan tombol "Terima Pesanan"
   * halaman_dashboard_penjual -> pesanan_controller: konfirmasi_pesanan(idPesanan)
   */
  const handleTerimaPesanan = async (ord: PenjualOrderItem) => {
    setConfirmingId(ord.idPesanan);
    try {
      const res = await konfirmasiPesananPenjual(ord.idPesanan);
      if (showToast) {
        showToast(
          'Pesanan Diterima!',
          res.message || `Pesanan kini berstatus "Sedang Disiapkan".`
        );
      }
      await muatPesananPenjual();
    } catch (err) {
      if (showToast) {
        showToast(
          'Gagal Konfirmasi',
          err instanceof Error ? err.message : 'Gagal mengonfirmasi pesanan.',
          true
        );
      }
      await muatPesananPenjual();
    } finally {
      setConfirmingId(null);
    }
  };

  const handleSimulasiAutoBatal = async (ord: PenjualOrderItem) => {
    setConfirmingId(ord.idPesanan);
    try {
      await simulasiWaktuHabis(ord.idPesanan);
      if (showToast) {
        showToast(
          'Pesanan Dibatalkan Otomatis',
          `Waktu konfirmasi 10 menit habis. Notifikasi dikirim ke pembeli & penjual.`,
          true
        );
      }
      await muatPesananPenjual();
    } catch (err) {
      if (showToast) {
        showToast(
          'Simulasi Gagal',
          err instanceof Error ? err.message : 'Gagal menjalankan simulasi waktu habis.',
          true
        );
      }
    } finally {
      setConfirmingId(null);
    }
  };

  /**
   * Bottom Flow Sequence Diagram:
   * Penjual -> halaman_dashboard_penjual: Mengubah status pesanan dari "Disiapkan" menjadi "Sedang Diantar"
   * halaman_dashboard_penjual -> tracking_pesanan controller: Meminta pembaruan status pesanan terkini
   */
  const handleUbahStatusSedangDiantar = async (ord: PenjualOrderItem) => {
    setConfirmingId(ord.idPesanan);
    try {
      const res = await perbaruiStatusPesananTracking(ord.idPesanan, 'Sedang Diantar');
      if (showToast) {
        showToast(
          'Status Diperbarui: Sedang Diantar',
          res.message || `Pesanan kini berstatus "Sedang Diantar".`
        );
      }
      await muatPesananPenjual();
    } catch (err) {
      if (showToast) {
        showToast(
          'Gagal Memperbarui Status',
          err instanceof Error ? err.message : 'Gagal memperbarui status pesanan ke Sedang Diantar.',
          true
        );
      }
      await muatPesananPenjual();
    } finally {
      setConfirmingId(null);
    }
  };

  const pesananMenunggu = orders.filter((o) => ['diproses', 'Menunggu Konfirmasi Penjual'].includes(o.statusPesanan));
  const pesananDimasak = orders.filter((o) =>
    ['Sedang Disiapkan', 'Pesanan Diterima oleh Penjual', 'Pesanan Disiapkan'].includes(o.statusPesanan)
  );
  const pesananDiantar = orders.filter((o) =>
    ['Sedang Diantar', 'Pesanan Diantar'].includes(o.statusPesanan)
  );
  const pesananMenungguPembeli = orders.filter(
    (o) => o.statusPesanan === 'Menunggu Konfirmasi Pembeli'
  );
  const totalOmzet = orders
    .filter((o) => !String(o.statusPesanan).toLowerCase().includes('batal'))
    .reduce((acc, o) => acc + Number(o.totalPrice || 0), 0);

  const totalMenu = menuList.length;
  const availableMenu = menuList.filter((m) => m.isAvailable).length;

  // Boundary halaman_detail_pesanan saat Penjual membuka detail pesanan sedang diantar / bukti pengantaran
  if (selectedDetailOrder) {
    const freshOrder =
      orders.find((o) => o.idPesanan === selectedDetailOrder.idPesanan) || selectedDetailOrder;
    return (
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-8">
        <HalamanDetailPesanan
          order={freshOrder}
          onOrderUpdated={muatPesananPenjual}
          onBack={() => setSelectedDetailOrder(null)}
          showToast={
            showToast ||
            (() => {
              // fallback no-op
            })
          }
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-8 space-y-6">
      {/* Top Banner & Store Toggle */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#dee8ff] shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <span className={`w-3.5 h-3.5 rounded-full ${isStoreOpen ? 'bg-[#006c49] animate-pulse' : 'bg-[#ba1a1a]'}`} />
            <span className="text-xs font-black uppercase tracking-wider text-[#5a4138]">
              Status Toko
            </span>
          </div>
          <h1 className="text-2xl font-black text-[#111c2d]">
            {userProfile?.storeName || 'Resto Mitra'} • {isStoreOpen === undefined ? 'Memuat status…' : isStoreOpen ? 'Toko Buka' : 'Toko Tutup'}
          </h1>
          <p className="text-xs text-[#5a4138]">
            {isStoreOpen === undefined ? 'Menunggu status toko dari server.' : isStoreOpen
              ? `${userProfile?.storeName || 'Resto'} siap menerima pesanan COD maupun Non-COD yang telah selesai dibayar pembeli.`
              : 'Resto sedang tutup sementara. Pelanggan tidak dapat membuat pesanan baru.'}
          </p>
        </div>

        <button
          type="button"
          disabled={sedangMenyimpan || isStoreOpen === undefined}
          onClick={onToggleStoreStatus}
          className={`px-6 py-3.5 rounded-2xl text-xs font-black shadow-md transition-all flex items-center gap-2 active:scale-95 shrink-0 ${
            isStoreOpen
              ? 'bg-[#ffdad6] text-[#ba1a1a] hover:bg-[#ba1a1a] hover:text-white border border-[#ffb4ab]'
              : 'bg-[#006c49] text-white hover:bg-[#005236]'
          }`}
        >
          <span className="material-symbols-outlined text-lg">
            {isStoreOpen ? 'store' : 'storefront'}
          </span>
          <span>{sedangMenyimpan ? 'Menyimpan…' : isStoreOpen === undefined ? 'Memuat…' : isStoreOpen ? 'Tutup Toko Sementara' : 'Buka Toko Sekarang'}</span>
        </button>
      </div>

      {/* Incoming Order Urgent Alerts with 10-Minute Timer & "Terima Pesanan" Button */}
      {pesananMenunggu.length > 0 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-[#111c2d] flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#a33900] animate-ping" />
              <span>Pesanan Baru Masuk Perlu Konfirmasi ({pesananMenunggu.length})</span>
            </h2>
            <button
              type="button"
              onClick={onNavigateToOrders}
              className="text-xs font-bold text-[#a33900] hover:underline"
            >
              Kelola Semua Antrean Pesanan →
            </button>
          </div>

          {pesananMenunggu.map((ord) => (
            <div
              key={ord.id}
              className="bg-gradient-to-r from-[#fff7f4] via-[#ffede6] to-[#fffbff] border-2 border-[#ffdbce] rounded-3xl p-6 shadow-sm space-y-4"
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#a33900] text-white flex items-center justify-center font-bold shrink-0 shadow-md">
                    <span className="material-symbols-outlined text-2xl animate-pulse">alarm</span>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="px-2.5 py-0.5 rounded-md bg-[#a33900] text-white text-[10px] font-black uppercase tracking-wider">
                        Pesanan Masuk Baru!
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          ord.isCOD
                            ? 'bg-[#ffddb8] text-[#825100]'
                            : 'bg-[#6ffbbe]/50 text-[#004d33]'
                        }`}
                      >
                        {ord.paymentType}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#111c2d]">
                      {ord.customerName} • {ord.items.map((i) => `${i.qty}x ${i.name}`).join(', ')}
                    </h3>
                    <p className="text-xs text-[#5a4138] mt-0.5">
                      Alamat: {ord.customerAddress} • Total:{' '}
                      <strong className="text-[#a33900]">Rp {ord.totalPrice.toLocaleString('id-ID')}</strong>
                    </p>
                    {ord.catatan && (
                      <p className="text-[11px] text-[#825100] font-semibold mt-1">
                        Catatan: "{ord.catatan}"
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
                  <div className="text-left sm:text-right px-3 py-2 rounded-2xl bg-white/80 border border-[#ffdbce]">
                    <span className="text-[10px] text-[#5a4138] font-bold block">Sisa Waktu Konfirmasi:</span>
                    <span className="text-xl font-black font-mono text-[#ba1a1a]">
                      {formatTimer(ord.remainingSeconds)}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      disabled={confirmingId === ord.idPesanan}
                      onClick={() => handleTerimaPesanan(ord)}
                      className="px-5 py-3 rounded-2xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-md transition-all flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-base">check_circle</span>
                      <span>{confirmingId === ord.idPesanan ? 'Memproses...' : 'Terima Pesanan'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={confirmingId === ord.idPesanan}
                      onClick={() => handleSimulasiAutoBatal(ord)}
                      className="text-[10px] text-[#ba1a1a] font-bold hover:underline text-center"
                    >
                      Simulasi Waktu Habis (Auto-Batal)
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-[#dee8ff] rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#6ffbbe]/30 text-[#006c49] flex items-center justify-center">
              <span className="material-symbols-outlined text-2xl">inbox</span>
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[#111c2d]">
                Belum Ada Pesanan Baru yang Menunggu Konfirmasi
              </h2>
              <p className="text-xs text-[#5a4138]">
                Pesanan Non-COD akan otomatis masuk ke sini setelah pembeli menyelesaikan pembayaran di Midtrans.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateToOrders}
            className="px-4 py-2.5 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#111c2d] text-xs font-bold transition-all shrink-0"
          >
            Lihat Semua Pesanan ({orders.length})
          </button>
        </div>
      )}

      {/* Pesanan Sedang Disiapkan -> Ubah ke "Sedang Diantar" (Bottom Flow Tracking Diagram) */}
      {pesananDimasak.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#111c2d] flex items-center gap-2">
              <span className="material-symbols-outlined text-[#cc4900]">soup_kitchen</span>
              <span>Pesanan Sedang Disiapkan ({pesananDimasak.length})</span>
            </h2>
            <span className="text-xs font-bold text-[#a33900] bg-[#fff2e6] px-3 py-1 rounded-full border border-[#ffdbcc]">
              Siap ubah ke Sedang Diantar
            </span>
          </div>

          {pesananDimasak.map((ord) => (
            <div
              key={ord.idPesanan}
              className="bg-white rounded-3xl p-5 border-2 border-[#fdba74] shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ffedd5] text-[#9a3412]">
                    Disiapkan ({ord.statusPesanan})
                  </span>
                  <span className="text-xs font-bold text-[#111c2d]">
                    Pembeli: {ord.customerName} ({ord.customerPhone})
                  </span>
                </div>

                <div className="bg-[#f9f9ff] rounded-2xl p-3 border border-[#dee8ff] space-y-1">
                  {ord.items.map((it) => (
                    <div key={it.idDetailPesanan ?? it.idMenu} className="flex justify-between text-xs text-[#111c2d]">
                      <span>
                        <strong>{it.qty}x</strong> {it.name}
                      </span>
                      <span className="font-mono font-bold">
                        Rp {Number(it.subtotal).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                  <div className="pt-1.5 border-t border-[#dee8ff] flex justify-between text-xs font-extrabold text-[#a33900]">
                    <span>Total Pesanan</span>
                    <span>Rp {Number(ord.totalPrice).toLocaleString('id-ID')}</span>
                  </div>
                </div>

                <p className="text-[11px] text-[#5a4138]">
                  <strong>Alamat:</strong> {ord.customerAddress}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end justify-between gap-3 shrink-0 lg:w-64">
                <div className="text-left lg:text-right">
                  <span className="text-[10px] font-bold text-[#5a4138] uppercase tracking-wider block">
                    Pembaruan Status Tracking
                  </span>
                  <span className="text-xs font-extrabold text-[#006c49]">
                    Disiapkan → Sedang Diantar
                  </span>
                </div>
                <button
                  type="button"
                  disabled={confirmingId === ord.idPesanan}
                  onClick={() => handleUbahStatusSedangDiantar(ord)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#a33900] hover:bg-[#cc4900] text-white text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-base">moped</span>
                  <span>
                    {confirmingId === ord.idPesanan ? 'Memperbarui...' : 'Ubah ke Sedang Diantar'}
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pesanan Sedang Diantar -> Buka halaman_detail_pesanan & tekan "Pesanan Sampai/Unggah Bukti" */}
      {pesananDiantar.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#111c2d] flex items-center gap-2">
              <span className="material-symbols-outlined text-[#006c49]">moped</span>
              <span>Pesanan Sedang Diantar ({pesananDiantar.length})</span>
            </h2>
            <span className="text-xs font-bold text-[#004d33] bg-[#6ffbbe]/40 px-3 py-1 rounded-full border border-[#6cf8bb]">
              Siap Unggah Bukti Pengantaran
            </span>
          </div>

          {pesananDiantar.map((ord) => (
            <div
              key={ord.idPesanan}
              className="bg-white rounded-3xl p-5 border-2 border-[#6cf8bb] shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#d1fae5] text-[#065f46]">
                    {ord.statusPesanan}
                  </span>
                  <span className="text-xs font-bold text-[#111c2d]">
                    Pembeli: {ord.customerName} ({ord.customerPhone})
                  </span>
                </div>
                <p className="text-xs text-[#5a4138]">
                  {ord.items.map((it) => `${it.qty}x ${it.name}`).join(', ')} • Total:{' '}
                  <strong className="text-[#a33900]">
                    Rp {Number(ord.totalPrice).toLocaleString('id-ID')}
                  </strong>
                </p>
                <p className="text-[11px] text-[#5a4138]">
                  <strong>Alamat:</strong> {ord.customerAddress}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDetailOrder(ord)}
                className="px-5 py-3 rounded-xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-2 shrink-0"
              >
                <span className="material-symbols-outlined text-base">add_a_photo</span>
                <span>Detail & Pesanan Sampai/Unggah Bukti</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Pesanan Menunggu Konfirmasi Pembeli */}
      {pesananMenungguPembeli.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#111c2d] flex items-center gap-2">
              <span className="material-symbols-outlined text-[#3730a3]">fact_check</span>
              <span>Menunggu Konfirmasi Pembeli ({pesananMenungguPembeli.length})</span>
            </h2>
          </div>

          {pesananMenungguPembeli.map((ord) => (
            <div
              key={ord.idPesanan}
              className="bg-white rounded-3xl p-5 border border-[#c7d2fe] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                {ord.podImageUrl && (
                  <img
                    src={ord.podImageUrl}
                    alt="Bukti Pengantaran"
                    className="w-14 h-14 rounded-2xl object-cover border border-[#c7d2fe] shrink-0"
                  />
                )}
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#e0e7ff] text-[#3730a3] text-[11px] font-bold">
                      Menunggu Konfirmasi Pembeli
                    </span>
                  </div>
                  <p className="text-xs text-[#5a4138]">
                    {ord.customerName} • Bukti foto pengantaran telah diunggah ke pembeli.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDetailOrder(ord)}
                className="px-4 py-2.5 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#111c2d] text-xs font-bold shrink-0"
              >
                Lihat Detail Pesanan
              </button>
            </div>
          ))}
        </div>
      )}

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-3xl p-5 border border-[#dee8ff] shadow-2xs space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Total Omzet Pesanan
          </span>
          <span className="text-2xl font-black text-[#111c2d]">
            Rp {totalOmzet.toLocaleString('id-ID')}
          </span>
          <span className="text-[11px] text-[#006c49] font-bold block">
            Tersinkronisasi langsung dari database
          </span>
        </div>

        <button type="button"
          onClick={onNavigateToOrders}
          className="text-left w-full cursor-pointer bg-white rounded-3xl p-5 border border-[#dee8ff] hover:border-[#825100] shadow-2xs space-y-2 transition-all"
        >
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Antrean Pesanan Aktif
          </span>
          <span className="text-2xl font-black text-[#825100]">
            {pesananMenunggu.length + pesananDimasak.length + pesananDiantar.length + pesananMenungguPembeli.length} Pesanan
          </span>
          <span className="text-[11px] text-[#5a4138] block">
            {pesananMenunggu.length} Baru, {pesananDimasak.length} Disiapkan, {pesananDiantar.length} Diantar, {pesananMenungguPembeli.length} Menunggu Pembeli
          </span>
        </button>

        <div className="bg-white rounded-3xl p-5 border border-[#dee8ff] shadow-2xs space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Ketersediaan Menu
          </span>
          <span className="text-2xl font-black text-[#111c2d]">
            {availableMenu} / {totalMenu}
          </span>
          <span className="text-[11px] text-[#006c49] font-bold block">
            {totalMenu - availableMenu} menu stok habis
          </span>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-[#dee8ff] shadow-2xs space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Rating Resto
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-2xl font-black text-amber-500">★ {statistik?.rataRataRating ?? '—'}</span>
          </div>
          <span className="text-[11px] text-[#006c49] font-bold block">
            {statistik ? `${statistik.totalUlasan} ulasan` : 'Rating belum tersedia'}
          </span>
        </div>
      </div>

      {/* Quick Navigation Panels */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <button type="button"
          onClick={onNavigateToMenu}
          className="text-left w-full cursor-pointer bg-white hover:bg-[#f9f9ff] rounded-3xl p-6 border border-[#dee8ff] hover:border-[#825100] transition-all shadow-sm space-y-3 group"
        >
          <span className="w-12 h-12 rounded-2xl bg-[#ffddb8] text-[#825100] flex items-center justify-center font-bold group-hover:scale-105 transition-transform">
            <span className="material-symbols-outlined text-2xl">restaurant_menu</span>
          </span>
          <span className="block text-base font-extrabold text-[#111c2d]">Kelola Menu & Stok</span>
          <span className="block text-xs text-[#5a4138] leading-relaxed">
            Tambah hidangan baru dan sesuaikan ketersediaan porsi harian resto.
          </span>
          <span className="text-xs font-bold text-[#825100] flex items-center gap-1 group-hover:gap-2 transition-all">
            <span>Buka Kelola Menu</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </span>
        </button>

        <button type="button"
          onClick={onNavigateToVoucher}
          className="text-left w-full cursor-pointer bg-white hover:bg-[#f9f9ff] rounded-3xl p-6 border border-[#dee8ff] hover:border-[#825100] transition-all shadow-sm space-y-3 group"
        >
          <span className="w-12 h-12 rounded-2xl bg-[#ffdbce] text-[#a33900] flex items-center justify-center font-bold group-hover:scale-105 transition-transform">
            <span className="material-symbols-outlined text-2xl">loyalty</span>
          </span>
          <span className="block text-base font-extrabold text-[#111c2d]">Kelola Voucher Promo</span>
          <span className="block text-xs text-[#5a4138] leading-relaxed">
            Terbitkan kode kupon diskon dan potongan ongkir untuk menarik pelanggan baru.
          </span>
          <span className="text-xs font-bold text-[#a33900] flex items-center gap-1 group-hover:gap-2 transition-all">
            <span>Buka Kelola Voucher</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </span>
        </button>

        <button type="button"
          onClick={onNavigateToReport}
          className="text-left w-full cursor-pointer bg-white hover:bg-[#f9f9ff] rounded-3xl p-6 border border-[#dee8ff] hover:border-[#825100] transition-all shadow-sm space-y-3 group"
        >
          <span className="w-12 h-12 rounded-2xl bg-[#6ffbbe]/30 text-[#006c49] flex items-center justify-center font-bold group-hover:scale-105 transition-transform">
            <span className="material-symbols-outlined text-2xl">monitoring</span>
          </span>
          <span className="block text-base font-extrabold text-[#111c2d]">Laporan Penjualan</span>
          <span className="block text-xs text-[#5a4138] leading-relaxed">
            Lihat grafik rekapitulasi omzet, tren hidangan terlaris, dan rincian transaksi harian.
          </span>
          <span className="text-xs font-bold text-[#006c49] flex items-center gap-1 group-hover:gap-2 transition-all">
            <span>Lihat Laporan Omzet</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </span>
        </button>
      </div>
    </div>
  );
};

export { HalamanDashboardPenjual };
export default HalamanDashboardPenjual;
