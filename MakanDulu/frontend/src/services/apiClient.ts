import { UserProfile, UserPreferences, MenuItem, StoreProfile, NotifikasiItem, TrackingProgressBar } from '../types';

export interface TrackingPesananData {
  idPesanan: number;
  idPembeli: number;
  idPenjual: number;
  orderNumber: string;
  tanggalPemesanan: string;
  alamatPengantaran: string;
  catatan?: string | null;
  statusPesanan: string;
  batasKonfirmasiAt?: string | null;
  remainingSeconds?: number;
  dikonfirmasiAt?: string | null;
  totalHarga: number;
  totalDiskon?: number;
  kodeVoucher?: string | null;
  idPembayaran?: number | null;
  midtransOrderId?: string | null;
  snapToken?: string | null;
  metodePembayaran?: string | null;
  statusPembayaran?: string | null;
  paymentExpiresAt?: string | null;
  totalBayar?: number | null;
  tanggalPembayaran?: string | null;
  namaToko?: string | null;
  alamatToko?: string | null;
  podImageUrl?: string | null;
  buktiPengantaran?: {
    idBukti: number;
    pathFile: string;
    catatanPengantaran?: string | null;
    diunggahPada: string;
  } | null;
  items?: Array<{
    idDetailPesanan: number;
    idMenu: number;
    jumlah: number;
    hargaSatuan: number;
    subtotal: number;
    namaMenu: string;
    modifier?: string | null;
    fotoUrl?: string | null;
  }>;
  progressBar: TrackingProgressBar;
}

export interface KatalogResponse {
  success: boolean;
  message?: string;
  data: {
    menus: MenuItem[];
    rekomendasi: MenuItem[];
    tokoList: StoreProfile[];
    preferensi: {
      rasaFavorit: string[];
      kategoriFavorit: string[];
      polaMakan: string[];
    };
  };
}

export interface SearchKatalogResponse {
  success: boolean;
  ditemukan: boolean;
  isFuzzyMatch?: boolean;
  kataKunci: string;
  totalHasil?: number;
  message?: string;
  data: MenuItem[];
  restoranCocok?: StoreProfile[];
  rekomendasiAlternatif?: MenuItem[];
  preferensi?: {
    rasaFavorit: string[];
    kategoriFavorit: string[];
    polaMakan: string[];
  };
}

export interface StatusMenuItem {
  statusToko: boolean;
  id: string;
  idMenu: number;
  idPenjual: number;
  namaMenu: string;
  stok: number;
  statusAktif: boolean;
  isAvailable: boolean;
}

export interface VoucherKelola {
  idVoucher: number;
  kodeVoucher: string;
  jenisDiskon: 'Persentase' | 'Nominal';
  nilaiDiskon: number;
  minimalBelanja: number;
  kuota: number;
  tanggalBerakhir: string;
  statusAktif: boolean;
  statusVoucher?: 'Aktif' | 'Habis' | 'Kedaluwarsa' | 'Nonaktif';
}

export interface VoucherKelolaPayload {
  kodeVoucher: string;
  jenisDiskon: 'Persentase' | 'Nominal';
  nilaiDiskon: number;
  minimalBelanja: number;
  kuota: number;
  tanggalBerakhir: string;
}

export interface VoucherKelolaResponse {
  success: boolean;
  message?: string;
  data: VoucherKelola | VoucherKelola[];
}

export interface VoucherCheckoutValidation {
  valid: boolean;
  idVoucher: number;
  idPenjual: number;
  kodeVoucher: string;
  jenisDiskon: 'Persentase' | 'Nominal';
  nilaiDiskon: number;
  minimalBelanja: number;
  kuota: number;
  tanggalBerakhir: string;
  subtotal: number;
  nominalDiskon: number;
  biayaOngkir: number;
  totalBayar: number;
}

export interface VoucherCheckoutValidationResponse {
  success: boolean;
  message?: string;
  data: VoucherCheckoutValidation;
}

export interface MenuPayload {
  namaMenu: string;
  kategori: string;
  harga: number;
  deskripsi?: string;
  fotoUrl?: string;
  rasaKarakter?: string[];
  modifier?: string;
  stok?: number;
  statusAktif?: boolean;
}

export interface MenuApiItem {
  id: string;
  idMenu?: number;
  name: string;
  category: string;
  price: number;
  description: string;
  imageUrl: string;
  tasteCategory: string[];
  modifier?: string;
  stok?: number;
  isAvailable: boolean;
  restaurant: string;
  distance: string;
  rating: number;
  reviewCount: string;
  tag: string;
  salesCount: string;
  createdAt?: string;
}

export interface MenuResponse {
  success: boolean;
  message: string;
  data: MenuApiItem;
}

export interface MenuListResponse {
  success: boolean;
  message?: string;
  data: MenuApiItem[];
}

