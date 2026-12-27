import React, { useState, useEffect, useRef } from 'react';
import {
  UserRole,
  CartItem,
  DeliveryAddress,
  PaymentMethod,
  OrderRecord,
  OrderSuccessMeta,
  NotifikasiItem,
  PembeliTab,
  PenjualTab,
  UserProfile,
  UserPreferences,
  MenuItem,
  StoreProfile
} from './types/tipeData';
import { useStatusToko, ketersediaanMenu } from './utils/statusToko';
import { POD_PHOTO_URL } from './data/assets';
import {
  muatDariPenyimpanan,
  simpanKePenyimpanan,
  resetSemuaPenyimpanan,
  hapusDataTersinkronDatabase,
  KUNCI_STORAGE
} from './utils/penyimpananLokal';
import { NavigasiAtas } from './components/NavigasiAtas';
import { HalamanPilihPeran } from './components/halaman_utama';
import AlurAutentikasiPeran from './views/AlurAutentikasiPeran';
import { ModalAlamat } from './components/ModalAlamat';
import { ModalPreferensi } from './components/ModalPreferensi';
import { ModalProfil } from './components/ModalProfil';
import { HalamanCheckout } from './views/HalamanCheckout';
import { KeranjangPembeli } from './views/KeranjangPembeli';
import { HalamanStatusPesananPembeli } from './components/halaman_status_pesanan_pembeli';
import HalamanRiwayatPesanan from './components/halaman_riwayat_pesanan';
import HalamanDashboardPenjual from './components/halaman_dashboard_penjual';
import HalamanPesananPenjual from './components/halaman_pesanan_penjual';
import HalamanKelolaMenu from './components/halaman_kelola_menu';
import HalamanKelolaVoucher from './components/halaman_kelola_voucher';
import HalamanLaporanPenjualan from './components/halaman_laporan_penjualan';
import { ProfilToko } from './views/ProfilToko';
import { usePreferensiMakanan } from './hooks/usePreferensiMakanan';
import apiClient, {
  getMenus,
  MenuApiItem,
  StatusMenuItem,
  akhiriSesi,
  TrackingPesananData,
} from './services/apiClient';

// Notifikasi lama di database masih bisa memuat kode pesanan.
const tanpaNomorPesanan = (teks: string) => teks.replace(/#?MKD?-\d+\b/gi, '').replace(/ {2,}/g, ' ').trim();

const ALAMAT_KOSONG: DeliveryAddress = {
  label: 'Rumah',
  street: '',
  details: '',
  notes: '',
};

const PREFERENSI_KOSONG: UserPreferences = {
  tastes: [],
  categories: [],
  dietary: [],
};

const buatOrderRecordDariTracking = (
  data: TrackingPesananData,
  alamatFallback: DeliveryAddress
): OrderRecord => {
  const statusRaw = String(data.statusPesanan || '').toLowerCase();
  const metodePembayaran = String(data.metodePembayaran || 'E-Wallet (GoPay)');
  const metodeLower = metodePembayaran.toLowerCase();
  const isCOD = metodeLower.includes('cod') && !metodeLower.includes('non-cod');
  const paymentMethod: PaymentMethod = isCOD
    ? 'cod'
    : metodeLower.includes('bank')
    ? 'bank_va'
    : 'ewallet';
  let status: OrderRecord['status'];

  if (statusRaw.includes('menunggu pembayaran')) status = 'menunggu_pembayaran';
  else if (statusRaw.includes('menunggu konfirmasi pembeli')) status = 'menunggu_konfirmasi_pembeli';
  else if (statusRaw.includes('menunggu konfirmasi')) status = 'menunggu_konfirmasi';
  else if (
    statusRaw.includes('sedang disiapkan') ||
    statusRaw.includes('disiapkan') ||
    statusRaw.includes('diterima')
  ) {
    status = 'dimasak';
  } else if (statusRaw.includes('antar')) status = 'diantar';
  else if (statusRaw.includes('selesai')) status = 'selesai';
  else if (statusRaw.includes('dibatalkan otomatis')) status = 'auto_batal_10mnt';
  else if (statusRaw.includes('batal')) status = 'dibatalkan';
  else status = 'menunggu_konfirmasi';

  const items = (data.items || []).map((item) => ({
    id: `c-${item.idDetailPesanan}`,
    menuId: `menu-${item.idMenu}`,
    name: item.namaMenu,
    price: Number(item.hargaSatuan),
    qty: Number(item.jumlah),
    sublabel: item.modifier || 'Rasa Autentik Gurih',
    restaurant: data.namaToko || 'Mitra MakanDulu',
  }));
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const total = Number(data.totalBayar ?? data.totalHarga ?? 0);
  const discount = Number(data.totalDiskon || 0);
  const extraCost = Math.max(0, total + discount - subtotal);
  const serviceFee = extraCost >= 2000 ? 2000 : 0;
  const orderTime = data.tanggalPemesanan
    ? new Date(data.tanggalPemesanan).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      }) + ' WIB'
    : 'Baru saja';

  return {
    id: `ord-${data.idPesanan}`,
    idPesanan: data.idPesanan,
    orderNumber: data.orderNumber || `MKD-${String(data.idPesanan).padStart(5, '0')}`,
    midtransOrderId: data.midtransOrderId || undefined,
    snapToken: data.snapToken || undefined,
    items,
    subtotal,
    shippingFee: Math.max(0, extraCost - serviceFee),
    serviceFee,
    discount,
    total,
    kodeVoucher: data.kodeVoucher || null,
    paymentMethod,
    selectedProvider: metodePembayaran,
    statusPembayaran: data.statusPembayaran || undefined,
    paymentExpiresAt: data.paymentExpiresAt || null,
    statusPesananDb: data.statusPesanan,
    progressBar: data.progressBar,
    batasKonfirmasiAt: data.batasKonfirmasiAt,
    catatan: data.catatan || undefined,
    address: {
      label: 'Alamat Pengantaran',
      street: data.alamatPengantaran || alamatFallback.street,
      details: '',
      notes: data.catatan || '',
    },
    status,
    orderTime,
    estimatedDeliveryTime: '15-20 Menit',
    driverName: 'Pak Ahmad Fauzi',
    driverPhone: '0812-9876-5432',
    driverPlate: 'B 4821 KOP',
    driverRating: 4.9,
    podImageUrl: data.podImageUrl || data.buktiPengantaran?.pathFile || POD_PHOTO_URL,
    catatanPengantaran: data.buktiPengantaran?.catatanPengantaran || null,
    merchantTimerSeconds: data.remainingSeconds ?? 600,
  };
};

