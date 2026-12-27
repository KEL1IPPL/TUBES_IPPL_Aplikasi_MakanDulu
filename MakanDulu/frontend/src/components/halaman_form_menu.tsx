import React, { useState, useRef } from 'react';
import { MenuItem } from '../types';
import apiClient, { ApiError } from '../services/apiClient';

interface HalamanFormMenuProps {
  restaurantName?: string;
  onSaveMenu: (newMenu: MenuItem) => void;
  onCancel: () => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
}

const HalamanFormMenu: React.FC<HalamanFormMenuProps> = ({
  restaurantName = 'Resto Bebek Juara',
  onSaveMenu,
  onCancel,
  showToast
}) => {
  const [name, setName]                   = useState('');
  const [category, setCategory]           = useState('');
  const [price, setPrice]                 = useState<number>(35000);
  const [stok, setStok]                   = useState<number>(20);
  const [description, setDescription]     = useState('');
  const [tasteCategory, setTasteCategory] = useState<string[]>(['pedas', 'gurih']);
  const [modifier, setModifier]           = useState('');
  const [isAvailable, setIsAvailable]     = useState(true);

  // State Berkas Foto Menu (Memasukkan File Gambar)
  const [selectedFile, setSelectedFile]   = useState<File | null>(null);
  const [previewUrl, setPreviewUrl]       = useState<string>('');
  const [fileDetails, setFileDetails]     = useState<{ name: string; size: string } | null>(null);
  const fileInputRef                      = useRef<HTMLInputElement>(null);

  // State loading & error (untuk integrasi API)
  const [isSubmitting, setIsSubmitting]   = useState(false);
  const [fieldErrors, setFieldErrors]     = useState<string[]>([]);

  const tasteOptions    = ['pedas', 'gurih', 'manis', 'asam', 'asin'];

  const toggleTaste = (t: string) => {
    setTasteCategory((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t]
    );
  };

  // Handler pemilihan berkas file foto dari perangkat pengguna
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast('Format Tidak Didukung', 'Harap pilih file gambar (JPG, PNG, atau WebP).', true);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      showToast('Ukuran Terlalu Besar', 'Maksimal ukuran file foto adalah 5 MB.', true);
      return;
    }

    setSelectedFile(file);
    const sizeInMb = (file.size / (1024 * 1024)).toFixed(2);
    setFileDetails({
      name: file.name,
      size: `${sizeInMb} MB`,
    });

    // Buat pratinjau lokal foto
    const reader = new FileReader();
    reader.onloadend = () => {
      setPreviewUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    setSelectedFile(null);
    setPreviewUrl('');
    setFileDetails(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  /**
   * handleSubmit — Langkah 5 pada diagram:
   * halaman_form_menu (Boundary) → tambah_menu → menu_controller (Control)
   */
  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFieldErrors([]);

    // Validasi ringan di sisi klien sebelum hit API
    if (!name.trim()) {
      showToast('Nama Menu Kosong', 'Harap isi nama menu makanan.', true);
      return;
    }
    if (!category.trim()) {
      showToast('Kategori Menu Kosong', 'Harap isi kategori menu.', true);
      return;
    }
    if (price <= 0) {
      showToast('Harga Tidak Valid', 'Harga harus lebih besar dari 0.', true);
      return;
    }

    if (!selectedFile && !previewUrl) {
      showToast('Foto Menu Wajib', 'Harap masukkan file foto menu hidangan.', true);
      return;
    }

    setIsSubmitting(true);
    try {
      // Masukkan berkas gambar langsung ke database menu (Base64 data URL) agar bisa dilihat oleh semua pengguna/teman
      const finalFotoUrl = previewUrl || 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';

      // Langkah 5→6→7: Kirim ke menu_controller → validasi → simpan ke DB
      const response = await apiClient.tambahMenu({
        namaMenu:     name.trim(),
        kategori:     category.trim(),
        harga:        price,
        deskripsi:    description.trim() || undefined,
        fotoUrl:      finalFotoUrl,
        rasaKarakter: tasteCategory,
        modifier:     modifier.trim() || undefined,
        stok:         Number(stok),
        statusAktif:  isAvailable && Number(stok) > 0,
      });

      // Langkah 8-9: menu_ditambahkan → tampilkan pesan "Menu Berhasil Ditambahkan"
      const apiItem = response.data;

      // Konversi response API ke tipe MenuItem lokal
      const newMenuItem: MenuItem = {
        id:                 apiItem.id,
        name:               apiItem.name,
        restaurant:         restaurantName,
        distance:           apiItem.distance,
        price:              apiItem.price,
        rating:             apiItem.rating,
        reviewCount:        apiItem.reviewCount,
        tag:                Number(stok) === 0 ? 'Stok Habis' : apiItem.tag,
        tasteCategory:      apiItem.tasteCategory,
        category:           apiItem.category,
        description:        apiItem.description,
        imageUrl:           apiItem.imageUrl || finalFotoUrl,
        stok:               apiItem.stok !== undefined ? Number(apiItem.stok) : Number(stok),
        isAvailable:        apiItem.isAvailable,
        modifier:           apiItem.modifier,
        salesCount:         apiItem.salesCount,
      };

      onSaveMenu(newMenuItem);
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.responseBody as { errors?: string[]; message?: string } | undefined;
        if (body?.errors && body.errors.length > 0) {
          setFieldErrors(body.errors);
          showToast('Validasi Gagal', body.errors[0], true);
        } else {
          showToast('Gagal Menyimpan', body?.message || 'Terjadi kesalahan.', true);
        }
      } else {
        showToast(
          'Gagal Menyimpan',
          err instanceof Error ? err.message : 'Koneksi ke backend gagal.',
          true
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto bg-white rounded-3xl p-6 sm:p-8 border border-[#dee8ff] shadow-xl max-h-[90vh] overflow-y-auto">
      <div className="flex items-center justify-between pb-4 border-b border-[#f0f3ff] mb-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#ffddb8] text-[#825100] flex items-center justify-center font-bold">
            <span className="material-symbols-outlined text-2xl">restaurant_menu</span>
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-[#111c2d]">Tambah Menu Baru</h2>
            <p className="text-xs text-[#5a4138]">Publikasikan hidangan baru ke katalog pembeli MakanDulu</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="p-2 rounded-xl text-[#5a4138] hover:bg-[#f0f3ff] transition-colors"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </button>
      </div>

      {fieldErrors.length > 0 && (
        <div className="mb-4 p-3.5 bg-[#ffdad6] text-[#ba1a1a] rounded-2xl text-xs space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-sm">error</span>
            Validasi Gagal — Periksa kembali data berikut:
          </p>
          <ul className="list-disc list-inside space-y-0.5">
            {Array.from(new Set(fieldErrors)).map((err) => <li key={err}>{err}</li>)}
          </ul>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="menu-nama" className="block text-xs font-bold text-[#111c2d] mb-1.5">Nama Hidangan *</label>
          <input id="menu-nama"
            type="text"
            required
            placeholder="misal: Bebek Bakar Madu Pedas Gurih"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="menu-kategori" className="block text-xs font-bold text-[#111c2d] mb-1.5">Kategori Menu *</label>
            <input id="menu-kategori"
              type="text"
              required
              maxLength={20}
              placeholder="misal: Makanan Sehat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
            />
          </div>

          <div>
            <label htmlFor="menu-harga" className="block text-xs font-bold text-[#111c2d] mb-1.5">Harga Jual (Rp) *</label>
            <input id="menu-harga"
              type="number"
              min={1000}
              required
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="menu-stok" className="block text-xs font-bold text-[#111c2d] mb-1.5">Stok Porsi Tersedia *</label>
            <input id="menu-stok"
              type="number"
              min={0}
              required
              value={stok}
              onChange={(e) => setStok(Math.max(0, parseInt(e.target.value) || 0))}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
            />
          </div>

          <div>
            <label htmlFor="menu-varian" className="block text-xs font-bold text-[#111c2d] mb-1.5">Modifier / Varian Khusus</label>
            <input id="menu-varian"
              type="text"
              placeholder="misal: Sambal Terasi Ekstra"
              value={modifier}
              onChange={(e) => setModifier(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
            />
          </div>
        </div>

        <div>
          <p className="block text-xs font-bold text-[#111c2d] mb-1.5">Karakter Rasa (Pilih yang sesuai)</p>
          <div className="flex flex-wrap gap-2">
            {tasteOptions.map((t) => {
              const active = tasteCategory.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleTaste(t)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                    active
                      ? 'bg-[#825100] text-white border-[#825100] shadow-2xs'
                      : 'bg-white text-[#5a4138] border-[#dee8ff] hover:bg-[#f0f3ff]'
                  }`}
                >
                  {active && '✓ '}
                  {t.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="menu-deskripsi" className="block text-xs font-bold text-[#111c2d] mb-1.5">Deskripsi Makanan</label>
          <textarea id="menu-deskripsi"
            rows={2}
            placeholder="Jelaskan kelezatan hidangan, bumbu rahasia, dan porsi penyajian..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#825100]"
          />
        </div>

        {/* INPUT BERKAS FOTO MENU (MEMASUKKAN FILE BUKAN LINK) */}
        <div>
          <label htmlFor="input-berkas-foto-menu" className="block text-xs font-bold text-[#111c2d] mb-1.5">
            Foto Menu Hidangan (Masukkan File Foto) *
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
            id="input-berkas-foto-menu"
          />

          {!previewUrl ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full border-2 border-dashed border-[#dee8ff] hover:border-[#825100] bg-[#f9f9ff] hover:bg-[#ffddb8]/10 rounded-2xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group"
            >
              <span className="w-12 h-12 rounded-2xl bg-[#ffddb8] text-[#825100] flex items-center justify-center transition-transform group-hover:scale-110 shadow-xs">
                <span className="material-symbols-outlined text-2xl">add_photo_alternate</span>
              </span>
              <span className="block text-center">
                <span className="text-xs font-bold text-[#111c2d] block">
                  Klik untuk Memilih File Foto Makanan
                </span>
                <span className="text-[11px] text-[#5a4138] block mt-0.5">
                  Format didukung: JPG, PNG, atau WebP (Maksimal 5 MB)
                </span>
              </span>
            </button>
          ) : (
            <div className="p-3 bg-[#f9f9ff] rounded-2xl border border-[#dee8ff] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <img
                  src={previewUrl}
                  alt="Pratinjau Foto Menu"
                  className="w-16 h-16 rounded-xl object-cover border border-[#dee8ff] shadow-xs"
                />
                <div>
                  <span className="text-xs font-bold text-[#111c2d] block truncate max-w-[200px] sm:max-w-xs">
                    {fileDetails?.name || 'Foto Menu Terpilih'}
                  </span>
                  {fileDetails?.size && (
                    <span className="text-[10px] text-[#5a4138] block mt-0.5">
                      Ukuran file: {fileDetails.size}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#006c49] mt-0.5">
                    <span className="material-symbols-outlined text-xs">check_circle</span>
                    File siap diunggah
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#dee8ff] transition-colors"
                >
                  Ganti File
                </button>
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="p-1.5 rounded-xl text-[#ba1a1a] hover:bg-[#ffdad6] transition-colors"
                  title="Hapus foto terpilih"
                >
                  <span className="material-symbols-outlined text-lg">delete</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            id="menu-available"
            checked={isAvailable}
            onChange={(e) => setIsAvailable(e.target.checked)}
            className="rounded border-[#dee8ff] text-[#825100] focus:ring-[#825100]"
          />
          <label htmlFor="menu-available" className="text-xs text-[#111c2d] font-bold cursor-pointer">
            Stok Langsung Tersedia di Katalog
          </label>
        </div>

        <div className="pt-4 border-t border-[#f0f3ff] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="px-5 py-2.5 rounded-xl border border-[#dee8ff] text-xs font-bold text-[#5a4138] hover:bg-[#f0f3ff] disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-xl bg-[#825100] hover:bg-[#a36700] text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSubmitting ? (
              <>
                <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                <span>Menyimpan Menu...</span>
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-base">save</span>
                <span>Simpan & Terbitkan Menu</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

export default HalamanFormMenu;