export interface LegalitasOcrResponse {
  success: boolean;
  message: string;
  data: {
    nik: string;
    npwp: string;
    nib: string;
  };
  hasilParsial?: {
    nik: string | null;
    npwp: string | null;
    nib: string | null;
  };
}

export const login = (payload: LoginPayload) =>
  postJson<AuthResponse, LoginPayload>('/api/auth/login', payload);


export interface LoginPayload {
  email: string;
  password: string;
  role: 'Pembeli' | 'Penjual';
}

export interface BuyerRegistrationPayload {
  name: string;
  email: string;
  password: string;
  phone: string;
  address: string;
}

export interface SellerRegistrationPayload {
  ownerName: string;
  storeName: string;
  email: string;
  password: string;
  phone: string;
  storeAddress: string;
  nib: string;
  ktp: string;
  npwp: string;
}

export interface SellerLegalFiles {
  nib: File;
  ktp: File;
  npwp: File;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  token?: string;
  user?: UserProfile & { id: number };
}

// Token hanya berlaku di halaman yang sedang dibuka. Refresh memulai sesi baru.
let tokenSesi: string | null = null;

export function mulaiSesi(hasil: AuthResponse, peran: UserProfile['role']): UserProfile {
  if (!hasil.success || !hasil.token || !hasil.user?.id || hasil.user.role !== peran) {
    throw new Error(hasil.message || 'Data akun tidak lengkap. Silakan masuk kembali.');
  }
  tokenSesi = hasil.token;
  return hasil.user;
}

export function akhiriSesi() {
  tokenSesi = null;
}

export class ApiError extends Error {
  status: number;
  responseBody?: unknown;

  constructor(message: string, status: number, responseBody?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.responseBody = responseBody;
  }
}

export const safeParseJson = async <T>(response: Response): Promise<T> => {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (text.includes('<!DOCTYPE') || text.includes('<html')) {
      throw new ApiError(
        'Server backend belum aktif atau tidak dapat dijangkau di port 3001. Pastikan server backend sudah dijalankan (jalankan "npm run dev" di folder backend).',
        response.status
      );
    }
    throw new ApiError(
      `Respon dari server bukan JSON yang valid (${response.status}).`,
      response.status
    );
  }
};

const getMenuToken = (): string => {
  const token = tokenSesi;
  if (!token) {
    throw new ApiError('Sesi pengguna tidak ditemukan. Silakan login kembali.', 401);
  }
  return token;
};

const menuRequest = async <TResponse>(
  endpoint: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  payload?: unknown
): Promise<TResponse> => {
  const headers: HeadersInit = {
    Authorization: `Bearer ${getMenuToken()}`,
  };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(endpoint, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const data = (await safeParseJson(response)) as TResponse & {
    success?: boolean;
    message?: string;
  };

  if (!response.ok || data.success === false) {
    throw new ApiError(
      data.message || 'Permintaan menu ke server gagal.',
      response.status,
      data
    );
  }
  return data;
};

export const getMenus = () =>
  menuRequest<MenuListResponse>('/api/menu', 'GET');

export const tambahMenu = (payload: MenuPayload) =>
  menuRequest<MenuResponse>('/api/menu', 'POST', payload);

export const updateMenu = (idMenu: number, payload: MenuPayload) =>
  menuRequest<MenuResponse>(`/api/menu/${idMenu}`, 'PUT', payload);

export const toggleMenuStatus = (idMenu: number, statusAktif?: boolean) =>
  menuRequest<MenuResponse>(
    `/api/menu/${idMenu}/stok`,
    'PATCH',
    statusAktif !== undefined ? { statusAktif } : undefined
  );

export const hapusMenu = (idMenu: number) =>
  menuRequest<MenuResponse>(`/api/menu/${idMenu}`, 'DELETE');

interface StatusToko {
  idPenjual: number;
  statusToko: boolean;
}

export const getStatusToko = () =>
  menuRequest<{ data: StatusToko[] }>('/api/status-toko', 'GET');

export const ubahStatusToko = (buka: boolean) =>
  menuRequest<{ data: StatusToko; message: string }>(
    buka ? '/api/status-toko/buka' : '/api/status-toko/tutup',
    'PATCH'
  );

export const cekStatusMenu = async (): Promise<{ success: boolean; data: StatusMenuItem[] }> => {
  const response = await fetch('/api/menu/status');
  const data = (await safeParseJson(response)) as {
    success: boolean;
    message?: string;
    data: StatusMenuItem[];
  };
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memeriksa status ketersediaan menu.', response.status, data);
  }
  return data;
};

export interface UploadFotoMenuResponse {
  success: boolean;
  message: string;
  data: {
    fotoUrl: string;
    filename: string;
    originalName: string;
    size: number;
  };
}

export const uploadFotoMenu = async (file: File): Promise<UploadFotoMenuResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const formData = new FormData();
  formData.append('fotoMenu', file);

  const response = await fetch('/api/menu/upload-foto', {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = (await safeParseJson(response)) as UploadFotoMenuResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal mengunggah foto menu.', response.status, data);
  }
  return data;
};

