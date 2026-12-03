import React, { useState } from 'react';
import {
  PenjualOrderItem,
  FormBuktiPengantaranInfo,
  requestFormBukti,
  perbaruiStatusPesananTracking,
} from '../services/apiClient';
import HalamanFormBuktiPengantaran from './halaman_form_bukti_pengantaran';

/**
 * Boundary Object: halaman_detail_pesanan
 *
 * Diagram Sequence Unggah Bukti Pengantaran:
 * - Penjual -> halaman_detail_pesanan: Membuka detail pesanan (sedang diantar) dan menekan tombol "Pesanan Sampai/Unggah Bukti"
 * - halaman_detail_pesanan -> form_bukti_pengantaran_controller: requestFormBukti(idPesanan)
 * - form_bukti_pengantaran_controller -> halaman_form_bukti_pengantaran: menampilkan halaman form bukti pengantaran
 */
export interface HalamanDetailPesananProps {
  order: PenjualOrderItem;
  onOrderUpdated: () => Promise<void> | void;
  onBack: () => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
}

const HalamanDetailPesanan: React.FC<HalamanDetailPesananProps> = ({
  order,
  onOrderUpdated,
  onBack,
  showToast,
}) => {
  const [formBuktiInfo, setFormBuktiInfo] = useState<FormBuktiPengantaranInfo | null>(null);
  const [loadingForm, setLoadingForm] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const statusLower = String(order.statusPesanan || '').toLowerCase();
  const isSedangDisiapkan =
    statusLower.includes('siap') || statusLower.includes('terima');
  const isSedangDiantar = statusLower.includes('antar');
  const isMenungguPembeli = statusLower === 'menunggu konfirmasi pembeli';
  const isSelesai = statusLower.includes('selesai');
  const isBatal = statusLower.includes('batal');

  const handleUbahKeSedangDiantar = async () => {
    setUpdatingStatus(true);
    try {
      const res = await perbaruiStatusPesananTracking(order.idPesanan, 'Sedang Diantar');
      showToast(
        'Status Diperbarui: Sedang Diantar',
        res.message || `Pesanan #${order.orderNumber} kini berstatus "Sedang Diantar".`
      );
      await onOrderUpdated();
      onBack();
    } catch (err) {
      showToast(
        'Gagal Memperbarui Status',
        err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.',
        true
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Langkah 1-3 Main Flow:
  // Menekan tombol "Pesanan Sampai/Unggah Bukti" -> requestFormBukti(idPesanan)
  const handleTekanPesananSampai = async () => {
    setLoadingForm(true);
    try {
      const res = await requestFormBukti(order.idPesanan);
      setFormBuktiInfo(res.data);
    } catch (err) {
      showToast(
        'Gagal Membuka Form Bukti',
        err instanceof Error ? err.message : 'Tidak dapat memuat form bukti pengantaran.',
        true
      );
    } finally {
      setLoadingForm(false);
    }
  };

  const handleSuccessUploadBukti = async () => {
    setFormBuktiInfo(null);
    await onOrderUpdated();
    onBack();
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Header Detail Pesanan */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#dee8ff] shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl text-[#5a4138] hover:bg-[#f0f3ff] border border-[#dee8ff]"
            title="Kembali"
          >
            <span className="material-symbols-outlined text-xl">arrow_back</span>
          </button>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-[#111c2d]">
              Detail Pesanan #{order.orderNumber}
            </h2>
            <p className="text-xs text-[#5a4138]">
              Waktu Pesan: {order.orderTime} • Pembayaran: <strong>{order.paymentType}</strong>
            </p>
          </div>
        </div>

        <span
          className={`px-3 py-1 rounded-full text-xs font-extrabold ${
            isBatal
              ? 'bg-[#ffdad6] text-[#ba1a1a]'
              : isSelesai
              ? 'bg-[#6ffbbe]/60 text-[#004d33]'
              : isMenungguPembeli
              ? 'bg-[#e0e7ff] text-[#3730a3]'
              : isSedangDiantar
              ? 'bg-[#6ffbbe] text-[#002113]'
              : 'bg-[#ffddb8] text-[#825100]'
          }`}
        >
          {order.statusPesanan}
        </span>
      </div>

      {/* Body Detail Pesanan */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#dee8ff] shadow-sm space-y-5">
        <div>
          <h3 className="text-xs font-bold text-[#111c2d] uppercase tracking-wider mb-2">
            Informasi Pembeli & Alamat Pengantaran
          </h3>
          <div className="p-4 bg-[#f9f9ff] rounded-2xl border border-[#dee8ff] space-y-1 text-xs">
            <p className="font-bold text-[#111c2d]">
              {order.customerName} ({order.customerPhone})
            </p>
            <p className="text-[#5a4138]">{order.customerAddress}</p>
            {order.catatan && (
              <p className="text-[#a33900] font-semibold italic mt-1">
                Catatan Pembeli: "{order.catatan}"
              </p>
            )}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-bold text-[#111c2d] uppercase tracking-wider mb-2">
            Rincian Menu Dipesan
          </h3>
          <div className="divide-y divide-[#f0f3ff] bg-[#f9f9ff] px-4 rounded-2xl border border-[#dee8ff]">
            {order.items.map((it, idx) => (
              <div key={idx} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <span className="font-extrabold text-[#111c2d] text-sm">
                    {it.qty}x {it.name}
                  </span>
                  {it.modifier && (
                    <span className="text-[11px] text-[#a33900] block italic mt-0.5">
                      Varian: {it.modifier}
                    </span>
                  )}
                </div>
                <span className="font-black text-[#111c2d]">
                  Rp {Number(it.subtotal).toLocaleString('id-ID')}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Foto Bukti Pengantaran Tersimpan (Entity bukti_pengantaran) */}
        {order.podImageUrl && (
          <div className="p-4 rounded-2xl bg-[#ecfdf5] border border-[#6ee7b7] flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <img
              src={order.podImageUrl}
              alt="Bukti Pengantaran Tersimpan"
              className="w-24 h-24 rounded-2xl object-cover border border-[#6ee7b7] shrink-0"
            />
            <div className="text-xs space-y-1">
              <p className="font-extrabold text-[#004d33] flex items-center gap-1">
                <span className="material-symbols-outlined text-base">verified</span>
                <span>Bukti Pengantaran Tersimpan</span>
              </p>
              {order.catatanPengantaran && (
                <p className="text-[#065f46]">Catatan: {order.catatanPengantaran}</p>
              )}
              <p className="text-[11px] text-[#047857]">
                Status saat ini: <strong>{order.statusPesanan}</strong>
              </p>
            </div>
          </div>
        )}

        {/* Footer Total & Aksi Penjual */}
        <div className="pt-4 border-t border-[#dee8ff] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs text-[#5a4138] block">Total Tagihan Pesanan:</span>
            <span className="text-xl font-black text-[#825100]">
              Rp {Number(order.totalPrice).toLocaleString('id-ID')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff]"
            >
              Tutup Detail
            </button>

            {isSedangDisiapkan && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={handleUbahKeSedangDiantar}
                className="px-5 py-3 rounded-2xl bg-[#a33900] hover:bg-[#cc4900] text-white text-xs font-bold shadow-md transition-all flex items-center gap-2 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-base">moped</span>
                <span>{updatingStatus ? 'Memperbarui...' : 'Ubah ke Sedang Diantar'}</span>
              </button>
            )}

            {(isSedangDiantar || isMenungguPembeli) && (
              <button
                type="button"
                disabled={loadingForm}
                onClick={handleTekanPesananSampai}
                className="px-5 py-3 rounded-2xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-md transition-all flex items-center gap-2 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-base">add_a_photo</span>
                <span>
                  {loadingForm
                    ? 'Membuka Form...'
                    : isMenungguPembeli
                    ? 'Perbarui Foto Bukti Pengantaran'
                    : 'Pesanan Sampai/Unggah Bukti'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Modal Boundary: halaman_form_bukti_pengantaran */}
      {formBuktiInfo && (
        <div className="fixed inset-0 z-50 bg-[#111c2d]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <HalamanFormBuktiPengantaran
            idPesanan={formBuktiInfo.idPesanan}
            orderNumber={formBuktiInfo.orderNumber}
            existingPhotoUrl={formBuktiInfo.existingBukti?.pathFile}
            existingCatatan={formBuktiInfo.existingBukti?.catatanPengantaran}
            allowedFormats={formBuktiInfo.allowedFormats}
            maxFileSizeMb={formBuktiInfo.maxFileSizeMb}
            onSaveProof={handleSuccessUploadBukti}
            onCancel={() => setFormBuktiInfo(null)}
            showToast={showToast}
          />
        </div>
      )}
    </div>
  );
};

export default HalamanDetailPesanan;
