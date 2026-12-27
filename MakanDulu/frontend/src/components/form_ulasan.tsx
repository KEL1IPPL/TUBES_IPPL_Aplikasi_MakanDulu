import React, { useState } from 'react';

const MAX_FOTO_ULASAN_SIZE = 60 * 1024;
const MAX_FOTO_UPLOAD_SIZE = 10 * 1024 * 1024;

const convertToWebpDataUrl = async (file: File): Promise<string> => {
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Foto tidak dapat dibaca. Pilih file gambar lain.'));
      image.src = imageUrl;
    });

    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Browser tidak dapat memproses foto.');
    }

    let quality = 0.82;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp;base64,')) {
        throw new Error('Browser tidak mendukung konversi foto ke WebP.');
      }
      if (dataUrl.length <= MAX_FOTO_ULASAN_SIZE) {
        return dataUrl;
      }

      if (quality > 0.42) {
        quality = Math.max(0.42, quality - 0.1);
      } else {
        canvas.width = Math.max(1, Math.round(canvas.width * 0.8));
        canvas.height = Math.max(1, Math.round(canvas.height * 0.8));
        quality = 0.82;
      }
    }

    throw new Error('Ukuran foto masih terlalu besar setelah dikompres.');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
};

export interface FormUlasanProps {
  restaurantName: string;
  menuItems?: Array<{ namaMenu: string; jumlah?: number }>;
  onSubmitReview: (rating: number, tags: string[], comment: string, photoUrl?: string) => Promise<void> | void;
  onCancel?: () => void;
  isSubmitting?: boolean;
}