export const getProfilPengguna = async (): Promise<AuthResponse> => {
  const token = tokenSesi;
  if (!token) {
    throw new ApiError('Token tidak ditemukan.', 401);
  }
  const response = await fetch('/api/auth/me', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await safeParseJson(response)) as AuthResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat profil pengguna.', response.status);
  }
  return data;
};

export const getKatalog = async (idPembeli?: number | string): Promise<KatalogResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const query = idPembeli ? `?idPembeli=${idPembeli}` : '';
  const response = await fetch(`/api/katalog${query}`, { headers });
  const data = (await safeParseJson(response)) as KatalogResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat katalog.', response.status, data);
  }
  return data;
};

export const searchKatalog = async (
  query: string,
  kategori?: string,
  idPembeli?: number | string
): Promise<SearchKatalogResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const params = new URLSearchParams();
  if (query) params.append('q', query);
  if (kategori && kategori !== 'all') params.append('kategori', kategori);
  if (idPembeli) params.append('idPembeli', String(idPembeli));

  const response = await fetch(`/api/katalog/search?${params.toString()}`, { headers });
  const data = (await safeParseJson(response)) as SearchKatalogResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal mencari menu.', response.status, data);
  }
  return data;
};

export const getDetailMenuKatalog = async (idMenu: number): Promise<MenuResponse> => {
  const response = await fetch(`/api/katalog/menu/${idMenu}`);
  const data = (await safeParseJson(response)) as MenuResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat detail menu.', response.status, data);
  }
  return data;
};

export const getDaftarTokoKatalog = async (): Promise<{ success: boolean; data: StoreProfile[] }> => {
  const response = await fetch('/api/katalog/toko');
  const data = (await safeParseJson(response)) as { success: boolean; data: StoreProfile[] };
  if (!response.ok || data.success === false) {
    throw new ApiError('Gagal memuat daftar toko.', response.status, data);
  }
  return data;
};

export interface MasukanItemKeranjangResponse {
  success: boolean;
  message: string;
  data?: {
    idKeranjang: number;
    idItemKeranjang: number;
    idMenu: number;
    namaMenu: string;
    hargaSatuan: number;
    jumlah: number;
    totalHarga: number;
  };
}

/**
 * Flow 3 Sequence Diagram:
 * halaman_detail_menu -> katalog_controller: masukan item ke keranjang
 * Response: tampilkan pesan "Menu telah ditambahkan ke keranjang"
 */
export const masukanItemKeKeranjang = async (
  idMenu: number | string,
  jumlah: number = 1,
  idPembeli?: number | string
): Promise<MasukanItemKeranjangResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const numericId =
    typeof idMenu === 'number'
      ? idMenu
      : parseInt(String(idMenu).replace(/\D/g, ''), 10) || idMenu;

  const response = await fetch('/api/katalog/keranjang', {
    method: 'POST',
    headers,
    body: JSON.stringify({ idMenu: numericId, jumlah, idPembeli }),
  });

  const data = (await safeParseJson(response)) as MasukanItemKeranjangResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memasukkan menu ke keranjang.', response.status, data);
  }
  return data;
};

export interface CartDbItem {
  idPenjual: number;
  statusToko: boolean;
  statusAktif: boolean;
  id: string;
  idItemKeranjang: number;
  idMenu: number;
  name: string;
  price: number;
  qty: number;
  subtotal: number;
  imageUrl?: string;
  restaurant?: string;
  stok?: number;
  isAvailable?: boolean;
}

export interface CartDbResponse {
  success: boolean;
  message?: string;
  data: {
    idKeranjang: number;
    idPembeli: number;
    totalHarga: number;
    items: CartDbItem[];
  };
}

export const getKeranjang = async (idPembeli?: number | string): Promise<CartDbResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const query = idPembeli ? `?idPembeli=${idPembeli}` : '';
  const response = await fetch(`/api/keranjang${query}`, { headers });
  const data = (await safeParseJson(response)) as CartDbResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat keranjang.', response.status, data);
  }
  return data;
};

