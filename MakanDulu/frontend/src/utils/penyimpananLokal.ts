/**
 * Utilitas Penyimpanan Lokal (LocalStorage) untuk MakanDulu Food Ecosystem
 * Menyimpan state tampilan yang belum disimpan ke backend.
 */

export const KUNCI_STORAGE = {
  ALAMAT: 'makandulu_alamat',
} as const;

const KUNCI_DATA_DATABASE_LAMA = [
  'makandulu_tahap_aplikasi',
  'makandulu_peran_pengguna',
  'makandulu_token',
  'makandulu_status_toko_buka',
  'makandulu_daftar_menu',
  'makandulu_keranjang',
  'makandulu_pesanan_aktif',
  'makandulu_profil_pengguna',
  'makandulu_riwayat_pesanan',
];

export function hapusDataTersinkronDatabase(): void {
  if (typeof window === 'undefined') return;

  KUNCI_DATA_DATABASE_LAMA.forEach((kunci) => {
    try {
      window.localStorage.removeItem(kunci);
    } catch (error) {
      console.warn(`[PenyimpananLokal] Gagal menghapus data lama "${kunci}":`, error);
    }
  });
}

/**
 * Memuat data dari localStorage dengan nilai bawaan (fallback)
 */
export function muatDariPenyimpanan<T>(kunci: string, nilaiBawaan: T): T {
  if (typeof window === 'undefined') return nilaiBawaan;
  try {
    const item = window.localStorage.getItem(kunci);
    if (!item) return nilaiBawaan;
    return JSON.parse(item) as T;
  } catch (error) {
    console.warn(`[PenyimpananLokal] Gagal membaca kunci "${kunci}":`, error);
    return nilaiBawaan;
  }
}

/**
 * Menyimpan data ke localStorage
 */
export function simpanKePenyimpanan<T>(kunci: string, nilai: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(kunci, JSON.stringify(nilai));
  } catch (error) {
    console.warn(`[PenyimpananLokal] Gagal menyimpan kunci "${kunci}":`, error);
  }
}

/**
 * Menghapus data spesifik dari localStorage
 */
export function hapusDariPenyimpanan(kunci: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(kunci);
  } catch (error) {
    console.warn(`[PenyimpananLokal] Gagal menghapus kunci "${kunci}":`, error);
  }
}

/**
 * Mereset semua data MakanDulu ke kondisi awal
 */
export function resetSemuaPenyimpanan(): void {
  if (typeof window === 'undefined') return;
  [...Object.values(KUNCI_STORAGE), ...KUNCI_DATA_DATABASE_LAMA].forEach((kunci) => {
    try {
      window.localStorage.removeItem(kunci);
    } catch {
      // Abaikan error saat reset
    }
  });
}