const FormUlasan: React.FC<FormUlasanProps> = ({
  restaurantName,
  menuItems = [],
  onSubmitReview,
  onCancel,
  isSubmitting = false,
}) => {
  const [rating, setRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [fotoDataUrl, setFotoDataUrl] = useState<string>('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [isReviewSubmitted, setIsReviewSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const reviewTags = [
    'Rasa Mantap',
    'Masih Hangat',
    'Pengemasan Rapi',
    'Porsi Pas',
    'Sambal Juara',
    'Pelayanan Cepat'
  ];

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setFotoDataUrl('');
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Pilih file gambar untuk foto ulasan.');
      input.value = '';
      return;
    }
    if (file.size > MAX_FOTO_UPLOAD_SIZE) {
      setErrorMessage('Ukuran foto maksimal 10 MB sebelum dikompres.');
      input.value = '';
      return;
    }

    input.value = '';
    setIsProcessingPhoto(true);
    try {
      setFotoDataUrl(await convertToWebpDataUrl(file));
    } catch (error) {
      setFotoDataUrl('');
      setErrorMessage(
        error instanceof Error ? error.message : 'Gagal memproses foto. Silakan coba file lain.'
      );
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    try {
      await onSubmitReview(rating, selectedTags, comment.trim(), fotoDataUrl || undefined);
      setIsReviewSubmitted(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Gagal mengirim ulasan. Silakan coba kembali.'
      );
    }
  };

  if (isReviewSubmitted) {
    return (
      <div className="space-y-5 text-center py-6" role="status">
        <span className="material-symbols-outlined text-5xl text-[#006c49]">task_alt</span>
        <h3 className="text-lg font-extrabold text-[#111c2d]">Terima Kasih Atas Ulasan Anda</h3>
        <p className="text-xs text-[#5a4138]">
          Ulasan Anda berhasil disimpan.
        </p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2.5 rounded-xl bg-[#006c49] text-white text-xs font-bold"
          >
            Tutup
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex items-center justify-between pb-3 border-b border-[#f0f3ff]">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#ffdbce] text-[#a33900] flex items-center justify-center font-bold">
            <span className="material-symbols-outlined text-xl">reviews</span>
          </div>
          <div>
            <h3 className="text-base font-extrabold text-[#111c2d]">Beri Ulasan Hidangan</h3>
            <p className="text-[11px] text-[#5a4138]">
              Pesanan • {restaurantName}
            </p>
            {menuItems.length > 0 && (
              <p className="text-[10px] text-[#5a4138] mt-1">
                Menu: {menuItems.map((item) => `${item.jumlah || 1}x ${item.namaMenu}`).join(', ')}
              </p>
            )}
          </div>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="p-1 rounded-lg text-[#5a4138] hover:bg-[#f0f3ff]"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        )}
      </div>

      {/* Star Rating Selector (Bintang 1-5) */}
      <div className="text-center py-2 space-y-2 bg-[#f9f9ff] rounded-2xl p-4 border border-[#dee8ff]">
        <span className="text-xs text-[#5a4138] font-bold uppercase tracking-wider block">
          Bagaimana rasa & kualitas makanan?
        </span>
        <div className="flex items-center justify-center gap-2">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => {
                setRating(star);
                setErrorMessage(null);
              }}
              aria-label={`${star} bintang`}
              aria-pressed={rating === star}
              className="text-3xl sm:text-4xl transition-transform hover:scale-110 active:scale-95 focus:outline-none"
            >
              <span className={star <= rating ? 'text-amber-400' : 'text-gray-300'}>
                ★
              </span>
            </button>
          ))}
        </div>
        <span className="text-xs font-black text-[#a33900]">
          {rating === 0 && 'Pilih jumlah bintang terlebih dahulu'}
          {rating === 5 && 'Luar Biasa Sempurna! (5/5)'}
          {rating === 4 && 'Sangat Enak & Puas (4/5)'}
          {rating === 3 && 'Cukup Baik (3/5)'}
          {rating === 2 && 'Kurang Memuaskan (2/5)'}
          {rating === 1 && 'Perlu Peningkatan Kualitas (1/5)'}
        </span>
      </div>

      {/* Review Tags */}
      <div>
        <p className="block text-xs font-bold text-[#111c2d] mb-2 uppercase tracking-wider">
          Pilih Kelebihan Menu:
        </p>
        <div className="flex flex-wrap gap-2">
          {reviewTags.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  active
                    ? 'bg-[#006c49] text-white border-[#006c49] shadow-2xs'
                    : 'bg-white text-[#5a4138] border-[#dee8ff] hover:bg-[#f0f3ff]'
                }`}
              >
                {active && '✓ '}
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      {/* Comment Field (Ulasan Teks) */}
      <div>
        <label htmlFor="ulasan-saran" className="block text-xs font-bold text-[#111c2d] mb-1.5 uppercase tracking-wider">
          Tulis Ulasan atau Saran Makanan (Opsional)
        </label>
        <textarea id="ulasan-saran"
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Ceritakan pengalaman Anda menyantap hidangan ini (rasa bumbu, kelezatan, dsb)..."
          className="w-full px-3.5 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#a33900]"
        />
      </div>

      {errorMessage && (
        <p className="text-xs font-semibold text-[#ba1a1a]" role="alert">
          {errorMessage}
        </p>
      )}

      {/* Food Photo Input (Foto Makanan) */}
      <div>
        <label htmlFor="ulasan-foto" className="block text-xs font-bold text-[#111c2d] mb-1.5 uppercase tracking-wider">
          Lampirkan Foto Makanan (Opsional)
        </label>
        <label className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-[#dee8ff] hover:border-[#a33900] bg-[#f9f9ff] transition-colors text-xs font-bold text-[#5a4138] ${
          isSubmitting || isProcessingPhoto ? 'cursor-wait opacity-60' : 'cursor-pointer'
        }`}>
          <span className="material-symbols-outlined text-lg text-[#a33900]">add_a_photo</span>
          <span>{isProcessingPhoto ? 'Memproses foto...' : 'Pilih Foto dari Galeri / Kamera'}</span>
          <input id="ulasan-foto"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            disabled={isSubmitting || isProcessingPhoto}
            className="hidden"
          />
        </label>
        <p className="text-[10px] text-[#5a4138] mt-1">
          Foto disimpan sebagai gambar WebP, maksimal 10 MB sebelum dikompres.
        </p>

        {/* Thumbnail Preview Foto */}
        {fotoDataUrl && (
          <div className="mt-3 relative inline-block">
            <img
              src={fotoDataUrl}
              alt="Preview Ulasan Makanan"
              className="w-20 h-20 rounded-xl object-cover border border-[#dee8ff] shadow-xs"
            />
            <button
              type="button"
              onClick={() => setFotoDataUrl('')}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#ba1a1a] text-white flex items-center justify-center text-xs shadow"
              title="Hapus Foto"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="pt-3 border-t border-[#f0f3ff] flex items-center justify-end gap-2.5">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting || isProcessingPhoto}
            className="px-4 py-2.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-50"
          >
            Nanti Saja
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-6 py-2.5 rounded-xl bg-[#a33900] hover:bg-[#cc4900] text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50 active:scale-95"
        >
          {isSubmitting ? (
            <>
              <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
              <span>Menyimpan Ulasan...</span>
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-base">send</span>
              <span>Kirim Ulasan</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};

export default FormUlasan;