export const updateItemKeranjangByMenu = async (
  idMenu: number | string,
  jumlah: number,
  idPembeli?: number | string
) => {
  const token = tokenSesi;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const numericId =
    typeof idMenu === 'number'
      ? idMenu
      : parseInt(String(idMenu).replace(/\D/g, ''), 10) || idMenu;

  const response = await fetch(`/api/keranjang/menu/${numericId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ idMenu: numericId, jumlah, idPembeli }),
  });
  const data = await safeParseJson<{ success: boolean; message?: string }>(response);
  if (!response.ok || !data.success) {
    throw new ApiError(data.message || 'Gagal mengubah jumlah menu.', response.status, data);
  }
  return data;
};

export const getVoucherAktif = async () => {
  const response = await fetch('/api/pemesanan/vouchers');
  const data = await safeParseJson<{ success: boolean; data: any[]; message?: string }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat daftar voucher.', response.status, data);
  }
  return data;
};

export const validasiVoucherPembeli = (
  payload: {
    idVoucher?: number;
    kodeVoucher: string;
    items: Array<{ idMenu: number | string; qty: number }>;
  }
) =>
  menuRequest<VoucherCheckoutValidationResponse>(
    '/api/voucher/validate',
    'POST',
    payload
  );

export const getVoucherPenjual = () =>
  menuRequest<VoucherKelolaResponse>('/api/voucher', 'GET');

export const getDetailVoucherPenjual = (idVoucher: number) =>
  menuRequest<VoucherKelolaResponse>(`/api/voucher/${idVoucher}`, 'GET');

export const tambahVoucherPenjual = (payload: VoucherKelolaPayload) =>
  menuRequest<VoucherKelolaResponse>('/api/voucher', 'POST', payload);

export const perbaruiVoucherPenjual = (idVoucher: number, payload: VoucherKelolaPayload) =>
  menuRequest<VoucherKelolaResponse>(`/api/voucher/${idVoucher}`, 'PUT', payload);

export const aturStatusVoucherPenjual = (idVoucher: number, statusAktif: boolean) =>
  menuRequest<VoucherKelolaResponse>(`/api/voucher/${idVoucher}/status`, 'PATCH', { statusAktif });

export const hapusVoucherPenjual = (idVoucher: number) =>
  menuRequest<VoucherKelolaResponse>(`/api/voucher/${idVoucher}`, 'DELETE');

export const hapusItemKeranjang = async (idItemKeranjang: number | string) => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api/keranjang/item/${idItemKeranjang}`, {
    method: 'DELETE',
    headers,
  });
  return safeParseJson(response);
};

export const gantiIsiKeranjang = (items: Array<{ menuId: string; qty: number }>) =>
  menuRequest<{ success: boolean }>('/api/keranjang', 'PUT', {
    items: items.map(({ menuId, qty }) => ({ menuId, qty })),
  });

export const kosongkanKeranjang = async () => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch('/api/keranjang', {
    method: 'DELETE',
    headers,
  });
  return safeParseJson(response);
};

export const lewatiPreferensiMakanan = async (): Promise<{ success: boolean; message: string }> => {
  return menuRequest<{ success: boolean; message: string }>(
    '/api/halaman-preferensi-makanan/lewati',
    'POST',
    {}
  );
};

export interface PreferenceResponse {
  success: boolean;
  message: string;
  data: UserPreferences & {
    idPreferensi: number;
    idPembeli: number;
    updatedAt: string;
  };
}

export const simpanPreferensiMakanan = async (
  preferences: UserPreferences
): Promise<PreferenceResponse> => {
  const token = tokenSesi;
  if (!token) {
    throw new Error('Sesi Pembeli tidak ditemukan. Silakan login kembali.');
  }

  const response = await fetch('/api/halaman-preferensi-makanan', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(preferences),
  });
  const data = (await safeParseJson(response)) as PreferenceResponse;

  if (!response.ok || data.success === false) {
    throw new Error(data.message || 'Gagal menyimpan preferensi makanan.');
  }

  return data;
};

export interface RiwayatPesananItem {
  id: string;
  idPesanan: number;
  orderNumber: string;
  orderTime: string;
  tanggalPemesanan: string;
  status: 'selesai' | 'dimasak' | 'diantar' | 'batal';
  statusPesananDb: string;
  restaurant: string;
  restaurantAddress?: string;
  idPenjual: number;
  items: Array<{
    id: string;
    menuId: string;
    idMenu: number;
    name: string;
    price: number;
    qty: number;
    subtotal: number;
    imageUrl?: string;
    restaurant?: string;
  }>;
  subtotal: number;
  shippingFee: number;
  serviceFee: number;
  discount: number;
  total: number;
  paymentMethod: string;
  statusPembayaran: string;
  address: {
    label: string;
    street: string;
    details?: string;
  };
  review?: {
    idUlasan: number;
    rating: number;
    komentar: string;
    fotoUlasan?: string;
    tanggalUlasan?: string;
  } | null;
}

export interface RiwayatPesananResponse {
  success: boolean;
  message?: string;
  data: RiwayatPesananItem[];
}

export const getRiwayatPesanan = async (): Promise<RiwayatPesananResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch('/api/pemesanan/riwayat', { headers });
  const data = (await safeParseJson(response)) as RiwayatPesananResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat riwayat pesanan.', response.status, data);
  }
  return data;
};

export interface KirimUlasanPayload {
  idPesanan: number;
  rating: number;
  komentar?: string;
  tags?: string[];
  fotoUlasan?: string;
  idPembeli?: number;
}