export default function AplikasiUtama() {
  const { simpan: simpanPreferensi } = usePreferensiMakanan();
  // Setiap halaman baru dimulai dari pemilihan peran. Dashboard memerlukan profil dari server.
  const [peranPengguna, setPeranPengguna] = useState<UserRole>(null);
  const [profilPengguna, setProfilPengguna] = useState<UserProfile | null>(null);
  const sudahMasuk = Boolean(profilPengguna?.id) && profilPengguna?.role === peranPengguna;

  useEffect(() => {
    hapusDataTersinkronDatabase();
  }, []);

  // Tab aktif ruang kerja
  const [tabAktifPembeli, setTabAktifPembeli] = useState<PembeliTab>(() => {
    const shouldOpenTracking =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('tab') === 'tracking';
    if (shouldOpenTracking) {
      return 'tracking';
    }
    return 'katalog';
  });
  const [tabAktifPenjual, setTabAktifPenjual] = useState<PenjualTab>('dashboard');

  // Status modal preferensi & profil
  const [modalPreferensiTerbuka, setModalPreferensiTerbuka] = useState(false);
  const [modalProfilTerbuka, setModalProfilTerbuka] = useState(false);

  const { statusPerToko, sedangMenyimpan, ubahStatus } = useStatusToko(sudahMasuk);
  const statusTokoBuka = statusPerToko[Number(profilPengguna?.id)];
  const [idTokoDilihat, setIdTokoDilihat] = useState<number | null>(null);

  // Data menu, keranjang, dan pesanan dimuat dari database.
  const [daftarMenu, setDaftarMenu] = useState<MenuItem[]>([]);
  // Status sinkronisasi mitra toko dan rekomendasi dari database
  const [daftarToko, setDaftarToko] = useState<StoreProfile[]>([]);
  const [daftarRekomendasi, setDaftarRekomendasi] = useState<MenuItem[]>([]);
  const [keranjang, setKeranjang] = useState<CartItem[]>([]);
  const [alamatTujuanSaatIni, setAlamatTujuanSaatIni] = useState<DeliveryAddress>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.ALAMAT, ALAMAT_KOSONG)
  );
  const [pesananSaatIni, setPesananSaatIni] = useState<OrderRecord | null>(null);

  // Status modal alamat
  const [modalAlamatTerbuka, setModalAlamatTerbuka] = useState(false);

  //cek status api
