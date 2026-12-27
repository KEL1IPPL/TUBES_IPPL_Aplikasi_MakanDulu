import React, { useState, useEffect, useRef } from 'react';
import {
  unggahBuktiPengantaran,
  UnggahBuktiData,
  ApiError,
} from '../services/apiClient';

/**
 * Boundary Object: halaman_form_bukti_pengantaran
 *
 * Diagram Sequence:
 * - Main Flow:
 *   Penjual -> halaman_form_bukti_pengantaran: Memilih berkas foto dan menekan tombol "unggah dan kirim"
 *   halaman_form_bukti_pengantaran -> form_bukti_pengantaran_controller: unggah_bukti(file, idPesanan)
 * - Alternative Flow (#1 Format Berkas Tidak Sesuai):
 *   form_bukti_pengantaran_controller --> halaman_form_bukti_pengantaran: Menampilkan pesan "Format/Ukuran Berkas Tidak Sesuai"
 */
export interface HalamanFormBuktiPengantaranProps {
  idPesanan: number;
  existingPhotoUrl?: string | null;
  existingCatatan?: string | null;
  allowedFormats?: string[];
  maxFileSizeMb?: number;
  onSaveProof: (result: UnggahBuktiData) => Promise<void> | void;
  onCancel: () => void;
  showToast?: (title: string, message: string, isError?: boolean) => void;
}