export interface KirimUlasanResponse {
  success: boolean;
  message: string;
  data: {
    idUlasan: number;
    idPesanan: number;
    idPenjual: number;
    rating: number;
    komentar: string | null;
    fotoUlasan?: string | null;
    rekapitulasiRating: {
      toko: {
        idPenjual: number;
        rataRata: number;
        totalUlasan: number;
      };
      menu: Array<{
        idMenu: number;
        namaMenu: string;
        rataRata: number;
        totalUlasan: number;
      }>;
    };
  };
}

export const kirimUlasan = async (
  payload: KirimUlasanPayload
): Promise<KirimUlasanResponse> => {
  const token = tokenSesi;
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch('/api/ulasan', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await safeParseJson(response)) as KirimUlasanResponse;
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal mengirim ulasan.', response.status, data);
  }
  return data;
};

export interface StatistikUlasanToko {
  rataRataRating: number;
  totalUlasan: number;
}

export const getStatistikUlasanToko = async (idPenjual: number | string, signal?: AbortSignal) => {
  const response = await fetch(`/api/ulasan/toko/${encodeURIComponent(idPenjual)}`, { signal });
  const hasil = await safeParseJson<{
    success: boolean;
    message?: string;
    data?: { statistik: StatistikUlasanToko };
  }>(response);
  if (!response.ok || !hasil.success || !hasil.data?.statistik) {
    throw new ApiError(hasil.message || 'Gagal memuat rating restoran.', response.status, hasil);
  }
  return hasil.data.statistik;
};

export const getUlasanPesanan = async (idPesanan: number) => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`/api/ulasan/pesanan/${idPesanan}`, { headers });
  return safeParseJson(response);
};

export interface KonteksUlasanPesanan {
  idPesanan: number;
  idPenjual: number;
  statusPesanan: string;
  orderNumber: string;
  namaToko: string;
  items: Array<{
    idMenu: number;
    namaMenu: string;
    jumlah: number;
    fotoUrl?: string | null;
  }>;
  sudahDiulas: boolean;
  review?: {
    idUlasan: number;
    rating: number;
    komentar: string | null;
    fotoUlasan?: string | null;
    tanggalUlasan?: string;
  } | null;
}

export const getKonteksUlasanPesanan = async (idPesanan: number) => {
  const token = tokenSesi;
  const headers: HeadersInit = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`/api/ulasan/pesanan/${idPesanan}/konteks`, { headers });
  const data = await safeParseJson<{
    success: boolean;
    message?: string;
    data: KonteksUlasanPesanan;
  }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat konteks ulasan.', response.status, data);
  }
  return data;
};

export const postJson = async <TResponse, TPayload>(
  endpoint: string,
  payload: TPayload
): Promise<TResponse> => {
  const token = tokenSesi;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = (await safeParseJson(response)) as TResponse & {
    success?: boolean;
    message?: string;
  };

  if (!response.ok || data.success === false) {
    throw new ApiError(
      data.message || 'Permintaan ke server gagal.',
      response.status,
      data
    );
  }

  return data;
};

const requestRegistration = <TPayload>(
  endpoint: string,
  payload: TPayload
): Promise<AuthResponse> =>
  postJson<AuthResponse, TPayload>(`/api/auth/register/${endpoint}`, payload);

export const registerPembeli = (payload: BuyerRegistrationPayload) =>
  requestRegistration('pembeli', payload);

export const registerPenjual = (
  payload: SellerRegistrationPayload,
  files: SellerLegalFiles
) => {
  const formData = new FormData();
  Object.entries(payload).forEach(([key, value]) => formData.append(key, value));
  formData.append('nibFile', files.nib);
  formData.append('ktpFile', files.ktp);
  formData.append('npwpFile', files.npwp);

  return fetch('/api/auth/register/penjual', {
    method: 'POST',
    body: formData,
  }).then(async (response) => {
    const data = (await safeParseJson(response)) as AuthResponse;
    if (!response.ok || data.success === false) {
      throw new Error(data.message || 'Registrasi penjual gagal.');
    }
    return data;
  });
};

export interface PreferenceResponse {
  success: boolean;
  message: string;
  data: UserPreferences & {
    idPreferensi: number;
    idPembeli: number;
    updatedAt: string;
  };
}



type ResetPasswordPayload = {
  email: string;
  role: 'Pembeli' | 'Penjual';
};

type VerifyOtpPayload = ResetPasswordPayload & {
  kodeOtp: string;
};

type SavePasswordPayload = ResetPasswordPayload & {
  resetToken: string;
  newPassword: string;
};

type ResetPasswordResponse = AuthResponse & {
  resetToken?: string;
};

export const requestPasswordReset = (payload: ResetPasswordPayload) =>
  postJson<ResetPasswordResponse, ResetPasswordPayload>(
    '/api/auth/password-reset/request',
    payload
  );

