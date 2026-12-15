import React, { useCallback, useEffect, useState } from 'react';
import {
  getDetailVoucherPenjual,
  getVoucherPenjual,
  aturStatusVoucherPenjual,
  hapusVoucherPenjual,
  perbaruiVoucherPenjual,
  tambahVoucherPenjual,
  VoucherKelola,
  VoucherKelolaPayload,
} from '../services/apiClient';
import FormulirVoucherKelola from './formulir_voucher_kelola';
import PopupKonfirmasiHapus from './pop_up_konfirmasi_hapus';

interface HalamanKelolaVoucherProps {
  showToast: (title: string, message: string, isError?: boolean) => void;
}

const formatTanggal = (tanggal: string) =>
  new Date(tanggal).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const HalamanKelolaVoucher: React.FC<HalamanKelolaVoucherProps> = ({ showToast }) => {
  const [vouchers, setVouchers] = useState<VoucherKelola[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<VoucherKelola | null>(null);
  const [voucherToDelete, setVoucherToDelete] = useState<VoucherKelola | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<number | null>(null);
  const [loadingStatusId, setLoadingStatusId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const muatVoucher = useCallback(async () => {
    const response = await getVoucherPenjual();
    if (!Array.isArray(response.data)) {
      throw new Error('Format daftar voucher dari server tidak valid.');
    }
    setVouchers(response.data);
  }, []);

  useEffect(() => {
    let masihTerpasang = true;
    getVoucherPenjual()
      .then((response) => {
        if (!Array.isArray(response.data)) {
          throw new Error('Format daftar voucher dari server tidak valid.');
        }
        if (masihTerpasang) setVouchers(response.data);
      })
      .catch((error: unknown) => {
        if (masihTerpasang) {
          showToast(
            'Gagal Memuat Voucher',
            error instanceof Error ? error.message : 'Terjadi kesalahan saat memuat voucher.',
            true
          );
        }
      })
      .finally(() => {
        if (masihTerpasang) setIsLoading(false);
      });

    return () => {
      masihTerpasang = false;
    };
  }, []);

  const handleSaveVoucher = async (payload: VoucherKelolaPayload) => {
    if (editingVoucher) {
      await perbaruiVoucherPenjual(editingVoucher.idVoucher, payload);
      showToast('Voucher Diperbarui', 'Perubahan voucher berhasil disimpan.');
    } else {
      await tambahVoucherPenjual(payload);
      showToast('Voucher Ditambahkan', 'Voucher berhasil ditambahkan dan dapat digunakan pembeli.');
    }
    setShowFormModal(false);
    setEditingVoucher(null);
    try {
      await muatVoucher();
    } catch (error) {
      showToast(
        'Daftar Belum Diperbarui',
        error instanceof Error ? error.message : 'Voucher tersimpan, tetapi daftar gagal dimuat ulang.',
        true
      );
    }
  };

  const handleEditVoucher = async (idVoucher: number) => {
    setLoadingEditId(idVoucher);
    try {
      const response = await getDetailVoucherPenjual(idVoucher);
      if (Array.isArray(response.data)) {
        throw new Error('Format detail voucher dari server tidak valid.');
      }
      setEditingVoucher(response.data);
      setShowFormModal(true);
    } catch (error) {
      showToast(
        'Gagal Memuat Voucher',
        error instanceof Error ? error.message : 'Tidak dapat memuat detail voucher.',
        true
      );
    } finally {
      setLoadingEditId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!voucherToDelete || isDeleting) return;
    setIsDeleting(true);
    let berhasilDihapus = false;
    try {
      await hapusVoucherPenjual(voucherToDelete.idVoucher);
      berhasilDihapus = true;
      setVouchers((sebelumnya) =>
        sebelumnya.map((voucher) =>
          voucher.idVoucher === voucherToDelete.idVoucher
            ? { ...voucher, statusAktif: false, statusVoucher: 'Nonaktif' }
            : voucher
        )
      );
      showToast('Voucher Dihapus', 'Voucher berhasil dihapus dan tidak dapat digunakan pembeli.');
      setVoucherToDelete(null);
    } catch (error) {
      showToast(
        'Gagal Menghapus Voucher',
        error instanceof Error ? error.message : 'Terjadi kesalahan saat menghapus voucher.',
        true
      );
    } finally {
      setIsDeleting(false);
    }
    if (!berhasilDihapus) return;
    try {
      await muatVoucher();
    } catch (error) {
      showToast(
        'Daftar Belum Diperbarui',
        error instanceof Error ? error.message : 'Voucher terhapus, tetapi daftar gagal dimuat ulang.',
        true
      );
    }
  };

  const handleToggleStatusVoucher = async (voucher: VoucherKelola) => {
    if (loadingStatusId !== null || isDeleting) return;
    const statusAktif = !voucher.statusAktif;
    setLoadingStatusId(voucher.idVoucher);
    try {
      await aturStatusVoucherPenjual(voucher.idVoucher, statusAktif);
      setVouchers((sebelumnya) =>
        sebelumnya.map((item) =>
          item.idVoucher === voucher.idVoucher
            ? { ...item, statusAktif, statusVoucher: statusAktif ? 'Aktif' : 'Nonaktif' }
            : item
        )
      );
      showToast(
        statusAktif ? 'Voucher Diaktifkan' : 'Voucher Dinonaktifkan',
        statusAktif
          ? 'Voucher dapat digunakan pembeli.'
          : 'Voucher tidak dapat digunakan pembeli.'
      );
      try {
        await muatVoucher();
      } catch (error) {
        showToast(
          'Daftar Belum Diperbarui',
          error instanceof Error ? error.message : 'Status voucher berubah, tetapi daftar gagal dimuat ulang.',
          true
        );
      }
    } catch (error) {
      showToast(
        'Gagal Mengubah Status Voucher',
        error instanceof Error ? error.message : 'Terjadi kesalahan saat mengubah status voucher.',
        true
      );
    } finally {
      setLoadingStatusId(null);
    }
  };

  const jumlahAktif = vouchers.filter((voucher) => voucher.statusVoucher === 'Aktif').length;
  const jumlahNonaktif = vouchers.length - jumlahAktif;
  const sisaKuota = vouchers.reduce(
    (total, voucher) => total + (voucher.statusAktif ? Number(voucher.kuota) : 0),
    0
  );

  return (
    <div className="w-full space-y-6">
      <div className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <span className="material-symbols-outlined text-[#825100] text-2xl">loyalty</span>
            <h1 className="text-xl font-black text-[#111c2d]">Kelola Voucher & Promo Resto</h1>
          </div>
          <p className="text-xs text-[#5a4138]">
            Buat dan kelola voucher yang dapat digunakan pembeli di toko Anda.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingVoucher(null);
            setShowFormModal(true);
          }}
          className="px-5 py-3 rounded-2xl bg-[#825100] hover:bg-[#a36700] text-white text-xs font-bold shadow-md transition-all flex items-center gap-2 shrink-0 active:scale-95"
        >
          <span className="material-symbols-outlined text-base">add_circle</span>
          <span>Tambah Voucher</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-[#dee8ff] shadow-2xs">
          <span className="text-[11px] text-[#5a4138] block font-semibold">Voucher Aktif</span>
          <span className="text-xl font-black text-[#006c49]">{jumlahAktif}</span>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-[#dee8ff] shadow-2xs">
          <span className="text-[11px] text-[#5a4138] block font-semibold">Habis / Kedaluwarsa / Nonaktif</span>
          <span className="text-xl font-black text-[#825100]">{jumlahNonaktif}</span>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-[#dee8ff] shadow-2xs">
          <span className="text-[11px] text-[#5a4138] block font-semibold">Total Sisa Kuota Aktif</span>
          <span className="text-xl font-black text-[#a33900]">{sisaKuota}</span>
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-3xl border border-[#dee8ff] bg-white p-10 text-center text-sm text-[#5a4138]">
          Memuat voucher toko...
        </div>
      ) : vouchers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#cfdaf2] bg-white p-10 text-center">
          <span className="material-symbols-outlined text-4xl text-[#825100]">confirmation_number</span>
          <h2 className="mt-2 text-base font-bold text-[#111c2d]">Belum ada voucher</h2>
          <p className="mt-1 text-xs text-[#5a4138]">Tambahkan voucher pertama untuk toko Anda.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {vouchers.map((voucher) => {
            const aktif = voucher.statusVoucher === 'Aktif';
            const nominal =
              voucher.jenisDiskon === 'Persentase'
                ? `${Number(voucher.nilaiDiskon)}%`
                : `Rp ${Number(voucher.nilaiDiskon).toLocaleString('id-ID')}`;
            const minimalBelanja = Number(voucher.minimalBelanja);
            const minimalBelanjaValid =
              Number.isSafeInteger(minimalBelanja) && minimalBelanja >= 0;
            return (
              <article
                key={voucher.idVoucher}
                className={`rounded-3xl bg-white border p-5 flex flex-col justify-between shadow-sm ${
                  aktif ? 'border-[#dee8ff]' : 'border-[#cfdaf2] bg-gray-50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3 gap-2">
                    <span className="px-3 py-1 rounded-full bg-[#ffdbce] text-[#a33900] font-mono font-black text-xs tracking-wider">
                      {voucher.kodeVoucher}
                    </span>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                      aktif ? 'bg-[#6ffbbe]/30 text-[#004d33]' : 'bg-gray-200 text-gray-600'
                    }`}>
                      {voucher.statusVoucher}
                    </span>
                  </div>
                  <div className="space-y-2 rounded-xl border border-[#dee8ff]/60 bg-[#f9f9ff] p-3 text-xs text-[#5a4138]">
                    <div className="flex justify-between gap-2">
                      <span>Jenis diskon</span>
                      <span className="font-bold text-[#111c2d]">
                        {voucher.jenisDiskon === 'Persentase' ? 'Persentase' : 'Nominal'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Nilai diskon</span>
                      <span className="font-bold text-[#825100]">{nominal}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Minimal belanja</span>
                      <span className="font-bold text-[#111c2d]">
                        {minimalBelanjaValid
                          ? `Rp ${minimalBelanja.toLocaleString('id-ID')}`
                          : 'Belum tersedia'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Sisa kuota</span>
                      <span className="font-bold text-[#111c2d]">{voucher.kuota}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Berakhir</span>
                      <span className="text-right font-medium text-[#111c2d]">
                        {formatTanggal(voucher.tanggalBerakhir)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#f0f3ff] pt-3">
                  <button
                    type="button"
                    onClick={() => void handleToggleStatusVoucher(voucher)}
                    disabled={loadingStatusId !== null || isDeleting}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50 ${
                      voucher.statusAktif
                        ? 'border-[#ffb4ab] text-[#ba1a1a] hover:bg-[#ffdad6]'
                        : 'border-[#79d8ad] text-[#006c49] hover:bg-[#d8f8e9]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-base">
                      {loadingStatusId === voucher.idVoucher
                        ? 'hourglass_top'
                        : voucher.statusAktif
                          ? 'pause_circle'
                          : 'play_circle'}
                    </span>
                    {loadingStatusId === voucher.idVoucher
                      ? 'Memproses...'
                      : voucher.statusAktif
                        ? 'Nonaktifkan'
                        : 'Aktifkan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleEditVoucher(voucher.idVoucher)}
                    disabled={loadingEditId !== null || loadingStatusId !== null || isDeleting}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#dee8ff] px-3 py-2 text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-base">edit</span>
                    {loadingEditId === voucher.idVoucher ? 'Memuat...' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoucherToDelete(voucher)}
                    disabled={!voucher.statusAktif || isDeleting || loadingStatusId !== null}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#ffb4ab] px-3 py-2 text-xs font-bold text-[#ba1a1a] hover:bg-[#ffdad6] disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-base">delete</span>
                    Hapus
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-[#111c2d]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative my-auto bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl border border-[#dee8ff]">
            <FormulirVoucherKelola
              initialVoucher={editingVoucher}
              onSave={handleSaveVoucher}
              onCancel={() => {
                setShowFormModal(false);
                setEditingVoucher(null);
              }}
            />
          </div>
        </div>
      )}

      <PopupKonfirmasiHapus
        isOpen={Boolean(voucherToDelete)}
        title={voucherToDelete?.kodeVoucher || ''}
        itemType="voucher"
        isLoading={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isDeleting) setVoucherToDelete(null);
        }}
      />
    </div>
  );
};

export { HalamanKelolaVoucher };
export default HalamanKelolaVoucher;