const HalamanFormBuktiPengantaran: React.FC<HalamanFormBuktiPengantaranProps> = ({
  idPesanan,
  existingPhotoUrl,
  existingCatatan,
  allowedFormats = ['JPG', 'JPEG', 'PNG', 'WEBP'],
  maxFileSizeMb = 5,
  onSaveProof,
  onCancel,
  showToast,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingPhotoUrl || null);
  const [catatanPengantaran, setCatatanPengantaran] = useState(
    existingCatatan || 'Pesanan telah diserahkan kepada pembeli di alamat tujuan.'
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<{ title: string; detail?: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(existingPhotoUrl || null);
      return;
    }

    if (selectedFile.type.startsWith('image/')) {
      const objectUrl = URL.createObjectURL(selectedFile);
      setPreviewUrl(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }

    setPreviewUrl(null);
  }, [selectedFile, existingPhotoUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setValidationError(null);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationError(null);

    if (!selectedFile) {
      setValidationError({
        title: 'Format/Ukuran Berkas Tidak Sesuai',
        detail: 'Silakan pilih berkas foto bukti pengantaran terlebih dahulu.',
      });
      if (showToast) {
        showToast(
          'Format/Ukuran Berkas Tidak Sesuai',
          'Silakan pilih berkas foto bukti pengantaran terlebih dahulu.',
          true
        );
      }
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await unggahBuktiPengantaran(idPesanan, selectedFile, catatanPengantaran);
      if (showToast) {
        showToast(
          'Bukti Pengantaran Terkirim!',
          res.message || `Status pesanan kini "Menunggu Konfirmasi Pembeli".`
        );
      }
      await onSaveProof(res.data);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const errBody = apiErr?.responseBody as { detail?: string } | undefined;
      const errMsg = err instanceof Error ? err.message : 'Format/Ukuran Berkas Tidak Sesuai';
      const detail =
        errBody?.detail || (errMsg !== 'Format/Ukuran Berkas Tidak Sesuai' ? errMsg : undefined);

      setValidationError({
        title: errMsg || 'Format/Ukuran Berkas Tidak Sesuai',
        detail,
      });

      if (showToast) {
        showToast(
          errMsg || 'Format/Ukuran Berkas Tidak Sesuai',
          detail || 'Periksa kembali format (JPG/PNG/WebP) dan ukuran maksimal berkas.',
          true
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-[#dee8ff] space-y-5 animate-in zoom-in-95">
      <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff]">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#6ffbbe]/30 text-[#006c49] flex items-center justify-center font-bold">
            <span className="material-symbols-outlined text-xl">photo_camera</span>
          </div>
          <div>
            <h3 className="text-base font-extrabold text-[#111c2d]">
              Form Bukti Pengantaran
            </h3>
            <p className="text-[11px] text-[#5a4138]">
              Unggah foto bukti pengantaran
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="p-1 rounded-lg text-[#5a4138] hover:bg-[#f0f3ff]"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </button>
      </div>

      {/* Alternative Flow #1 Alert: "Format/Ukuran Berkas Tidak Sesuai" */}
      {validationError && (
        <div className="p-3.5 rounded-2xl bg-[#ffdad6] border border-[#ffb4ab] text-[#ba1a1a] flex items-start gap-2.5">
          <span className="material-symbols-outlined text-lg shrink-0 mt-0.5">error</span>
          <div className="text-xs leading-snug">
            <p className="font-extrabold">{validationError.title}</p>
            {validationError.detail && (
              <p className="text-[11px] mt-0.5 text-[#93000a]">{validationError.detail}</p>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Pemilihan Berkas Foto Nyata */}
        <div className="space-y-2">
          <label htmlFor="pengantaran-foto" className="block text-xs font-bold text-[#111c2d] uppercase tracking-wider">
            Pilih Berkas Foto Bukti Pengantaran
          </label>

          <input id="pengantaran-foto"
            ref={fileInputRef}
            type="file"
            onChange={handleFileChange}
            className="hidden"
          />

          <button type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full cursor-pointer rounded-2xl border-2 border-dashed border-[#c3d3f7] hover:border-[#006c49] bg-[#f9f9ff] hover:bg-[#f0f7f4] p-4 transition-all text-center space-y-2"
          >
            {previewUrl ? (
              <span className="block relative w-full h-48 rounded-xl overflow-hidden bg-[#cfdaf2] border border-[#dee8ff]">
                <img src={previewUrl} alt="Pratinjau Bukti Pengantaran" className="w-full h-full object-cover" />
                <span className="absolute bottom-2 left-2 px-2.5 py-1 rounded-md bg-black/70 text-white text-[10px] font-bold">
                  {selectedFile
                    ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                    : 'Bukti pengantaran tersimpan sebelumnya'}
                </span>
              </span>
            ) : (
              <span className="block py-5 space-y-1.5">
                <span className="material-symbols-outlined text-3xl text-[#006c49]">cloud_upload</span>
                <span className="block text-xs font-bold text-[#111c2d]">
                  {selectedFile
                    ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                    : 'Klik untuk memilih berkas foto dari perangkat'}
                </span>
                <span className="block text-[11px] text-[#5a4138]">
                  Format didukung: {allowedFormats.join(', ')} • Maksimal {maxFileSizeMb} MB
                </span>
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#dee8ff] text-[11px] font-bold text-[#111c2d] shadow-2xs">
              <span className="material-symbols-outlined text-sm">attach_file</span>
              <span>{selectedFile ? 'Ganti Berkas Foto' : 'Pilih Berkas Foto'}</span>
            </span>
          </button>
        </div>

        <div>
          <label htmlFor="pengantaran-keterangan" className="block text-xs font-bold text-[#111c2d] mb-1">
            Keterangan Pengantaran / Penerima
          </label>
          <input id="pengantaran-keterangan"
            type="text"
            placeholder="misal: Diserahkan langsung ke pembeli / dititipkan di resepsionis"
            value={catatanPengantaran}
            onChange={(e) => setCatatanPengantaran(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[#f9f9ff] text-xs rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#006c49]"
          />
        </div>

        <div className="pt-3 border-t border-[#f0f3ff] flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-60"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2.5 rounded-xl bg-[#006c49] hover:bg-[#005236] text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-base">upload</span>
            <span>{isSubmitting ? 'Mengunggah...' : 'Unggah dan Kirim'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default HalamanFormBuktiPengantaran;