export const resendPasswordResetOtp = (payload: ResetPasswordPayload) =>
  postJson<ResetPasswordResponse, ResetPasswordPayload>(
    '/api/auth/password-reset/resend',
    payload
  );

export const verifyPasswordResetOtp = (payload: VerifyOtpPayload) =>
  postJson<ResetPasswordResponse, VerifyOtpPayload>(
    '/api/auth/password-reset/verify',
    payload
  );

export const saveNewPassword = (payload: SavePasswordPayload) =>
  postJson<ResetPasswordResponse, SavePasswordPayload>(
    '/api/auth/password-reset/reset',
    payload
  );

export const bacaDokumenLegalitas = async (
  ktpFile: File,
  npwpFile: File,
  nibFile: File
): Promise<LegalitasOcrResponse> => {
  const formData = new FormData();
  formData.append('ktpFile', ktpFile);
  formData.append('npwpFile', npwpFile);
  formData.append('nibFile', nibFile);

  const response = await fetch('/api/dokumen/baca/legalitas', {
    method: 'POST',
    body: formData,
  });
  const data = (await safeParseJson(response)) as LegalitasOcrResponse;

  if (!response.ok || data.success === false) {
    throw new Error(data.message || 'Gagal membaca dokumen legalitas.');
  }
  return data;
};

// =============================================================================
// PEMESANAN & LAYANAN PEMBAYARAN MIDTRANS (SEQUENCE DIAGRAM PEMBAYARAN)
// =============================================================================

export interface PesananItemPayload {
  idMenu?: number | string;
  menuId?: number | string;
  id?: number | string;
  name: string;
  price: number;
  qty: number;
}

export interface PesananPayload {
  idPembeli?: number;
  idPenjual?: number;
  idVoucher?: number;
  items: PesananItemPayload[];
  alamatPengantaran: string;
  kodeVoucher?: string;
  metodePembayaran: string;
  ongkir?: number;
  catatan?: string;
}

export interface PesananData {
  idPesanan: number;
  orderNumber?: string;
  idPembayaran: number;
  orderId: string;
  totalBayar: number;
  totalHargaItem: number;
  totalDiskon: number;
  biayaOngkir: number;
  metodePembayaran: string;
  statusPesanan: string;
  statusPembayaran: string;
  batasKonfirmasiAt?: string | null;
  snapToken?: string;
  redirectUrl?: string;
}

export interface PesananResponse {
  success: boolean;
  message: string;
  data: PesananData;
}

export interface PenjualOrderItem {
  id: string;
  idPesanan: number;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  catatan?: string;
  items: { idDetailPesanan?: number; idMenu: number; name: string; qty: number; modifier: string; price: number; subtotal: number }[];
  totalPrice: number;
  discount: number;
  remainingSeconds: number;
  paymentExpiresAt?: string | null;
  paymentRemainingSeconds?: number | null;
  batasKonfirmasiAt?: string | null;
  statusPesanan: string;
  podImageUrl?: string | null;
  catatanPengantaran?: string | null;
  buktiDiunggahPada?: string | null;
  metodePembayaran: string;
  statusPembayaran: string;
  paymentType: string;
  isCOD: boolean;
  orderTime: string;
  tanggalPemesanan?: string;
}

const getAuthHeaders = (): HeadersInit => {
  const token = tokenSesi;
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
};

export type PeriodeLaporanPenjualan = 'harian' | 'mingguan' | 'bulanan';

export interface LaporanPenjualanData {
  periode: PeriodeLaporanPenjualan;
  totalPendapatan: number;
  saldoDompet: number;
  jumlahPesanan: number;
  totalMenuTerjual: number;
  menuTerlaris: Array<{
    idMenu: number;
    namaMenu: string;
    jumlahTerjual: number;
    pendapatan: number;
  }>;
  trenPenjualan: Array<{
    label: string;
    jumlahPesanan: number;
    totalPendapatan: number;
  }>;
}

export const getLaporanPenjualan = async (
  periode: PeriodeLaporanPenjualan
): Promise<LaporanPenjualanData> => {
  const response = await fetch(
    `/api/laporan-penjualan?periode=${encodeURIComponent(periode)}`,
    { headers: getAuthHeaders() }
  );
  const data = await safeParseJson<{
    success: boolean;
    message?: string;
    data: LaporanPenjualanData;
  }>(response);

  if (!response.ok || data.success === false) {
    throw new ApiError(
      data.message || 'Gagal memuat laporan penjualan.',
      response.status,
      data
    );
  }
  return data.data;
};

export const buatPesanan = (payload: PesananPayload) =>
  postJson<PesananResponse, PesananPayload>('/api/pemesanan', payload);

