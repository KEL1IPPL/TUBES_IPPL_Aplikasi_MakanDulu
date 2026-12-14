import React, { useState, useEffect, useCallback } from 'react';
import { UserProfile } from '../types';
import {
  getPesananPenjual,
  konfirmasiPesananPenjual,
  tolakPesananPenjual,
  perbaruiStatusPesananTracking,
  simulasiWaktuHabis,
  PenjualOrderItem,
} from '../services/apiClient';
import HalamanDetailPesanan from './halaman_detail_pesanan';

interface PesananPenjualProps {
  showToast: (title: string, message: string, isError?: boolean) => void;
  onNavigateToDashboard?: () => void;
  userProfile?: UserProfile | null;
}

const mapStatusUi = (
  statusDb: string
): 'menunggu_pembayaran' | 'menunggu' | 'dimasak' | 'siap_diantar' | 'menunggu_pembeli' | 'selesai' | 'auto_batal_10mnt' => {
  const s = String(statusDb || '').toLowerCase();
  if (s.includes('batal')) return 'auto_batal_10mnt';
  if (s.includes('selesai')) return 'selesai';
  if (s.includes('menunggu pembayaran')) return 'menunggu_pembayaran';
  if (s.includes('menunggu konfirmasi pembeli')) return 'menunggu_pembeli';
  if (s.includes('antar')) return 'siap_diantar';
  if (s.includes('sedang disiapkan') || s.includes('diterima') || s.includes('disiapkan')) {
    return 'dimasak';
  }
  return 'menunggu';
};

