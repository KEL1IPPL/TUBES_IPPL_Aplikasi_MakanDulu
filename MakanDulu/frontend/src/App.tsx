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
  MenuItem,
  StoreProfile
} from './types/tipeData';
import {
  INITIAL_MENU_ITEMS,
  DEFAULT_DELIVERY_ADDRESS,
  POD_PHOTO_URL,
  STORE_PROFILES
} from './data/dataMock';
import {
  muatDariPenyimpanan,
  simpanKePenyimpanan,
  resetSemuaPenyimpanan,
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
import apiClient, { getMenus, toggleMenuStatus, updateMenu, MenuApiItem, getProfilPengguna } from './services/apiClient';

export default function AplikasiUtama() {
  const { simpan: simpanPreferensi } = usePreferensiMakanan();
  // Tahap Aplikasi: 'select_role' (Halaman Depan) -> 'auth' (Daftar / Login) -> 'app' (Workspace)
  const [tahapAplikasi, setTahapAplikasi] = useState<'select_role' | 'auth' | 'app'>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.TAHAP_APLIKASI, 'select_role')
  );
  const [peranPengguna, setPeranPengguna] = useState<'Pembeli' | 'Penjual' | null>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.PERAN, null)
  );

  // Profil Pengguna (menyimpan detail akun login langsung dari database)
  const [profilPengguna, setProfilPengguna] = useState<UserProfile | null>(() => {
    const tersimpan = muatDariPenyimpanan<UserProfile | null>(KUNCI_STORAGE.PROFIL, null);
    // Bersihkan data profil lokal mock jika tersisa
    if (tersimpan && tersimpan.email === 'siti.rahma@domain.com') {
      localStorage.removeItem(KUNCI_STORAGE.PROFIL);
      return null;
    }
    return tersimpan;
  });

  // Validasi sesi token & perbarui profil real dari database saat aplikasi dimuat
  useEffect(() => {
    const token = localStorage.getItem('makandulu_token');
    if (token) {
      getProfilPengguna()
        .then((res) => {
          if (res.user) {
            const u = res.user;
            setProfilPengguna(u);
            setPeranPengguna(u.role);
            if (u.role === 'Pembeli' && u.address) {
              setAlamatTujuanSaatIni((prev) => ({
                ...prev,
                street: u.address,
                details: `Penerima: ${u.name} (${u.phone})`,
              }));
            }
          }
        })
        .catch(() => {
          // Token tidak valid atau sesi kedaluwarsa
          localStorage.removeItem('makandulu_token');
          localStorage.removeItem(KUNCI_STORAGE.PROFIL);
          setProfilPengguna(null);
        });
    }
  }, []);

  // Tab aktif ruang kerja
  const [tabAktifPembeli, setTabAktifPembeli] = useState<PembeliTab>('katalog');
  const [tabAktifPenjual, setTabAktifPenjual] = useState<PenjualTab>('pesanan');

  // Status modal preferensi & profil
  const [modalPreferensiTerbuka, setModalPreferensiTerbuka] = useState(false);
  const [modalProfilTerbuka, setModalProfilTerbuka] = useState(false);

  // Status toko buka/tutup (dikendalikan penjual, tersinkronisasi ke pembeli)
  const [statusTokoBuka, setStatusTokoBuka] = useState<boolean>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.STATUS_TOKO, true)
  );

  // Status tampilan profil toko (saat pembeli memilih salah satu mitra resto)
  const [namaTokoDilihat, setNamaTokoDilihat] = useState<string | null>(null);

  // Status data domain aplikasi dengan LocalStorage persistence
  const [daftarMenu, setDaftarMenu] = useState<MenuItem[]>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.MENU, INITIAL_MENU_ITEMS)
  );
  // Status sinkronisasi mitra toko dan rekomendasi dari database
  const [daftarToko, setDaftarToko] = useState<StoreProfile[]>([]);
  const [daftarRekomendasi, setDaftarRekomendasi] = useState<MenuItem[]>([]);
  const [keranjang, setKeranjang] = useState<CartItem[]>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.KERANJANG, [])
  );
  const [alamatTujuanSaatIni, setAlamatTujuanSaatIni] = useState<DeliveryAddress>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.ALAMAT, DEFAULT_DELIVERY_ADDRESS)
  );
  const [pesananSaatIni, setPesananSaatIni] = useState<OrderRecord | null>(() =>
    muatDariPenyimpanan(KUNCI_STORAGE.PESANAN_AKTIF, null)
  );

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
    if (peranPengguna !== 'Penjual' || tahapAplikasi !== 'app') return;

    getMenus()
      .then((response) => {
        const menuFromApi = response.data.map((item: MenuApiItem): MenuItem => ({
          id: item.id,
          name: item.name,
          restaurant: item.restaurant || 'Resto Bebek Juara',
          distance: item.distance || '—',
          price: item.price,
          originalPrice: item.originalPrice,
          discountPercentage: item.discountPercentage,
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
  }, [peranPengguna, tahapAplikasi]);

  // Main Flow Diagram Robustness: proses_katalog(preferensi_pembeli) -> ambil_preferensi + ambil_menu
  // sekaligus Diagram Cek Status Menu: menu_controller -> cek status menu
  const muatKatalogDanStatusMenu = async (idPembeli?: number | string) => {
    try {
      const [katalogRes, statusRes] = await Promise.allSettled([
        apiClient.getKatalog(idPembeli),
        apiClient.cekStatusMenu(),
      ]);

      const statusMap = new Map<string, { stok: number; isAvailable: boolean }>();
      if (statusRes.status === 'fulfilled' && statusRes.value.success && Array.isArray(statusRes.value.data)) {
        statusRes.value.data.forEach((s) => {
          statusMap.set(s.id, { stok: s.stok, isAvailable: s.isAvailable });
        });
      }

      const terapkanStatusMenu = (list: MenuItem[]): MenuItem[] => {
        if (statusMap.size === 0) return list;
        return list.map((item) => {
          const st = statusMap.get(item.id);
          return st ? { ...item, stok: st.stok, isAvailable: st.isAvailable } : item;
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
                (m: MenuItem) => m.id === cartItem.menuId || m.name === cartItem.name
              );
              return live
                ? {
                    ...cartItem,
                    price: live.price,
                    name: live.name,
                    stok: live.stok,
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
                tastes: resData.preferensi.rasaFavorit || prev.preferences?.tastes || ['pedas', 'gurih'],
                categories: resData.preferensi.kategoriFavorit || prev.preferences?.categories || ['ayam_bebek'],
                dietary: resData.preferensi.polaMakan || prev.preferences?.dietary || ['aman_lambung'],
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
        const d = res.data;
        const statusRaw = String(d.statusPesanan || '').toLowerCase();
        let mappedStatus: OrderRecord['status'] = 'menunggu_konfirmasi';
        if (statusRaw.includes('menunggu pembayaran')) mappedStatus = 'menunggu_pembayaran';
        else if (statusRaw.includes('menunggu konfirmasi pembeli')) mappedStatus = 'menunggu_konfirmasi_pembeli';
        else if (statusRaw.includes('menunggu konfirmasi')) mappedStatus = 'menunggu_konfirmasi';
        else if (statusRaw.includes('sedang disiapkan') || statusRaw.includes('disiapkan') || statusRaw.includes('diterima')) mappedStatus = 'dimasak';
        else if (statusRaw.includes('antar')) mappedStatus = 'diantar';
        else if (statusRaw.includes('selesai')) mappedStatus = 'selesai';
        else if (statusRaw.includes('batal')) mappedStatus = 'auto_batal_10mnt';

        const isCodOrder =
          String(d.metodePembayaran || '').toUpperCase().includes('COD') &&
          !String(d.metodePembayaran || '').toUpperCase().includes('NON-COD');

        const mappedItems: CartItem[] = (d.items || []).map((it: any) => ({
          id: `c-${it.idDetailPesanan}`,
          menuId: `menu-${it.idMenu}`,
          name: it.namaMenu,
          price: Number(it.hargaSatuan),
          qty: it.jumlah,
          sublabel: it.modifier || 'Rasa Autentik',
          restaurant: d.namaToko || 'Mitra MakanDulu',
        }));
        const itemsSubtotal = mappedItems.reduce((sum, it) => sum + it.price * it.qty, 0);
        const totalBayarDb = Number(d.totalBayar ?? d.totalHarga ?? 0);
        const diskonDb = Number(d.totalDiskon || 0);
        const biayaTambahan = Math.max(0, totalBayarDb + diskonDb - itemsSubtotal);
        const serviceFeeDb = biayaTambahan >= 2000 ? 2000 : 0;
        const shippingFeeDb = Math.max(0, biayaTambahan - serviceFeeDb);

        setPesananSaatIni({
          id: `ord-${d.idPesanan}`,
          idPesanan: d.idPesanan,
          orderNumber: d.orderNumber || `MKD-${String(d.idPesanan).padStart(5, '0')}`,
          midtransOrderId: d.midtransOrderId || undefined,
          items: mappedItems,
          subtotal: itemsSubtotal,
          shippingFee: shippingFeeDb,
          serviceFee: serviceFeeDb,
          discount: diskonDb,
          total: totalBayarDb,
          kodeVoucher: d.kodeVoucher || null,
          paymentMethod: isCodOrder ? 'cod' : 'ewallet',
          selectedProvider: d.metodePembayaran || 'Midtrans',
          statusPembayaran: d.statusPembayaran || undefined,
          statusPesananDb: d.statusPesanan,
          progressBar: d.progressBar,
          batasKonfirmasiAt: d.batasKonfirmasiAt,
          catatan: d.catatan || undefined,
          address: {
            label: 'Alamat Pengantaran',
            street: d.alamatPengantaran || alamatTujuanSaatIni.street,
            details: '',
            notes: d.catatan || '',
          },
          status: mappedStatus,
          orderTime: d.tanggalPemesanan
            ? new Date(d.tanggalPemesanan).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
              }) + ' WIB'
            : 'Baru saja',
          estimatedDeliveryTime: '15-20 Menit',
          driverName: 'Pak Ahmad Fauzi',
          driverPhone: '0812-9876-5432',
          driverPlate: 'B 4821 KOP',
          driverRating: 4.9,
          podImageUrl: d.podImageUrl || d.buktiPengantaran?.pathFile || POD_PHOTO_URL,
          catatanPengantaran: d.buktiPengantaran?.catatanPengantaran || null,
          merchantTimerSeconds: d.remainingSeconds ?? 600,
        });
      }
    } catch {
      // Abaikan gangguan sementara saat sinkronisasi tracking aktif
    }
  };

  useEffect(() => {
    if (peranPengguna !== 'Pembeli' || tahapAplikasi !== 'app') return;

    muatKatalogDanStatusMenu(profilPengguna?.id);
    // Sinkronisasi data keranjang dari database pembeli (tabel Keranjang & ItemKeranjang)
    apiClient
      .getKeranjang(profilPengguna?.id)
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
            isAvailable: it.isAvailable !== false,
          }));
          setKeranjang(cartFromDb);
        }
      })
      .catch((err) => {
        console.warn('Gagal memuat isi keranjang dari database:', err);
      });

    // Sinkronisasi pesanan aktif Pembeli dari database (tracking_pesanan_controller) saat login/reload
    muatPesananAktifPembeli(profilPengguna?.id);
  }, [peranPengguna, tahapAplikasi, profilPengguna?.id]);

  // Notifikasi real-time (layanan_notifikasi -> Penjual & Pembeli)
  const [daftarNotifikasi, setDaftarNotifikasi] = useState<NotifikasiItem[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const lastSeenNotifIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (tahapAplikasi !== 'app' || !peranPengguna || !profilPengguna?.id) return;

    const cekNotifikasi = async () => {
      try {
        const res = await apiClient.getNotifikasiPengguna(peranPengguna, profilPengguna.id);
        if (res.success && Array.isArray(res.data)) {
          setDaftarNotifikasi(res.data);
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
  }, [tahapAplikasi, peranPengguna, profilPengguna?.id]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.TAHAP_APLIKASI, tahapAplikasi);
  }, [tahapAplikasi]);
  
  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.PERAN, peranPengguna);
  }, [peranPengguna]);
  
  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.PROFIL, profilPengguna);
  }, [profilPengguna]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.MENU, daftarMenu);
  }, [daftarMenu]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.KERANJANG, keranjang);
  }, [keranjang]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.ALAMAT, alamatTujuanSaatIni);
  }, [alamatTujuanSaatIni]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.PESANAN_AKTIF, pesananSaatIni);
  }, [pesananSaatIni]);

  useEffect(() => {
    simpanKePenyimpanan(KUNCI_STORAGE.STATUS_TOKO, statusTokoBuka);
  }, [statusTokoBuka]);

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
      judul,
      pesan,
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

  // Handler alihkan diskon promosi bagi Penjual
  const tanganiAlihkanDiskon = async (idMenu: string) => {
    const menuTarget = daftarMenu.find((item) => item.id === idMenu);
    if (!menuTarget) return;

    const sedangDiskon = Boolean(menuTarget.originalPrice && menuTarget.originalPrice > menuTarget.price);
    let hargaBaru = menuTarget.price;
    let hargaAwalBaru: number | undefined = undefined;
    let persenDiskonBaru: number | undefined = undefined;

    if (sedangDiskon) {
      hargaBaru = menuTarget.originalPrice || menuTarget.price;
    } else {
      hargaAwalBaru = menuTarget.price;
      hargaBaru = Math.round(menuTarget.price * 0.8);
      persenDiskonBaru = 20;
    }

    const numericId = /^menu-(\d+)$/.exec(idMenu);
    if (numericId) {
      try {
        await updateMenu(Number(numericId[1]), {
          namaMenu: menuTarget.name,
          kategori: menuTarget.category,
          harga: hargaBaru,
          hargaNormal: hargaAwalBaru,
          deskripsi: menuTarget.description,
          fotoUrl: menuTarget.imageUrl,
          rasaKarakter: menuTarget.tasteCategory,
          modifier: menuTarget.modifier,
          statusAktif: menuTarget.isAvailable,
        });
      } catch (error) {
        tampilkanToast('Gagal Mengubah Diskon', error instanceof Error ? error.message : 'Perubahan tidak tersimpan ke backend.', true);
        return;
      }
    }

    setDaftarMenu((sebelumnya) => {
      const target = sebelumnya.find((x) => x.id === idMenu);
      if (!target) return sebelumnya;
      return sebelumnya.map((item) => {
        if (item.id === idMenu) {
          return {
            ...item,
            price: hargaBaru,
            originalPrice: hargaAwalBaru,
            discountPercentage: persenDiskonBaru,
          };
        }
        return item;
      });
    });

    if (sedangDiskon) {
      tampilkanToast('Diskon Dinonaktifkan', `Harga ${menuTarget.name} kembali normal: Rp ${hargaBaru.toLocaleString('id-ID')}`);
    } else {
      tampilkanToast('Diskon Diberikan!', `Harga ${menuTarget.name} didiskon 20% menjadi Rp ${hargaBaru.toLocaleString('id-ID')}`);
    }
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
  const tanganiAlihkanStatusToko = () => {
    const statusBerikutnya = !statusTokoBuka;
    setStatusTokoBuka(statusBerikutnya);
    tampilkanToast(
      statusBerikutnya ? 'Toko Dibuka Kembali' : 'Toko Ditutup Sementara',
      statusBerikutnya
        ? 'Resto kini menerima pesanan makanan dari pelanggan.'
        : 'Resto ditutup. Pembeli tidak dapat membuat pesanan baru saat ini.'
    );
  };

  // Handler reset semua data simulasi ke kondisi awal
  const tanganiResetData = () => {
    resetSemuaPenyimpanan();
    localStorage.removeItem('makandulu_token');
    localStorage.removeItem(KUNCI_STORAGE.PROFIL);
    setDaftarMenu(INITIAL_MENU_ITEMS);
    setKeranjang([]);
    setAlamatTujuanSaatIni(DEFAULT_DELIVERY_ADDRESS);
    setPesananSaatIni(null);
    setStatusTokoBuka(true);
    setProfilPengguna(null);
    setTahapAplikasi('select_role');
    setPeranPengguna(null);
    tampilkanToast('Data Direset', 'Semua data dan sesi login telah dibersihkan.');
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
      orderNumber: meta?.orderNumber || `MKD-${Math.floor(100000 + Math.random() * 900000)}`,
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
      selectedProvider: namaPenyedia || 'GoPay',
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
    localStorage.removeItem('makandulu_token');
    localStorage.removeItem(KUNCI_STORAGE.PROFIL);
    setProfilPengguna(null);
    setPeranPengguna(null);
    setTahapAplikasi('select_role');
    setPesananSaatIni(null);
    setKeranjang([]);
    setNamaTokoDilihat(null);
    tampilkanToast('Sesi Berakhir', 'Silakan pilih peran Pembeli atau Penjual untuk melanjutkan.');
  };

  const totalJumlahItemKeranjang = keranjang.reduce((acc, x) => acc + x.qty, 0);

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

  if (tahapAplikasi === 'select_role' || !peranPengguna) {
    return (
      <>
        {elemenToast}

        <HalamanPilihPeran
          onSelectRole={(role) => {
            setPeranPengguna(role);
            setTahapAplikasi('auth');
          }}
          onOpenPortalModal={() => {
            setPeranPengguna('Pembeli');
            setTahapAplikasi('auth');
          }}
        />
      </>
    );
  }

  // =========================================================================
  // 2. TAHAP KEDUA: Halaman Login / Daftar terintegrasi (tab switcher)
  // =========================================================================
  if (tahapAplikasi === 'auth' && peranPengguna) {
    return (
      <div className="min-h-screen bg-[#f9f9ff]">
        {elemenToast}
        <AlurAutentikasiPeran
          userRole={peranPengguna}
          onSuccess={(profil) => {
            setProfilPengguna({
              ...profil,
              role: peranPengguna,
            });
            if (peranPengguna === 'Pembeli' && profil.address) {
              setAlamatTujuanSaatIni({
                label: 'Alamat Utama',
                street: profil.address,
                details: `Penerima: ${profil.name} (${profil.phone})`,
                notes: 'Hubungi penerima saat kurir tiba di lokasi.'
              });
            }
            setTahapAplikasi('app');
          }}
          onBackToRoleSelect={() => {
            setPeranPengguna(null);
            setTahapAplikasi('select_role');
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
            setNamaTokoDilihat(null);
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
        onOpenPortalModal={() => {
          setTahapAplikasi('auth');
        }}
        userProfile={profilPengguna}
        onOpenProfileModal={() => setModalProfilTerbuka(true)}
        onOpenPreferenceModal={() => setModalPreferensiTerbuka(true)}
      />

      {/* Konten Utama Berdasarkan Peran Pengguna & Tab Aktif */}
      <main className="w-full pt-28 flex-1">
        {peranPengguna === 'Pembeli' ? (
          <>
            {tabAktifPembeli === 'katalog' && (
              namaTokoDilihat ? (
                <ProfilToko
                  storeProfile={
                    daftarToko.find((t) => t.name.toLowerCase() === namaTokoDilihat.toLowerCase()) ||
                    STORE_PROFILES[namaTokoDilihat] || {
                      id: `store-${namaTokoDilihat.toLowerCase().replace(/\s+/g, '-')}`,
                      name: namaTokoDilihat,
                      tagline: 'Mitra Kuliner Terpercaya Pilihan MakanDulu',
                      cuisineType: 'Kuliner Nusantara',
                      rating: 4.8,
                      reviewCount: '500+ ulasan',
                      distance: '1.5 km',
                      deliveryTime: '15-20 mnt',
                      address: 'Jakarta Selatan',
                      openingHours: '09:00 - 21:00 WIB',
                      bannerUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80',
                      logoUrl: 'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=300&q=80',
                      promoText: 'Diskon Spesial Langsung dari Mitra Toko.',
                      description: 'Menyajikan aneka menu lezat khas nusantara dengan bahan pilihan bermutu.',
                      verified: true
                    }
                  }
                  menuList={daftarMenu}
                  cart={keranjang}
                  setCart={setKeranjang}
                  isStoreOpen={namaTokoDilihat === 'Resto Bebek Juara' ? statusTokoBuka : true}
                  onBackToCatalog={() => setNamaTokoDilihat(null)}
                  onNavigateToCartCheckout={() => {
                    setNamaTokoDilihat(null);
                    setTabAktifPembeli('keranjang');
                  }}
                  showToast={tampilkanToast}
                />
              ) : (
                <HalamanCheckout
                  menuList={daftarMenu}
                  cart={keranjang}
                  setCart={setKeranjang}
                  currentAddress={alamatTujuanSaatIni}
                  onOpenAddressModal={() => setModalAlamatTerbuka(true)}
                  onOrderSuccess={tanganiPesananBerhasil}
                  showToast={tampilkanToast}
                  onNavigateToCartCheckout={() => setTabAktifPembeli('keranjang')}
                  onOpenStoreProfile={(storeName) => setNamaTokoDilihat(storeName)}
                  isStoreOpen={statusTokoBuka}
                  userPreferences={profilPengguna?.preferences}
                  onOpenPreferenceModal={() => setModalPreferensiTerbuka(true)}
                  storeList={daftarToko}
                  recommendedMenus={daftarRekomendasi}
                  buyerId={profilPengguna?.id}
                />
              )
            )}

            {tabAktifPembeli === 'keranjang' && (
              <KeranjangPembeli
                cart={keranjang}
                setCart={setKeranjang}
                currentAddress={alamatTujuanSaatIni}
                onOpenAddressModal={() => setModalAlamatTerbuka(true)}
                onOrderSuccess={tanganiPesananBerhasil}
                onNavigateToCatalog={() => {
                  setNamaTokoDilihat(null);
                  setTabAktifPembeli('katalog');
                }}
                onOpenStoreProfile={(storeName) => {
                  setNamaTokoDilihat(storeName);
                  setTabAktifPembeli('katalog');
                }}
                showToast={tampilkanToast}
              />
            )}

            {tabAktifPembeli === 'tracking' && (
              <HalamanStatusPesananPembeli
                currentOrder={pesananSaatIni}
                onUpdateOrder={(upd) => setPesananSaatIni(upd)}
                onNavigateToCatalog={() => {
                  setNamaTokoDilihat(null);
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
                onBackToCatalog={() => {
                  setNamaTokoDilihat(null);
                  setTabAktifPembeli('katalog');
                }}
                onReorder={(order) => {
                  if (order.items && order.items.length > 0) {
                    const newCartItems: CartItem[] = order.items.map((it: any) => {
                      const menuIdStr = it.menuId || `menu-${it.idMenu || 1}`;
                      const live = daftarMenu.find((m) => m.id === menuIdStr || m.name === it.name);
                      return {
                        id: it.id || `c-${Date.now()}-${Math.random()}`,
                        menuId: live?.id || menuIdStr,
                        name: live?.name || it.name,
                        price: live?.price ?? it.price,
                        qty: it.qty || 1,
                        sublabel: it.sublabel || live?.modifier || 'Rasa Autentik Gurih',
                        restaurant: live?.restaurant || it.restaurant || order.restaurant || 'Mitra Kuliner',
                        stok: live?.stok,
                        isAvailable: live ? live.isAvailable : true,
                      };
                    });
                    apiClient
                      .kosongkanKeranjang()
                      .then(() =>
                        Promise.all(
                          newCartItems.map((ci) => apiClient.masukanItemKeKeranjang(ci.menuId, ci.qty))
                        )
                      )
                      .catch((err) => console.warn('Gagal sync reorder ke keranjang DB:', err));
                    setKeranjang(newCartItems);
                    setTabAktifPembeli('keranjang');
                    tampilkanToast(
                      'Menu Ditambahkan ke Keranjang',
                      `Pesanan #${order.orderNumber || order.idPesanan} siap dipesan ulang.`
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
                onToggleDiscount={tanganiAlihkanDiskon}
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
        currentPreferences={
          profilPengguna?.preferences || {
            tastes: ['pedas', 'gurih'],
            categories: ['ayam_bebek', 'nasi_bakar'],
            dietary: ['aman_lambung'],
          }
        }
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
        userProfile={
          profilPengguna || {
            id: 1,
            name: peranPengguna === 'Pembeli' ? 'Pembeli MakanDulu' : 'Mitra Penjual',
            email: 'user@makandulu.com',
            phone: '081234567890',
            address: 'Indonesia',
            role: peranPengguna || 'Pembeli',
            preferences: {
              tastes: ['pedas', 'gurih'],
              categories: ['ayam_bebek'],
              dietary: ['aman_lambung'],
            },
          }
        }
        userRole={peranPengguna || 'Pembeli'}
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