export const konfirmasiPembayaranSelesai = (
  idPesanan: number,
  midtransResult?: unknown
) => {
  const { transaction_id, order_id } = (midtransResult || {}) as { transaction_id?: string; order_id?: string };
  return postJson<
    {
      success: boolean;
      message: string;
      data: {
        idPesanan: number;
        orderNumber: string;
        statusPembayaran: string;
        statusPesanan: string;
        batasKonfirmasiAt?: string | null;
      };
    },
    { midtransResult?: unknown }
  >(`/api/pembayaran/selesai/${idPesanan}`, { midtransResult: { transaction_id, order_id } });
};

export const getStatusPesanan = async (idPesanan: number) => {
  const response = await fetch(`/api/pemesanan/${idPesanan}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; data: any }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError('Gagal memuat status pesanan.', response.status, data);
  }
  return data;
};

export interface FormBuktiPengantaranInfo {
  idPesanan: number;
  orderNumber: string;
  statusPesanan: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  catatan?: string;
  totalHarga: number;
  metodePembayaran: string;
  statusPembayaran: string;
  bolehUnggahBukti: boolean;
  allowedFormats: string[];
  maxFileSizeBytes: number;
  maxFileSizeMb: number;
  existingBukti?: {
    idBukti: number;
    namaFile: string;
    pathFile: string;
    mimeType: string;
    ukuranBerkas: number;
    catatanPengantaran?: string | null;
    diunggahPada: string;
  } | null;
}

export interface UnggahBuktiData {
  idBukti: number | null;
  idPesanan: number;
  orderNumber: string;
  statusPesanan: string;
  bukti: {
    namaFile: string;
    pathFile: string;
    mimeType: string;
    ukuranBerkas: number;
    catatanPengantaran?: string | null;
  };
  tracking?: TrackingPesananData | null;
}

/**
 * Form Bukti Pengantaran Controller Endpoints (/api/form-bukti-pengantaran):
 * - requestFormBukti(idPesanan): GET /api/form-bukti-pengantaran/:idPesanan
 * - unggah_bukti(file, idPesanan): POST /api/form-bukti-pengantaran/:idPesanan/unggah
 */
export const requestFormBukti = async (idPesanan: number) => {
  const response = await fetch(`/api/form-bukti-pengantaran/${idPesanan}`, {
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson<{
    success: boolean;
    message?: string;
    data: FormBuktiPengantaranInfo;
  }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal membuka form bukti pengantaran.', response.status, data);
  }
  return data;
};

export const unggahBuktiPengantaran = async (
  idPesanan: number,
  file: File,
  catatanPengantaran?: string
) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('idPesanan', String(idPesanan));
  if (catatanPengantaran) {
    formData.append('catatanPengantaran', catatanPengantaran);
  }

  const response = await fetch(`/api/form-bukti-pengantaran/${idPesanan}/unggah`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: formData,
  });
  const data = await safeParseJson<{
    success: boolean;
    message: string;
    detail?: string;
    data: UnggahBuktiData;
  }>(response);

  if (!response.ok || data.success === false) {
    throw new ApiError(
      data.message || 'Format/Ukuran Berkas Tidak Sesuai',
      response.status,
      data
    );
  }
  return data;
};

export const cekStatusPembayaran = async (idPesanan: number) => {
  const response = await fetch(`/api/pembayaran/status/${idPesanan}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; data: any }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError('Gagal memeriksa status pembayaran.', response.status, data);
  }
  return data;
};

export const getPesananAktifPembeli = async (idPembeli?: number | string) => {
  const query = idPembeli ? `?idPembeli=${idPembeli}` : '';
  const response = await fetch(`/api/pesanan/pembeli/aktif${query}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; data: any }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError('Gagal memuat pesanan aktif pembeli.', response.status, data);
  }
  return data;
};

export const getPesananPenjual = async (idPenjual?: number | string) => {
  const query = idPenjual ? `?idPenjual=${idPenjual}` : '';
  const response = await fetch(`/api/pesanan/penjual${query}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; message?: string; data: PenjualOrderItem[] }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat daftar pesanan penjual.', response.status, data);
  }
  return data;
};

/**
 * Main Flow Sequence Diagram:
 * halaman_dashboard_penjual -> pesanan_controller: konfirmasi_pesanan(idPesanan)
 */
export const konfirmasiPesananPenjual = (idPesanan: number) =>
  postJson<{
    success: boolean;
    message: string;
    data: {
      idPesanan: number;
      orderNumber: string;
      statusPesanan: string;
      timerStopped: boolean;
      timerMessage?: string;
    };
  }, Record<string, never>>(`/api/pesanan/${idPesanan}/konfirmasi`, {});

export const tolakPesananPenjual = (idPesanan: number) =>
  postJson<{
    success: boolean;
    message: string;
    data: { idPesanan: number; statusPesanan: string };
  }, Record<string, never>>(`/api/pesanan/${idPesanan}/tolak`, {});

export const tandaiPesananDiantar = (idPesanan: number) =>
  postJson<{ success: boolean; message: string; data: any }, Record<string, never>>(
    `/api/pesanan/${idPesanan}/siap-diantar`,
    {}
  );