const PesananPenjual: React.FC<PesananPenjualProps> = ({
  showToast,
  onNavigateToDashboard,
  userProfile,
}) => {
  const [activeFilter, setActiveFilter] = useState<
    'semua' | 'pembayaran' | 'menunggu' | 'dimasak' | 'siap' | 'batal'
  >('semua');
  const [orders, setOrders] = useState<PenjualOrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [selectedDetailOrder, setSelectedDetailOrder] = useState<PenjualOrderItem | null>(null);

  const muatPesanan = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const res = await getPesananPenjual(userProfile?.id);
      if (res.success && Array.isArray(res.data)) {
        setOrders(res.data);
      }
    } catch (err) {
      if (isInitial) {
        console.warn('[HalamanPesananPenjual] Gagal memuat pesanan:', err);
      }
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [userProfile?.id]);

  // Muat daftar pesanan sekali saat halaman dibuka / di-refresh
  useEffect(() => {
    muatPesanan(true);
  }, [muatPesanan]);

  useEffect(() => {
    const refresh = setInterval(() => muatPesanan(false), 30000);
    return () => clearInterval(refresh);
  }, [muatPesanan]);

  // Keep the payment and seller-confirmation countdowns aligned with their server deadlines.
  useEffect(() => {
    const timer = setInterval(() => {
      setOrders((prev) =>
        prev.map((order) => {
          if (mapStatusUi(order.statusPesanan) === 'menunggu_pembayaran') {
            const paymentRemainingSeconds = order.paymentExpiresAt
              ? Math.max(0, Math.ceil((new Date(order.paymentExpiresAt).getTime() - Date.now()) / 1000))
              : null;
            return { ...order, paymentRemainingSeconds };
          }
          if (mapStatusUi(order.statusPesanan) === 'menunggu') {
            const nextSecs = order.batasKonfirmasiAt
              ? Math.max(0, Math.floor((new Date(order.batasKonfirmasiAt).getTime() - Date.now()) / 1000))
              : Math.max(0, order.remainingSeconds - 1);

            return { ...order, remainingSeconds: nextSecs };
          }
          return order;
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  /**
   * Main Flow Sequence Diagram:
   * Penjual -> halaman_dashboard_penjual: Memeriksa rincian pesanan dan menekan tombol "Terima Pesanan"
   * -> pesanan_controller: konfirmasi_pesanan(idPesanan)
   * -> Pesanan: Mengubah status pesanan menjadi "Sedang Disiapkan"
   * -> timer_controller: stop_timer(idPesanan)
   * -> layanan_notifikasi: Kirim notifikasi pembaruan status pesanan
   */
  const handleConfirmOrder = async (ord: PenjualOrderItem) => {
    setProcessingId(ord.idPesanan);
    try {
      const res = await konfirmasiPesananPenjual(ord.idPesanan);
      showToast(
        'Pesanan Diterima!',
        res.message || `Pesanan #${ord.orderNumber} kini berstatus "Sedang Disiapkan" & timer dihentikan.`
      );
      await muatPesanan(false);
    } catch (err) {
      showToast(
        'Gagal Konfirmasi Pesanan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat mengonfirmasi pesanan.',
        true
      );
      await muatPesanan(false);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectOrder = async (ord: PenjualOrderItem) => {
    if (!window.confirm(`Tolak pesanan #${ord.orderNumber}? Kuota voucher akan dipulihkan jika pesanan memakainya.`)) {
      return;
    }

    setProcessingId(ord.idPesanan);
    try {
      const res = await tolakPesananPenjual(ord.idPesanan);
      showToast('Pesanan Ditolak', res.message || `Pesanan #${ord.orderNumber} telah dibatalkan.`);
      await muatPesanan(false);
    } catch (err) {
      showToast(
        'Gagal Menolak Pesanan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menolak pesanan.',
        true
      );
      await muatPesanan(false);
    } finally {
      setProcessingId(null);
    }
  };

  const handleReadyForCourier = async (ord: PenjualOrderItem) => {
    setProcessingId(ord.idPesanan);
    try {
      const res = await perbaruiStatusPesananTracking(ord.idPesanan, 'Sedang Diantar');
      showToast(
        'Status Diperbarui: Sedang Diantar',
        res.message || 'Status diubah ke Sedang Diantar & notifikasi dikirim ke pembeli.'
      );
      await muatPesanan(false);
    } catch (err) {
      showToast(
        'Gagal Memperbarui Status',
        err instanceof Error ? err.message : 'Terjadi kesalahan.',
        true
      );
    } finally {
      setProcessingId(null);
    }
  };

  /**
   * Alternative Flow #1 Auto Cancel:
   * Simulasi timer_controller mengirim sinyal "Waktu habis" -> pesanan_controller -> "Dibatalkan Otomatis"
   */
  const simulateAutoCancelTimer = async (ord: PenjualOrderItem) => {
    setProcessingId(ord.idPesanan);
    try {
      await simulasiWaktuHabis(ord.idPesanan);
      showToast(
        'Dibatalkan Otomatis (Waktu Habis)',
        `Pesanan #${ord.orderNumber} dibatalkan otomatis & notifikasi dikirim ke pembeli serta penjual.`,
        true
      );
      await muatPesanan(false);
    } catch (err) {
      showToast(
        'Simulasi Gagal',
        err instanceof Error ? err.message : 'Gagal menjalankan simulasi waktu habis.',
        true
      );
    } finally {
      setProcessingId(null);
    }
  };

  const filteredOrders = orders.filter((ord) => {
    const uiStatus = mapStatusUi(ord.statusPesanan);
    if (activeFilter === 'pembayaran') return uiStatus === 'menunggu_pembayaran';
    if (activeFilter === 'menunggu') return uiStatus === 'menunggu';
    if (activeFilter === 'dimasak') return uiStatus === 'dimasak';
    if (activeFilter === 'siap') return ['siap_diantar', 'menunggu_pembeli', 'selesai'].includes(uiStatus);
    if (activeFilter === 'batal') return uiStatus === 'auto_batal_10mnt';
    return true;
  });

  const countMenungguPembayaran = orders.filter(
    (o) => mapStatusUi(o.statusPesanan) === 'menunggu_pembayaran'
  ).length;
  const countMenunggu = orders.filter((o) => mapStatusUi(o.statusPesanan) === 'menunggu').length;
  const countDimasak = orders.filter((o) => mapStatusUi(o.statusPesanan) === 'dimasak').length;
  const countSiap = orders.filter((o) =>
    ['siap_diantar', 'menunggu_pembeli', 'selesai'].includes(mapStatusUi(o.statusPesanan))
  ).length;
  const countBatal = orders.filter((o) => mapStatusUi(o.statusPesanan) === 'auto_batal_10mnt').length;

  // Boundary halaman_detail_pesanan saat Penjual membuka detail pesanan
  if (selectedDetailOrder) {
    const freshOrder =
      orders.find((o) => o.idPesanan === selectedDetailOrder.idPesanan) || selectedDetailOrder;
    return (
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-8">
        <HalamanDetailPesanan
          order={freshOrder}
          onOrderUpdated={async () => {
            await muatPesanan(false);
          }}
          onBack={() => setSelectedDetailOrder(null)}
          showToast={showToast}
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-[#dee8ff] gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#111c2d] tracking-tight">
            Pesanan Masuk {userProfile?.storeName || 'Resto'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5a4138] mt-1">
            Pesanan yang belum dibayar tampil terpisah. Tombol <strong>"Terima Pesanan"</strong> baru tersedia setelah pembayaran berhasil diverifikasi.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={() => muatPesanan(false)}
            className="px-3.5 py-2.5 bg-white hover:bg-[#f0f3ff] text-[#111c2d] border border-[#dee8ff] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-sm">refresh</span>
            <span>Muat Ulang</span>
          </button>
          {onNavigateToDashboard && (
            <button
              type="button"
              onClick={onNavigateToDashboard}
              className="px-4 py-2.5 bg-[#825100] hover:bg-[#a36700] text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-xs"
            >
              <span className="material-symbols-outlined text-sm">monitoring</span>
              <span>Dashboard Merchant</span>
            </button>
          )}
        </div>
      </div>

      {/* Rules Notice Banner */}
      <div className="my-5 p-4 rounded-2xl bg-[#ffddb8]/40 border border-[#ffb95f] flex items-start gap-3">
        <span className="material-symbols-outlined text-[#825100] text-xl mt-0.5 shrink-0">
          info
        </span>
        <div className="text-xs text-[#5a4138] leading-relaxed">
          <strong className="text-[#111c2d]">Catatan:</strong> Terima pesanan untuk memulai proses atau tolak jika pesanan tidak dapat dipenuhi. Jika tidak ada tindakan selama 10 menit, sistem membatalkan pesanan secara otomatis.
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto my-4 pb-1">
        {[
          { id: 'semua', label: `Semua Pesanan (${orders.length})` },
          { id: 'pembayaran', label: `Menunggu Pembayaran (${countMenungguPembayaran})` },
          { id: 'menunggu', label: `Perlu Konfirmasi (${countMenunggu})` },
          { id: 'dimasak', label: `Sedang Disiapkan (${countDimasak})` },
          { id: 'siap', label: `Diantar / Selesai (${countSiap})` },
          { id: 'batal', label: `Dibatalkan Otomatis (${countBatal})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveFilter(tab.id as any)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap border ${
              activeFilter === tab.id
                ? 'bg-[#825100] text-white border-[#825100] shadow-xs'
                : 'bg-white text-[#5a4138] border-[#dee8ff] hover:bg-[#f0f3ff]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Orders List */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-[#dee8ff] space-y-3">
          <span className="material-symbols-outlined text-4xl text-[#825100] animate-spin">progress_activity</span>
          <p className="text-xs font-bold text-[#5a4138]">Memuat antrean pesanan masuk dari database...</p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-[#dee8ff] space-y-3">
          <div className="w-16 h-16 rounded-3xl bg-[#f0f3ff] text-[#5a4138] flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-3xl">receipt_long</span>
          </div>
          <h3 className="text-base font-extrabold text-[#111c2d]">Belum Ada Pesanan pada Kategori Ini</h3>
          <p className="text-xs text-[#5a4138] max-w-md mx-auto">
            Pesanan COD maupun Non-COD yang sudah selesai dibayar oleh pembeli akan otomatis tampil di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredOrders.map((ord) => {
            const uiStatus = mapStatusUi(ord.statusPesanan);
            return (
              <div
                key={ord.id}
                className={`rounded-3xl p-6 border transition-all shadow-sm flex flex-col justify-between ${
                  uiStatus === 'auto_batal_10mnt'
                    ? 'bg-[#f0f3ff] border-[#dee8ff] opacity-80'
                    : 'bg-white border-[#dee8ff] hover:shadow-md'
                }`}
              >
                <div>
                  {/* Order Top Bar */}
                  <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff] gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-[#111c2d] bg-[#f0f3ff] px-2 py-0.5 rounded-lg border border-[#dee8ff]">
                        #{ord.orderNumber}
                      </span>
                      <span className="text-[11px] text-[#5a4138]">{ord.orderTime}</span>
                    </div>

                    {/* Status Badges */}
                    {uiStatus === 'menunggu' && (
                      <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-[11px] font-bold animate-pulse">
                        <span className="material-symbols-outlined text-xs">alarm</span>
                        <span>Sisa: {formatTimer(ord.remainingSeconds)}</span>
                      </div>
                    )}
                    {uiStatus === 'menunggu_pembayaran' && (
                      <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#fff7ed] text-[#9a3412] text-[11px] font-bold border border-[#fdba74]">
                        <span className="material-symbols-outlined text-xs">hourglass_top</span>
                        <span>
                          {ord.paymentRemainingSeconds === null || ord.paymentRemainingSeconds === undefined
                            ? 'Menunggu Pembayaran'
                            : `Menunggu Pembayaran • Sisa ${formatTimer(ord.paymentRemainingSeconds)}`}
                        </span>
                      </div>
                    )}
                    {uiStatus === 'dimasak' && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#ffddb8] text-[#825100] text-[11px] font-bold">
                        Sedang Disiapkan
                      </span>
                    )}
                    {uiStatus === 'siap_diantar' && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#6ffbbe] text-[#002113] text-[11px] font-bold">
                        Sedang Diantar
                      </span>
                    )}
                    {uiStatus === 'menunggu_pembeli' && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#e0e7ff] text-[#3730a3] text-[11px] font-bold">
                        Menunggu Konfirmasi Pembeli
                      </span>
                    )}
                    {uiStatus === 'selesai' && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#6ffbbe]/60 text-[#004d33] text-[11px] font-bold">
                        Pesanan Selesai
                      </span>
                    )}
                    {uiStatus === 'auto_batal_10mnt' && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-[11px] font-bold">
                        Dibatalkan Otomatis
                      </span>
                    )}
                  </div>

                  {/* Customer Info */}
                  <div className="py-3">
                    <span className="text-xs font-bold text-[#111c2d] block">{ord.customerName}</span>
                    <span className="text-[11px] text-[#5a4138] line-clamp-2 mt-0.5">{ord.customerAddress}</span>
                    {ord.catatan && (
                      <span className="block text-[11px] text-[#825100] font-semibold mt-1">
                        Catatan: "{ord.catatan}"
                      </span>
                    )}
                  </div>

                  {/* Ordered Menu Items */}
                  <div className="bg-[#f0f3ff] p-3 rounded-2xl border border-[#dee8ff] space-y-2">
                    {ord.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between items-start text-xs">
                        <div>
                          <span className="font-bold text-[#111c2d]">{it.qty}x {it.name}</span>
                          {it.modifier && (
                            <span className="block text-[11px] text-[#a33900]">{it.modifier}</span>
                          )}
                        </div>
                        <span className="font-semibold text-[#111c2d]">
                          Rp {(it.price * it.qty).toLocaleString('id-ID')}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Total & Payment */}
                  <div className="pt-3 flex justify-between items-center text-xs gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        ord.isCOD
                          ? 'bg-[#ffddb8] text-[#825100]'
                          : 'bg-[#6ffbbe]/40 text-[#004d33]'
                      }`}
                    >
                      {ord.paymentType}
                    </span>
                    <span className="text-sm font-extrabold text-[#a33900] shrink-0">
                      Rp {ord.totalPrice.toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="pt-4 mt-3 border-t border-[#f0f3ff]">
                  {uiStatus === 'menunggu_pembayaran' && (
                    <p className="text-center text-[11px] text-[#825100] font-semibold">
                      Tombol konfirmasi aktif setelah pembayaran berhasil.
                    </p>
                  )}
                  {uiStatus === 'menunggu' && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={processingId === ord.idPesanan}
                        onClick={() => handleConfirmOrder(ord)}
                        className="w-full py-3 rounded-xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-md transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-sm">check_circle</span>
                        <span>
                          {processingId === ord.idPesanan ? 'Mengonfirmasi...' : 'Terima Pesanan'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={processingId === ord.idPesanan}
                        onClick={() => handleRejectOrder(ord)}
                        className="w-full py-2.5 rounded-xl bg-[#ffdad6] hover:bg-[#ffb4ab] text-[#ba1a1a] text-xs font-bold transition-colors disabled:opacity-60"
                      >
                        {processingId === ord.idPesanan ? 'Memproses...' : 'Tolak Pesanan'}
                      </button>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-[#5a4138]">
                          Auto-batal jika 10 mnt habis
                        </span>
                        <button
                          type="button"
                          disabled={processingId === ord.idPesanan}
                          onClick={() => simulateAutoCancelTimer(ord)}
                          className="text-[10px] text-[#ba1a1a] font-bold hover:underline disabled:opacity-50"
                        >
                          Uji Simulasi Auto-Batal
                        </button>
                      </div>
                    </div>
                  )}

                  {uiStatus === 'dimasak' && (
                    <button
                      type="button"
                      disabled={processingId === ord.idPesanan}
                      onClick={() => handleReadyForCourier(ord)}
                      className="w-full py-2.5 rounded-xl bg-[#a33900] hover:bg-[#cc4900] text-white text-xs font-bold shadow-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-sm">moped</span>
                      <span>Ubah ke Sedang Diantar</span>
                    </button>
                  )}

                  {uiStatus === 'siap_diantar' && (
                    <button
                      type="button"
                      onClick={() => setSelectedDetailOrder(ord)}
                      className="w-full py-2.5 rounded-xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-sm">add_a_photo</span>
                      <span>Pesanan Sampai/Unggah Bukti</span>
                    </button>
                  )}

                  {uiStatus === 'menunggu_pembeli' && (
                    <div className="space-y-2">
                      {ord.podImageUrl && (
                        <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[#eef2ff] border border-[#c7d2fe]">
                          <img
                            src={ord.podImageUrl}
                            alt="Bukti Pengantaran"
                            className="w-10 h-10 rounded-lg object-cover shrink-0 border border-[#c7d2fe]"
                          />
                          <div className="text-[11px] text-[#3730a3] leading-tight">
                            <p className="font-bold">Menunggu Konfirmasi Pembeli</p>
                            <p className="text-[10px]">Bukti foto pengantaran tersimpan</p>
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDetailOrder(ord)}
                        className="w-full py-2 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#111c2d] text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-sm">visibility</span>
                        <span>Lihat Detail & Bukti</span>
                      </button>
                    </div>
                  )}

                  {uiStatus === 'selesai' && (
                    <div className="space-y-2">
                      <div className="w-full py-2.5 rounded-xl bg-[#6ffbbe]/20 text-[#004d33] text-xs font-bold text-center border border-[#6cf8bb]">
                        Pesanan telah diterima pembeli & selesai
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedDetailOrder(ord)}
                        className="w-full py-2 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#111c2d] text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-sm">receipt_long</span>
                        <span>Lihat Detail Pesanan</span>
                      </button>
                    </div>
                  )}

                  {uiStatus === 'auto_batal_10mnt' && (
                    <div className="w-full p-2.5 rounded-xl bg-[#ffdad6] text-[#ba1a1a] text-xs text-center border border-[#ffb4ab]">
                      <p className="font-bold">Dibatalkan Otomatis oleh Sistem</p>
                      <p className="text-[10px] mt-0.5">Batas 10 menit berakhir tanpa konfirmasi penjual.</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export { PesananPenjual };
export const HalamanPesananPenjual = PesananPenjual;
export default PesananPenjual;