useEffect(() => {
  fetch('/api/health')
    .then((response) => {
      if (!response.ok) {
        throw new Error('Request ke backend gagal');
      }

      return response.json();
    })
    .then((data) => {
      console.log('Status backend:', data.message);
    })
    .catch((error) => {
      console.error('Gagal terhubung ke backend:', error);
    });
}, []);

  useEffect(() => {
    if (peranPengguna !== 'Penjual' || !sudahMasuk) return;

    getMenus()
      .then((response) => {
        const menuFromApi = response.data.map((item: MenuApiItem): MenuItem => ({
          id: item.id,
          name: item.name,
          restaurant: item.restaurant || 'Resto Bebek Juara',
          distance: item.distance || '—',
          price: item.price,
          rating: item.rating,
          reviewCount: item.reviewCount,
          tag: item.tag,
          tasteCategory: item.tasteCategory,
          category: item.category,
          description: item.description,
          imageUrl: item.imageUrl,
          stok: item.stok !== undefined ? Number(item.stok) : 10,
          isAvailable: item.isAvailable,
          modifier: item.modifier,
          salesCount: item.salesCount,
        }));
        setDaftarMenu(menuFromApi);
      })
      .catch((error) => {
        console.error('Gagal memuat menu dari backend:', error);
      });
  }, [peranPengguna, sudahMasuk]);

  // Main Flow Diagram Robustness: proses_katalog(preferensi_pembeli) -> ambil_preferensi + ambil_menu
  // sekaligus Diagram Cek Status Menu: menu_controller -> cek status menu
  const muatKatalogDanStatusMenu = async (idPembeli?: number | string) => {
    try {
      const [katalogRes, statusRes] = await Promise.allSettled([
        apiClient.getKatalog(idPembeli),
        apiClient.cekStatusMenu(),
      ]);

      const statusMap = new Map<string, StatusMenuItem>();
      if (statusRes.status === 'fulfilled' && statusRes.value.success && Array.isArray(statusRes.value.data)) {
        statusRes.value.data.forEach((s) => {
          statusMap.set(s.id, s);
        });
      }

      const terapkanStatusMenu = (list: MenuItem[]): MenuItem[] => {
        if (statusMap.size === 0) return list;
        return list.map((item) => {
          const st = statusMap.get(item.id);
          return st ? { ...item, ...st } : item;
        });
      };

      if (katalogRes.status === 'fulfilled' && katalogRes.value.success && katalogRes.value.data) {
        const resData = katalogRes.value.data;
        if (resData.menus && resData.menus.length > 0) {
          const menusLive = terapkanStatusMenu(resData.menus);
          setDaftarMenu(menusLive);
          // Sinkronkan harga & ketersediaan item keranjang lokal terhadap katalog & status menu terkini
          setKeranjang((prev) =>
            prev.map((cartItem) => {
              const live = menusLive.find(
                (m: MenuItem) => m.id === cartItem.menuId
              );
              return live
                ? {
                    ...cartItem,
                    price: live.price,
                    name: live.name,
                    stok: live.stok,
                    idPenjual: live.idPenjual,
                    statusAktif: live.statusAktif,
                    statusToko: live.statusToko,
                    isAvailable: live.isAvailable,
                  }
                : cartItem;
            })
          );
        } else if (statusMap.size > 0) {
          setDaftarMenu((prev) => terapkanStatusMenu(prev));
        }

        if (resData.rekomendasi && resData.rekomendasi.length > 0) {
          setDaftarRekomendasi(terapkanStatusMenu(resData.rekomendasi));
        }
        if (resData.tokoList && resData.tokoList.length > 0) {
          setDaftarToko(resData.tokoList);
        }
        if (resData.preferensi) {
          setProfilPengguna((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              preferences: {
                tastes: resData.preferensi.rasaFavorit ?? [],
                categories: resData.preferensi.kategoriFavorit ?? [],
                dietary: resData.preferensi.polaMakan ?? [],
              },
            };
          });
        }
      } else if (statusMap.size > 0) {
        setDaftarMenu((prev) => terapkanStatusMenu(prev));
        setDaftarRekomendasi((prev) => terapkanStatusMenu(prev));
      }
    } catch (error) {
      console.error('Gagal memuat katalog & status menu pembeli:', error);
    }
  };

  // Implementasi Top Flow Sequence Diagram:
  // Pembeli membuka menu "Pesanan Saya" -> halaman_status_pesanan -> tracking_pesanan_controller.getStatusPesanan
  const muatPesananAktifPembeli = async (idPembeli?: number | string) => {
    try {
      const res = await apiClient.getPesananAktifTracking(idPembeli);
      if (res.success && res.data) {
        setPesananSaatIni(buatOrderRecordDariTracking(res.data, alamatTujuanSaatIni));
      }
    } catch {
      // Abaikan gangguan sementara saat sinkronisasi tracking aktif
    }
  };

  const bukaRincianPesanan = async (idPesanan: number) => {
    try {
      const response = await apiClient.getStatusPesananTracking(idPesanan);
      setPesananSaatIni(buatOrderRecordDariTracking(response.data, alamatTujuanSaatIni));
      setTabAktifPembeli('tracking');
    } catch (error) {
      tampilkanToast(
        'Rincian Pesanan Tidak Tersedia',
        error instanceof Error ? error.message : 'Gagal memuat rincian pesanan.',
        true
      );
    }
  };

  useEffect(() => {
    if (peranPengguna !== 'Pembeli' || !sudahMasuk || !profilPengguna?.id) return;

    muatKatalogDanStatusMenu(profilPengguna.id);
    // Sinkronisasi data keranjang dari database pembeli (tabel Keranjang & ItemKeranjang)
    apiClient
      .getKeranjang(profilPengguna.id)
      .then((res) => {
        if (res.success && res.data && Array.isArray(res.data.items)) {
          const cartFromDb = res.data.items.map((it) => ({
            id: `cart-db-${it.idItemKeranjang}`,
            menuId: `menu-${it.idMenu}`,
            name: it.name,
            price: Number(it.price),
            qty: it.qty,
            sublabel: 'Rasa Autentik Gurih',
            restaurant: it.restaurant || 'Resto Bebek Juara',
            stok: it.stok,
            idPenjual: it.idPenjual,
            statusAktif: it.statusAktif,
            statusToko: it.statusToko,
            isAvailable: it.isAvailable !== false,
          }));
          setKeranjang(cartFromDb);
        }
      })
      .catch((err) => {
        console.warn('Gagal memuat isi keranjang dari database:', err);
      });

    // Sinkronisasi pesanan aktif Pembeli dari database (tracking_pesanan_controller) setelah login
    muatPesananAktifPembeli(profilPengguna.id);
  }, [peranPengguna, sudahMasuk, profilPengguna?.id]);

  // Notifikasi real-time (layanan_notifikasi -> Penjual & Pembeli)
  const [daftarNotifikasi, setDaftarNotifikasi] = useState<NotifikasiItem[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const lastSeenNotifIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!sudahMasuk || !peranPengguna || !profilPengguna?.id) return;

    const cekNotifikasi = async () => {
      try {
        const res = await apiClient.getNotifikasiPengguna(peranPengguna, profilPengguna.id);
        if (res.success && Array.isArray(res.data)) {
          setDaftarNotifikasi(res.data.map((n) => ({
            ...n,
            judul: tanpaNomorPesanan(n.judul),
            pesan: tanpaNomorPesanan(n.pesan),
          })));
          setUnreadNotifCount(res.unreadCount || 0);

          const latest = res.data[0];
          if (latest) {
            if (lastSeenNotifIdRef.current !== null && latest.idNotifikasi > lastSeenNotifIdRef.current && !latest.sudahDibaca) {
              tampilkanToast(latest.judul, latest.pesan, latest.tipe === 'auto_cancel');
            }
            lastSeenNotifIdRef.current = latest.idNotifikasi;
          } else if (lastSeenNotifIdRef.current === null) {
            lastSeenNotifIdRef.current = 0;
          }
        }
      } catch {
        // Abaikan error polling notifikasi sementara
      }
    };

    cekNotifikasi();
  }, [sudahMasuk, peranPengguna, profilPengguna?.id]);

  
  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.ALAMAT, alamatTujuanSaatIni);
  }, [alamatTujuanSaatIni]);

  // Status notifikasi toast
  const [pemberitahuanToast, setPemberitahuanToast] = useState<{
    tampil: boolean;
    judul: string;
    pesan: string;
    apakahError: boolean;
  }>({
    tampil: false,
    judul: 'Berhasil Ditambahkan',
    pesan: 'Menu telah masuk ke keranjang pesanan.',
    apakahError: false
  });

  const tampilkanToast = (judul: string, pesan: string, apakahError = false) => {
    setPemberitahuanToast({
      tampil: true,
      judul: tanpaNomorPesanan(judul),
      pesan: tanpaNomorPesanan(pesan),
      apakahError
    });
  };

  useEffect(() => {
    if (pemberitahuanToast.tampil) {
      const pengaturWaktu = setTimeout(() => {
        setPemberitahuanToast((sebelumnya) => ({ ...sebelumnya, tampil: false }));
      }, 4000);
      return () => clearTimeout(pengaturWaktu);
    }
  }, [pemberitahuanToast.tampil]);

  // Handler beralih stok menu bagi Penjual (sinkronisasi state lokal di App)
  const tanganiAlihkanStok = (idMenu: string, statusEksplisit?: boolean) => {
    setDaftarMenu((sebelumnya) => {
      const target = sebelumnya.find((item) => item.id === idMenu);
      const statusBerikutnya =
        statusEksplisit !== undefined
          ? statusEksplisit
          : target
          ? !target.isAvailable
          : false;
      return sebelumnya.map((item) =>
        item.id === idMenu ? { ...item, isAvailable: statusBerikutnya } : item
      );
    });
  };

  // Handler kelola menu bagi Penjual (Tambah, Update, Hapus)
  const tanganiTambahMenu = (menuBaru: MenuItem) => {
    setDaftarMenu((sebelumnya) => [menuBaru, ...sebelumnya]);
  };

  const tanganiUpdateMenu = (menuDiperbarui: MenuItem) => {
    setDaftarMenu((sebelumnya) =>
      sebelumnya.map((m) => (m.id === menuDiperbarui.id ? menuDiperbarui : m))
    );
  };

  const tanganiHapusMenu = (idMenu: string) => {
    setDaftarMenu((sebelumnya) => sebelumnya.filter((m) => m.id !== idMenu));
  };

  // Handler buka/tutup resto bagi Penjual
  const tanganiAlihkanStatusToko = async () => {
    if (statusTokoBuka === undefined || sedangMenyimpan) return;
    try {
      const pesan = await ubahStatus(!statusTokoBuka);
      tampilkanToast(statusTokoBuka ? 'Toko Ditutup' : 'Toko Dibuka', pesan);
    } catch (error) {
      tampilkanToast('Status Toko Gagal Diubah', error instanceof Error ? error.message : 'Coba lagi.', true);
    }
  };

  // Handler reset semua data simulasi ke kondisi awal
  const tanganiResetData = () => {
    resetSemuaPenyimpanan();
    akhiriSesi();
    setDaftarMenu([]);
    setKeranjang([]);
    setAlamatTujuanSaatIni(ALAMAT_KOSONG);
    setPesananSaatIni(null);
    setProfilPengguna(null);
    setPeranPengguna(null);
    tampilkanToast('Data Direset', 'Penyimpanan lokal dan sesi login dibersihkan. Data database tidak dihapus.');
  };

  // Handler keberhasilan checkout
  const tanganiPesananBerhasil = (
    itemBelanja: CartItem[],
    totalTagihan: number,
    metodeBayar: PaymentMethod,
    namaPenyedia?: string,
    meta?: OrderSuccessMeta
  ) => {
    const statusRaw = String(meta?.statusPesanan || '').toLowerCase();
    let initialStatus: OrderRecord['status'] = 'menunggu_konfirmasi';
    if (statusRaw.includes('menunggu pembayaran')) initialStatus = 'menunggu_pembayaran';
    else if (statusRaw.includes('sedang disiapkan') || statusRaw.includes('disiapkan')) initialStatus = 'dimasak';
    else if (statusRaw.includes('batal')) initialStatus = 'auto_batal_10mnt';

    const itemsSubtotal = meta?.totalHargaItem ?? itemBelanja.reduce((acc, i) => acc + i.price * i.qty, 0);
    const totalOngkir = meta?.biayaOngkir ?? 12000;
    const serviceFeeVal = totalOngkir >= 2000 ? 2000 : 0;
    const shippingFeeVal = Math.max(0, totalOngkir - serviceFeeVal);
    const discountVal = meta?.totalDiskon ?? 0;
    const totalFinal = meta?.totalBayar ?? totalTagihan;

    const pesananBaru: OrderRecord = {
      id: meta?.idPesanan ? `ord-${meta.idPesanan}` : `order-${Date.now()}`,
      idPesanan: meta?.idPesanan,
      orderNumber: meta?.orderNumber || `MKD-${String(meta?.idPesanan ?? Date.now()).padStart(5, '0')}`,
      midtransOrderId: meta?.midtransOrderId,
      snapToken: meta?.snapToken,
      items: itemBelanja,
      subtotal: itemsSubtotal,
      shippingFee: shippingFeeVal,
      serviceFee: serviceFeeVal,
      discount: discountVal,
      total: totalFinal,
      kodeVoucher: meta?.kodeVoucher || null,
      paymentMethod: metodeBayar,
      selectedProvider: namaPenyedia || 'E-Wallet (GoPay)',
      statusPembayaran: meta?.statusPembayaran,
      statusPesananDb: meta?.statusPesanan || (initialStatus === 'menunggu_pembayaran' ? 'Menunggu Pembayaran' : 'Menunggu Konfirmasi Penjual'),
      batasKonfirmasiAt: meta?.batasKonfirmasiAt,
      catatan: meta?.catatan,
      address: alamatTujuanSaatIni,
      status: initialStatus,
      orderTime: 'Baru saja',
      estimatedDeliveryTime: '15-20 Menit',
      driverName: 'Pak Ahmad Fauzi',
      driverPhone: '0812-9876-5432',
      driverPlate: 'B 4821 KOP',
      driverRating: 4.9,
      podImageUrl: POD_PHOTO_URL,
      merchantTimerSeconds: 600
    };

    setPesananSaatIni(pesananBaru);
    setKeranjang([]);
    apiClient.kosongkanKeranjang().catch(() => {});
    setTabAktifPembeli('tracking');
  };

  // Handler keluar / ganti peran
  const tanganiKeluarKeLanding = () => {
    akhiriSesi();
    setProfilPengguna(null);
    setPeranPengguna(null);
    setPesananSaatIni(null);
    setKeranjang([]);
    setIdTokoDilihat(null);
    setTabAktifPembeli('katalog');
    setDaftarMenu([]);
    setDaftarToko([]);
    setDaftarRekomendasi([]);
    setDaftarNotifikasi([]);
    setUnreadNotifCount(0);
    tampilkanToast('Sesi Berakhir', 'Silakan pilih peran Pembeli atau Penjual untuk melanjutkan.');
  };

  const totalJumlahItemKeranjang = keranjang.reduce((acc, x) => acc + x.qty, 0);
  const tokoPembeli = daftarToko.map((toko) => ({
    ...toko,
    statusToko: statusPerToko[toko.idPenjual] ?? toko.statusToko,
  }));
  const tokoYangDilihat = tokoPembeli.find((toko) => toko.idPenjual === idTokoDilihat);
  const menuPembeli = daftarMenu.map((menu) => ({ ...menu, ...ketersediaanMenu(menu, statusPerToko) }));
  const keranjangPembeli = keranjang.map((item) => ({ ...item, ...ketersediaanMenu(item, statusPerToko) }));

  // Komponen Notifikasi Toast
  const elemenToast = pemberitahuanToast.tampil && (
    <div
      className={`fixed top-5 right-5 z-[9999] flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl border transition-all animate-in fade-in slide-in-from-top-4 duration-300 max-w-sm ${
        pemberitahuanToast.apakahError
          ? 'bg-[#ba1a1a] text-white border-[#ffb4ab]'
          : 'bg-[#111c2d] text-white border-[#263143]'
      }`}
    >
      <span className="material-symbols-outlined text-xl shrink-0">
        {pemberitahuanToast.apakahError ? 'error' : 'check_circle'}
      </span>
      <div className="flex flex-col text-left">
        <span className="text-sm font-bold text-white">{pemberitahuanToast.judul}</span>
        <span className="text-xs text-[#cfdaf2] mt-0.5">{pemberitahuanToast.pesan}</span>
      </div>
      <button
        onClick={() => setPemberitahuanToast((prev) => ({ ...prev, tampil: false }))}
        className="ml-2 text-[#cfdaf2] hover:text-white"
      >
        <span className="material-symbols-outlined text-base">close</span>
      </button>
    </div>
  );

  if (!peranPengguna) {
    return (
      <>
        {elemenToast}

        <HalamanPilihPeran
          onSelectRole={setPeranPengguna}
          onOpenPortalModal={() => {
            setPeranPengguna('Pembeli');
          }}
        />
      </>
    );
  }

  // =========================================================================
  // 2. TAHAP KEDUA: Halaman Login / Daftar terintegrasi (tab switcher)
  // =========================================================================
  if (!sudahMasuk || !profilPengguna) {
    return (
      <div className="min-h-screen bg-[#f9f9ff]">
        {elemenToast}
        <AlurAutentikasiPeran
          userRole={peranPengguna}
          onSuccess={(profil) => {
            setProfilPengguna(profil);
            if (peranPengguna === 'Penjual') {
              setTabAktifPenjual('dashboard');
            }
            if (peranPengguna === 'Pembeli' && profil.address) {
              setAlamatTujuanSaatIni({
                label: 'Alamat Utama',
                street: profil.address,
                details: `Penerima: ${profil.name} (${profil.phone})`,
                notes: 'Hubungi penerima saat kurir tiba di lokasi.'
              });
            }
          }}
          onBackToRoleSelect={() => {
            setPeranPengguna(null);
          }}
          showToast={tampilkanToast}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f9f9ff] text-[#111c2d] flex flex-col font-sans">
      {elemenToast}

      {/* Main Navigation Header: Atas Logo & Profil, Bawah Bar Menu */}
      <NavigasiAtas
        userRole={peranPengguna}
        activePembeliTab={tabAktifPembeli}
        setActivePembeliTab={(tab) => {
          setTabAktifPembeli(tab);
          if (tab === 'katalog') {
            setIdTokoDilihat(null);
            muatKatalogDanStatusMenu(profilPengguna?.id);
          } else if (tab === 'tracking') {
            muatPesananAktifPembeli(profilPengguna?.id);
          }
        }}
        activePenjualTab={tabAktifPenjual}
        setActivePenjualTab={setTabAktifPenjual}
        cartItemCount={totalJumlahItemKeranjang}
        hasActiveOrder={pesananSaatIni !== null}
        activeOrderStatusLabel={
          !pesananSaatIni
            ? undefined
            : pesananSaatIni.status === 'menunggu_pembayaran'
            ? 'Menunggu Bayar'
            : pesananSaatIni.status === 'menunggu_konfirmasi'
            ? 'Menunggu Resto'
            : pesananSaatIni.status === 'dimasak'
            ? 'Sedang Disiapkan'
            : pesananSaatIni.status === 'menunggu_konfirmasi_pembeli'
            ? 'Menunggu Konfirmasi Anda'
            : pesananSaatIni.status === 'auto_batal_10mnt'
            ? 'Dibatalkan Otomatis'
            : pesananSaatIni.status === 'selesai'
            ? 'Selesai'
            : 'Sedang Diantar'
        }
        notifications={daftarNotifikasi}
        unreadCount={unreadNotifCount}
        onMarkNotificationsRead={() => {
          apiClient.tandaiNotifikasiDibaca(undefined, peranPengguna, profilPengguna?.id).catch(() => {});
          setUnreadNotifCount(0);
          setDaftarNotifikasi((prev) => prev.map((n) => ({ ...n, sudahDibaca: true })));
        }}
        onOpenPortalModal={tanganiKeluarKeLanding}
        userProfile={profilPengguna}
        onOpenProfileModal={() => setModalProfilTerbuka(true)}
        onOpenPreferenceModal={() => setModalPreferensiTerbuka(true)}
      />

      {/* Konten Utama Berdasarkan Peran Pengguna & Tab Aktif */}
      <main className="w-full pt-28 flex-1">
        {peranPengguna === 'Pembeli' ? (
          <>
            {tabAktifPembeli === 'katalog' && (
              idTokoDilihat ? (
                tokoYangDilihat ? (
                  <ProfilToko
                    storeProfile={tokoYangDilihat}
                    menuList={menuPembeli}
                    cart={keranjangPembeli}
                    setCart={setKeranjang}
                    isStoreOpen={tokoYangDilihat.statusToko}
                    onBackToCatalog={() => setIdTokoDilihat(null)}
                    onNavigateToCartCheckout={() => {
                      setIdTokoDilihat(null);
                      setTabAktifPembeli('keranjang');
                    }}
                    showToast={tampilkanToast}
                  />
                ) : (
                  <div className="mx-auto max-w-3xl p-8 text-center">
                    <p className="font-semibold">Data toko belum tersedia.</p>
                    <button className="mt-4 underline" onClick={() => setIdTokoDilihat(null)}>
                      Kembali ke katalog
                    </button>
                  </div>
                )
              ) : (
                <HalamanCheckout
                  menuList={menuPembeli}
                  cart={keranjangPembeli}
                  setCart={setKeranjang}
                  currentAddress={alamatTujuanSaatIni}
                  onOpenAddressModal={() => setModalAlamatTerbuka(true)}
                  onOrderSuccess={tanganiPesananBerhasil}
                  showToast={tampilkanToast}
                  onNavigateToCartCheckout={() => setTabAktifPembeli('keranjang')}
                  onOpenStoreProfile={setIdTokoDilihat}
                  statusPerToko={statusPerToko}
                  userPreferences={profilPengguna?.preferences}
                  onOpenPreferenceModal={() => setModalPreferensiTerbuka(true)}
                  storeList={tokoPembeli}
                  recommendedMenus={daftarRekomendasi}
                  buyerId={profilPengguna?.id}
                />
              )
            )}

            {tabAktifPembeli === 'keranjang' && (
              <KeranjangPembeli
                cart={keranjangPembeli}
                setCart={setKeranjang}
                currentAddress={alamatTujuanSaatIni}
                onOpenAddressModal={() => setModalAlamatTerbuka(true)}
                onOrderSuccess={tanganiPesananBerhasil}
                onNavigateToCatalog={() => {
                  setIdTokoDilihat(null);
                  setTabAktifPembeli('katalog');
                }}
                onOpenStoreProfile={(idPenjual) => {
                  setIdTokoDilihat(idPenjual);
                  setTabAktifPembeli('katalog');
                }}
                showToast={tampilkanToast}
              />
            )}

            {tabAktifPembeli === 'tracking' && (
              <HalamanStatusPesananPembeli
                currentOrder={pesananSaatIni}
                onReviewSubmitted={() => muatKatalogDanStatusMenu(profilPengguna?.id)}
                onUpdateOrder={(upd) => setPesananSaatIni(upd)}
                onNavigateToCatalog={() => {
                  setIdTokoDilihat(null);
                  setTabAktifPembeli('katalog');
                }}
                onOrderCompleted={() => {
                  setPesananSaatIni(null);
                  setTabAktifPembeli('riwayat');
                }}
                showToast={tampilkanToast}
                isMerchantView={false}
              />
            )}

            {tabAktifPembeli === 'riwayat' && (
              <HalamanRiwayatPesanan
                orderHistory={pesananSaatIni ? [pesananSaatIni] : []}
                onReviewSubmitted={() => muatKatalogDanStatusMenu(profilPengguna?.id)}
                onViewOrder={bukaRincianPesanan}
                onBackToCatalog={() => {
                  setIdTokoDilihat(null);
                  setTabAktifPembeli('katalog');
                }}
                onReorder={async (order) => {
                  if (order.items && order.items.length > 0) {
                    const newCartItems: CartItem[] = order.items.map((it: any) => {
                      const menuIdStr = it.menuId || `menu-${it.idMenu || 1}`;
                      const live = menuPembeli.find((m) => m.id === menuIdStr);
                      return {
                        id: it.id || `c-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`,
                        menuId: live?.id || menuIdStr,
                        name: live?.name || it.name,
                        price: live?.price ?? it.price,
                        qty: it.qty || 1,
                        sublabel: it.sublabel || live?.modifier || 'Rasa Autentik Gurih',
                        restaurant: live?.restaurant || it.restaurant || order.restaurant || 'Mitra Kuliner',
                        stok: live?.stok,
                        idPenjual: live?.idPenjual,
                        statusToko: live?.statusToko,
                        statusAktif: live?.statusAktif,
                        isAvailable: live?.isAvailable ?? false,
                      };
                    });
                    if (newCartItems.some((item) => !item.statusToko || !item.isAvailable)) {
                      tampilkanToast('Tidak Bisa Pesan Ulang', 'Toko sedang tutup atau menu tidak tersedia.', true);
                      return;
                    }
                    try {
                      await apiClient.gantiIsiKeranjang(newCartItems);
                    } catch (error) {
                      tampilkanToast('Gagal Pesan Ulang', error instanceof Error ? error.message : 'Coba lagi.', true);
                      return;
                    }
                    setKeranjang(newCartItems);
                    setTabAktifPembeli('keranjang');
                    tampilkanToast(
                      'Menu Ditambahkan ke Keranjang',
                      `Pesanan siap dipesan ulang.`
                    );
                  }
                }}
                showToast={tampilkanToast}
              />
            )}
          </>
        ) : (

          <>
            {tabAktifPenjual === 'pesanan' && (
              <HalamanPesananPenjual
                showToast={tampilkanToast}
                onNavigateToDashboard={() => setTabAktifPenjual('dashboard')}
                userProfile={profilPengguna}
              />
            )}

            {tabAktifPenjual === 'stok' && (
              <HalamanKelolaMenu
                menuList={daftarMenu}
                onAddMenu={tanganiTambahMenu}
                onUpdateMenu={tanganiUpdateMenu}
                onDeleteMenu={tanganiHapusMenu}
                onToggleStock={tanganiAlihkanStok}
                showToast={tampilkanToast}
              />
            )}

            {tabAktifPenjual === 'voucher' && (
              <HalamanKelolaVoucher showToast={tampilkanToast} />
            )}

            {tabAktifPenjual === 'laporan' && (
              <HalamanLaporanPenjualan
                onBackToDashboard={() => setTabAktifPenjual('dashboard')}
              />
            )}

            {tabAktifPenjual === 'dashboard' && (
              <HalamanDashboardPenjual
                menuList={daftarMenu}
                isStoreOpen={statusTokoBuka}
                sedangMenyimpan={sedangMenyimpan}
                onToggleStoreStatus={tanganiAlihkanStatusToko}
                onNavigateToMenu={() => setTabAktifPenjual('stok')}
                onNavigateToOrders={() => setTabAktifPenjual('pesanan')}
                onNavigateToVoucher={() => setTabAktifPenjual('voucher')}
                onNavigateToReport={() => setTabAktifPenjual('laporan')}
                userProfile={profilPengguna}
                showToast={tampilkanToast}
              />
            )}
          </>
        )}
      </main>

      {/* Modal Ubah Alamat */}
      <ModalAlamat
        isOpen={modalAlamatTerbuka}
        onClose={() => setModalAlamatTerbuka(false)}
        currentAddress={alamatTujuanSaatIni}
        onSave={(alamatBaru) => {
          setAlamatTujuanSaatIni(alamatBaru);
          tampilkanToast('Alamat Diperbarui', `Pesanan akan diantar ke: ${alamatBaru.street}`);
        }}
      />

      {/* Modal Preferensi Selera Makanan */}
      <ModalPreferensi
        isOpen={modalPreferensiTerbuka}
        onClose={() => setModalPreferensiTerbuka(false)}
        currentPreferences={profilPengguna?.preferences || PREFERENSI_KOSONG}
        onSavePreferences={async (preferensiDiperbarui) => {
          await simpanPreferensi(preferensiDiperbarui);
          setProfilPengguna((sebelumnya) =>
            sebelumnya ? { ...sebelumnya, preferences: preferensiDiperbarui } : null
          );
          await muatKatalogDanStatusMenu(profilPengguna?.id);
        }}
        showToast={tampilkanToast}
      />

      {/* Modal Detail Profil Akun Pengguna */}
      <ModalProfil
        isOpen={modalProfilTerbuka}
        onClose={() => setModalProfilTerbuka(false)}
        userProfile={profilPengguna}
        userRole={peranPengguna}
        isStoreOpen={statusTokoBuka}
        onOpenPreferenceModal={() => {
          setModalProfilTerbuka(false);
          setModalPreferensiTerbuka(true);
        }}
        onResetData={tanganiResetData}
        onLogout={tanganiKeluarKeLanding}
      />
    </div>
  );
}