/**
 * Tracking Pesanan Controller Endpoints (/api/tracking):
 * - Top Flow: getStatusPesanan(idPesanan) -> progress bar (Dibuat - Disiapkan - Diantar - Selesai)
 * - Bottom Flow: perbaruiStatusPesananTracking(idPesanan, 'Sedang Diantar')
 */
export const getStatusPesananTracking = async (idPesanan: number) => {
  const response = await fetch(`/api/tracking/${idPesanan}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; message?: string; data: TrackingPesananData }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat status tracking pesanan.', response.status, data);
  }
  return data;
};

export const getPesananAktifTracking = async (idPembeli?: number | string) => {
  const query = idPembeli ? `?idPembeli=${idPembeli}` : '';
  const response = await fetch(`/api/tracking/pembeli/aktif${query}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; message?: string; data: TrackingPesananData | null }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memuat tracking pesanan aktif pembeli.', response.status, data);
  }
  return data;
};

export const perbaruiStatusPesananTracking = async (idPesanan: number, statusBaru: string) => {
  const response = await fetch(`/api/tracking/${idPesanan}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ statusBaru }),
  });
  const data = await safeParseJson<{ success: boolean; message: string; data: TrackingPesananData }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError(data.message || 'Gagal memperbarui status pesanan terkini.', response.status, data);
  }
  return data;
};

export const selesaikanPesananPembeli = (idPesanan: number, ditolakCod = false) =>
  postJson<{ success: boolean; message: string; data: any }, { ditolakCod: boolean }>(
    `/api/pesanan/${idPesanan}/selesai`,
    { ditolakCod }
  );

export const konfirmasiPesananDiterima = (idPesanan: number) =>
  postJson<{ success: boolean; message: string; data: any }, Record<string, never>>(
    `/api/pesanan/${idPesanan}/konfirmasi-diterima`,
    {}
  );

export const simulasiWaktuHabis = (idPesanan: number) =>
  postJson<{ success: boolean; message: string; data: any }, Record<string, never>>(
    `/api/pesanan/${idPesanan}/simulasi-waktu-habis`,
    {}
  );

export const getNotifikasiPengguna = async (role?: 'Pembeli' | 'Penjual', idUser?: number | string) => {
  const params = new URLSearchParams();
  if (role) params.append('role', role);
  if (idUser) params.append('idUser', String(idUser));
  const query = params.toString() ? `?${params.toString()}` : '';
  const response = await fetch(`/api/pesanan/notifikasi${query}`, { headers: getAuthHeaders() });
  const data = await safeParseJson<{ success: boolean; data: NotifikasiItem[]; unreadCount: number }>(response);
  if (!response.ok || data.success === false) {
    throw new ApiError('Gagal memuat notifikasi.', response.status, data);
  }
  return data;
};

export const tandaiNotifikasiDibaca = async (
  idNotifikasi?: number,
  role?: 'Pembeli' | 'Penjual',
  idUser?: number | string
) => {
  const response = await fetch('/api/pesanan/notifikasi/baca', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ idNotifikasi, role, idUser }),
  });
  return safeParseJson<{ success: boolean; message: string }>(response);
};

const apiClient = {
  getMenus,
  tambahMenu,
  updateMenu,
  toggleMenuStatus,
  hapusMenu,
  cekStatusMenu,
  getStatusToko,
  ubahStatusToko,
  toggleStokMenu: toggleMenuStatus,
  getProfil: getProfilPengguna,
  getKatalog,
  searchKatalog,
  getDetailMenuKatalog,
  getDaftarTokoKatalog,
  masukanItemKeKeranjang,
  getKeranjang,
  updateItemKeranjangByMenu,
  hapusItemKeranjang,
  kosongkanKeranjang,
  gantiIsiKeranjang,
  getVoucherAktif,
  validasiVoucherPembeli,
  simpanPreferensiMakanan,
  lewatiPreferensiMakanan,
  getRiwayatPesanan,
  kirimUlasan,
  getStatistikUlasanToko,
  getUlasanPesanan,
  getKonteksUlasanPesanan,
  uploadFotoMenu,
  buatPesanan,
  konfirmasiPembayaranSelesai,
  getStatusPesanan,
  getStatusPesananTracking,
  getPesananAktifTracking,
  perbaruiStatusPesananTracking,
  requestFormBukti,
  unggahBuktiPengantaran,
  unggah_bukti: unggahBuktiPengantaran,
  cekStatusPembayaran,
  getPesananAktifPembeli,
  getPesananPenjual,
  konfirmasiPesananPenjual,
  tolakPesananPenjual,
  tandaiPesananDiantar,
  selesaikanPesananPembeli,
  konfirmasiPesananDiterima,
  simulasiWaktuHabis,
  getNotifikasiPengguna,
  tandaiNotifikasiDibaca,
};

export default apiClient;


