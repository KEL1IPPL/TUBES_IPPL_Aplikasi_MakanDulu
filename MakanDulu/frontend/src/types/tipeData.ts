export type UserRole = 'Pembeli' | 'Penjual' | null;

export type PembeliTab = 'katalog' | 'keranjang' | 'tracking' | 'riwayat' | 'voucher';
export type PenjualTab = 'pesanan' | 'stok' | 'dashboard' | 'voucher' | 'laporan';
export type ActiveTab = PembeliTab | PenjualTab | 'portal';

export interface MenuItem {
  idPenjual?: number;
  statusToko?: boolean;
  statusAktif?: boolean;
  id: string;
  name: string;
  restaurant: string;
  distance: string;
  price: number;
  rating: number;
  reviewCount: string;
  tag: string;
  tagColor?: 'primary' | 'secondary' | 'tertiary';
  tasteCategory: string[];
  category: string;
  description: string;
  imageUrl: string;
  isAvailable: boolean;
  stok?: number;
  salesCount?: string;
  modifier?: string;
}

export interface Voucher {
  id: string;
  idVoucher?: number;
  idPenjual?: number;
  code: string;
  title: string;
  description: string;
  discountType: 'percentage' | 'fixed' | 'shipping';
  discountValue: number;
  minSpend: number;
  maxDiscount?: number;
  expiryDate: string;
  tag: string;
  storeExclusive?: string;
  kuota?: number;
  isActive?: boolean;
  validatedSubtotal?: number;
  validatedDiscount?: number;
}

export interface StoreProfile {
  idPenjual: number;
  statusToko: boolean;
  id: string;
  name: string;
  tagline: string;
  cuisineType: string;
  rating: number;
  reviewCount: string;
  distance: string;
  deliveryTime: string;
  address: string;
  openingHours: string;
  bannerUrl: string;
  logoUrl: string;
  promoText: string;
  description: string;
  verified: boolean;
}

export interface CartItem {
  idPenjual?: number;
  statusToko?: boolean;
  statusAktif?: boolean;
  id: string;
  menuId: string;
  name: string;
  price: number;
  qty: number;
  sublabel: string;
  restaurant: string;
  stok?: number;
  isAvailable?: boolean;
}

export interface DeliveryAddress {
  label: string;
  street: string;
  details: string;
  notes: string;
}

export type PaymentMethod = 'ewallet' | 'bank_va' | 'cod';
export type EWalletProvider = 'GoPay' | 'DANA' | 'OVO';
export type BankProvider = 'Bank BCA' | 'Bank BNI' | 'Bank Mandiri' | 'Bank Lainnya';

declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        callbacks?: {
          enabledPayments?: string[];
          onSuccess?: (result: any) => void;
          onPending?: (result: any) => void;
          onError?: (error: any) => void;
          onClose?: () => void;
        }
      ) => void;
    };
  }
}

export interface OrderSuccessMeta {
  idPesanan?: number;
  orderNumber?: string;
  midtransOrderId?: string;
  statusPesanan?: string;
  statusPembayaran?: string;
  snapToken?: string | null;
  batasKonfirmasiAt?: string | null;
  catatan?: string;
  totalBayar?: number;
  totalHargaItem?: number;
  totalDiskon?: number;
  biayaOngkir?: number;
  kodeVoucher?: string;
}

export interface NotifikasiItem {
  idNotifikasi: number;
  penerimaRole: 'Pembeli' | 'Penjual';
  idPenerima: number;
  idPesanan?: number | null;
  judul: string;
  pesan: string;
  tipe: string;
  sudahDibaca: boolean;
  createdAt: string;
}

export interface TrackingProgressStep {
  key: 'dibuat' | 'disiapkan' | 'diantar' | 'selesai';
  label: string;
  done: boolean;
  active: boolean;
}

export interface TrackingProgressBar {
  currentStage: string;
  progressPersen: number;
  isCancelled: boolean;
  steps: TrackingProgressStep[];
}

export interface OrderRecord {
  id: string;
  idPesanan?: number;
  orderNumber: string;
  midtransOrderId?: string;
  snapToken?: string | null;
  items: CartItem[];
  subtotal: number;
  shippingFee: number;
  serviceFee: number;
  discount: number;
  total: number;
  kodeVoucher?: string | null;
  paymentMethod: PaymentMethod;
  selectedProvider?: string;
  statusPembayaran?: string;
  paymentExpiresAt?: string | null;
  statusPesananDb?: string;
  progressBar?: TrackingProgressBar;
  batasKonfirmasiAt?: string | null;
  catatan?: string;
  address: DeliveryAddress;
  status:
    | 'menunggu_pembayaran'
    | 'menunggu_konfirmasi'
    | 'dimasak'
    | 'diantar'
    | 'menunggu_konfirmasi_pembeli'
    | 'selesai'
    | 'dibatalkan'
    | 'ditolak_cod'
    | 'auto_batal_10mnt';
  rejectionReason?: string;
  orderTime: string;
  estimatedDeliveryTime: string;
  driverName: string;
  driverPhone: string;
  driverPlate: string;
  driverRating: number;
  podImageUrl?: string;
  catatanPengantaran?: string | null;
  merchantTimerSeconds: number;
}

export interface UserPreferences {
  tastes: string[];
  categories: string[];
  dietary: string[];
}

export interface UserProfile {
  id?: number | string;
  name: string;
  email: string;
  phone: string;
  address: string;
  role: 'Pembeli' | 'Penjual';
  balance?: number;
  registeredAt?: string;
  storeName?: string;
  ownerName?: string;
  nibNumber?: string;
  ktpNumber?: string;
  npwpNumber?: string;
  preferences?: UserPreferences;
}

// Alias dalam Bahasa Indonesia
export type PeranPengguna = UserRole;
export type TabPembeli = PembeliTab;
export type TabPenjual = PenjualTab;
export type ItemMenu = MenuItem;
export type ItemKeranjang = CartItem;
export type ProfilTokoTipe = StoreProfile;
export type AlamatPengiriman = DeliveryAddress;
export type MetodePembayaran = PaymentMethod;
export type PenyediaEWallet = EWalletProvider;
export type PenyediaBank = BankProvider;
export type CatatanPesanan = OrderRecord;
export type PreferensiPengguna = UserPreferences;
export type ProfilPengguna = UserProfile;
