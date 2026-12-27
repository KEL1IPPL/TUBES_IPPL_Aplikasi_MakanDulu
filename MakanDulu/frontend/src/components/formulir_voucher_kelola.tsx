import React, { useState } from 'react';
import {
  VoucherKelola,
  VoucherKelolaPayload,
} from '../services/apiClient';

interface FormulirVoucherProps {
  initialVoucher?: VoucherKelola | null;
  onSave: (voucher: VoucherKelolaPayload) => Promise<void>;
  onCancel: () => void;
}

const tanggalDefault = () => {
  const tanggal = new Date();
  tanggal.setDate(tanggal.getDate() + 7);
  tanggal.setSeconds(0, 0);
  const offset = tanggal.getTimezoneOffset() * 60000;
  return new Date(tanggal.getTime() - offset).toISOString().slice(0, 16);
};

const FormulirVoucherKelola: React.FC<FormulirVoucherProps> = ({
  initialVoucher,
  onSave,
  onCancel,
}) => {
  const isEditing = Boolean(initialVoucher);
  const [code, setCode] = useState(initialVoucher?.kodeVoucher || '');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>(
    initialVoucher?.jenisDiskon === 'Nominal' ? 'fixed' : 'percentage'
  );
  const [discountValue, setDiscountValue] = useState(
    initialVoucher ? String(initialVoucher.nilaiDiskon) : ''
  );
  const [minSpend, setMinSpend] = useState(initialVoucher ? String(initialVoucher.minimalBelanja) : '');
  const [quota, setQuota] = useState(initialVoucher ? String(initialVoucher.kuota) : '');
  const [expiryDate, setExpiryDate] = useState(
    initialVoucher?.tanggalBerakhir?.slice(0, 16) || tanggalDefault()
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');

    if (!code.trim() || !discountValue.trim() || !minSpend.trim() || !quota.trim() || !expiryDate) {
      setErrorMessage('Kolom wajib harus diisi.');
      return;
    }

    const nilai = Number(discountValue);
    const minimalBelanja = Number(minSpend);
    const jumlahKuota = Number(quota);
    if (!Number.isFinite(nilai) || nilai <= 0 || (discountType === 'percentage' && nilai > 100)) {
      setErrorMessage('Nilai diskon tidak valid.');
      return;
    }
    if (!Number.isSafeInteger(minimalBelanja) || minimalBelanja < 0 || minimalBelanja > 4294967295) {
      setErrorMessage('Minimal belanja harus berupa rupiah bulat dari Rp0 sampai Rp4.294.967.295.');
      return;
    }
    if (!Number.isSafeInteger(jumlahKuota) || jumlahKuota <= 0) {
      setErrorMessage('Kuota harus berupa bilangan bulat positif.');
      return;
    }
    if (new Date(expiryDate).getTime() <= Date.now()) {
      setErrorMessage('Tanggal berakhir sudah lewat.');
      return;
    }

    const payload: VoucherKelolaPayload = {
      kodeVoucher: code.trim().toUpperCase(),
      jenisDiskon: discountType === 'percentage' ? 'Persentase' : 'Nominal',
      nilaiDiskon: nilai,
      minimalBelanja,
      kuota: jumlahKuota,
      tanggalBerakhir: expiryDate,
    };

    setIsSaving(true);
    try {
      await onSave(payload);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Gagal menyimpan voucher.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff]">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#ffdbce] text-[#a33900] flex items-center justify-center font-bold">
            <span className="material-symbols-outlined text-xl">confirmation_number</span>
          </div>
          <div>
            <h3 className="text-base font-extrabold text-[#111c2d]">
              {isEditing ? 'Edit Voucher Promo' : 'Tambah Voucher Baru'}
            </h3>
            <p className="text-[11px] text-[#5a4138]">
              {isEditing ? 'Perbarui informasi voucher toko' : 'Buat kode diskon untuk pembeli'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="p-1 rounded-lg text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-50"
          aria-label="Tutup formulir"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </button>
      </div>

      <div>
        <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-code">
          Kode Voucher
        </label>
        <input
          id="voucher-code"
          type="text"
          required
          maxLength={50}
          placeholder="misal: MAKANHEMAT"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          className="w-full px-3.5 py-2 bg-[#f9f9ff] text-xs font-mono font-bold rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-type">
            Jenis Diskon
          </label>
          <select
            id="voucher-type"
            value={discountType}
            onChange={(event) => setDiscountType(event.target.value as 'percentage' | 'fixed')}
            className="w-full px-3 py-2 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
          >
            <option value="percentage">Persentase (%)</option>
            <option value="fixed">Nominal (Rp)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-value">
            Nilai Diskon {discountType === 'percentage' ? '(%)' : '(Rp)'}
          </label>
          <input
            id="voucher-value"
            type="number"
            min="0.01"
            max={discountType === 'percentage' ? 100 : undefined}
            step="0.01"
            required
            value={discountValue}
            onChange={(event) => setDiscountValue(event.target.value)}
            className="w-full px-3 py-2 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-min-spend">
          Minimal Belanja (Rp)
        </label>
        <input
          id="voucher-min-spend"
          type="number"
          inputMode="numeric"
          min="0"
          max="4294967295"
          step="1"
          required
          placeholder="Contoh 30000"
          aria-describedby="voucher-min-spend-hint"
          value={minSpend}
          onChange={(event) => setMinSpend(event.target.value)}
          className="w-full px-3 py-2 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
        />
        <p id="voucher-min-spend-hint" className="mt-1 text-[11px] text-[#5a4138]">
          Dihitung dari subtotal menu. Isi 0 jika tidak ada minimal belanja.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-quota">
            Kuota
          </label>
          <input
            id="voucher-quota"
            type="number"
            min="1"
            step="1"
            required
            value={quota}
            onChange={(event) => setQuota(event.target.value)}
            className="w-full px-3 py-2 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-[#111c2d] mb-1" htmlFor="voucher-expiry">
            Tanggal Berakhir
          </label>
          <input
            id="voucher-expiry"
            type="datetime-local"
            required
            value={expiryDate}
            onChange={(event) => setExpiryDate(event.target.value)}
            className="w-full px-3 py-2 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
          />
        </div>
      </div>

      {errorMessage && (
        <p role="alert" className="rounded-xl border border-[#ffb4ab] bg-[#ffdad6] px-3 py-2 text-xs text-[#ba1a1a]">
          {errorMessage}
        </p>
      )}

      <div className="pt-3 border-t border-[#f0f3ff] flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="px-4 py-2.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="px-5 py-2.5 rounded-xl bg-[#a33900] hover:bg-[#cc4900] text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-base">{isSaving ? 'hourglass_top' : 'check'}</span>
          <span>{isSaving ? 'Menyimpan...' : isEditing ? 'Simpan Perubahan' : 'Simpan Voucher'}</span>
        </button>
      </div>
    </form>
  );
};

export default FormulirVoucherKelola;
