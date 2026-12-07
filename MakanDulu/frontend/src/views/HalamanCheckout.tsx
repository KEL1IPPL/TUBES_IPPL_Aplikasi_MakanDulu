import React, { useState, useEffect, useRef } from 'react';
import { MenuItem, CartItem, DeliveryAddress, PaymentMethod, EWalletProvider, BankProvider, UserPreferences, StoreProfile, OrderSuccessMeta } from '../types';
import { STORE_PROFILES } from '../data/dataMock';
import HalamanDetailMenu from '../components/halaman_detail_menu';
import HalamanHasilPencarian from '../components/halaman_hasil_pencarian';
import apiClient, { SearchKatalogResponse } from '../services/apiClient';
import { jalankanCheckoutDanPembayaran } from '../utils/pembayaranMidtrans';

interface HalamanCheckoutProps {
  menuList: MenuItem[];
  cart: CartItem[];
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  currentAddress: DeliveryAddress;
  onOpenAddressModal: () => void;
  onOrderSuccess: (items: CartItem[], total: number, paymentMethod: PaymentMethod, selectedProvider?: string, meta?: OrderSuccessMeta) => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
  onNavigateToCartCheckout?: () => void;
  onOpenStoreProfile?: (storeName: string) => void;
  isStoreOpen?: boolean;
  userPreferences?: UserPreferences;
  onOpenPreferenceModal?: () => void;
  storeList?: StoreProfile[];
  recommendedMenus?: MenuItem[];
  buyerId?: number | string;
}

export const HalamanCheckout: React.FC<HalamanCheckoutProps> = ({
  menuList,
  cart,
  setCart,
  currentAddress,
  onOpenAddressModal,
  onOrderSuccess,
  showToast,
  onNavigateToCartCheckout,
  onOpenStoreProfile,
  isStoreOpen = true,
  userPreferences,
  onOpenPreferenceModal,
  storeList,
  recommendedMenus,
  buyerId,
}) => {
  // Status pencarian dan penyaringan katalog sesuai alur Robustness
  const [kataKunciPencarian, setKataKunciPencarian] = useState('');
  const [hasilPencarian, setHasilPencarian] = useState<SearchKatalogResponse | null>(null);
  const [sedangMencari, setSedangMencari] = useState(false);
  const [isModePencarian, setIsModePencarian] = useState(false);
  const [menuDetailTerpilih, setMenuDetailTerpilih] = useState<MenuItem | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestIdRef = useRef(0);

  /**
   * Flow 2 Sequence Diagram:
   * 8. Pembeli: pilih menu
   * 9. halaman_dashboard_pembeli -> katalog_controller: tampilkan detail menu
   * 10. katalog_controller -> Menu: ambil data detail menu
   * 11. Menu -> katalog_controller: detail menu
   * 12. katalog_controller -> halaman_detail_menu: tampilkan detail menu
   */
  const pilihMenuUntukDetail = async (menu: MenuItem) => {
    const numericId = typeof menu.id === 'number'
      ? menu.id
      : parseInt(String(menu.id).replace(/\D/g, ''), 10);

    if (numericId && !isNaN(numericId)) {
      try {
        const res = await apiClient.getDetailMenuKatalog(numericId);
        if (res.success && res.data) {
          setMenuDetailTerpilih({
            ...menu,
            ...res.data,
            id: menu.id,
            imageUrl: res.data.imageUrl || menu.imageUrl,
          });
          return;
        }
      } catch (err) {
        console.warn('Gagal memuat detail menu via API katalog_controller, fallback ke menu lokal:', err);
      }
    }
    setMenuDetailTerpilih(menu);
  };

  const [filterKategoriAktif, setFilterKategoriAktif] = useState('all');
  const [metodePembayaranDipilih, setMetodePembayaranDipilih] = useState<PaymentMethod>('ewallet');
  const [ewalletDipilih, setEwalletDipilih] = useState<EWalletProvider>('GoPay');
  const [bankDipilih, setBankDipilih] = useState<BankProvider>('Bank BCA');
  const [alamatTervalidasi, setAlamatTervalidasi] = useState(true);
  const [sedangProsesPesanan, setSedangProsesPesanan] = useState(false);
  const [pemberitahuanPeringatan, setPemberitahuanPeringatan] = useState<{ teks: string; tipe: 'error' | 'warning' } | null>(null);

  // Status Modal Peringatan Ganti Toko (1 Toko per Pesanan)
  const [modalGantiToko, setModalGantiToko] = useState<{
    tokoLama: string;
    tokoBaru: string;
    menuBaru: MenuItem;
  } | null>(null);

  // Status Keranjang Mengambang (Floating Draggable Cart)
  const [posisiYKeranjang, setPosisiYKeranjang] = useState(240);
  const [sedangMenggeser, setSedangMenggeser] = useState(false);
  const [drawerKeranjangTerbuka, setDrawerKeranjangTerbuka] = useState(false);
  const referensiGeser = useRef<{ mulaiY: number; posisiAwalY: number; sudahPindah: boolean }>({
    mulaiY: 0,
    posisiAwalY: 240,
    sudahPindah: false
  });

  const biayaOngkir = 10000;
  const biayaLayanan = 2000;

  // Perhitungan total belanja (konsisten dengan backend buatPesanan)
  const subtotalHargaMenu = cart.reduce((total, item) => total + item.price * item.qty, 0);
  const totalJumlahItem = cart.reduce((total, item) => total + item.qty, 0);
  const totalPembayaran = cart.length > 0 ? Math.max(0, subtotalHargaMenu + biayaOngkir + biayaLayanan) : 0;

  // Perubahan kuantitas menu (tersinkron ke ItemKeranjang DB)
  const ubahJumlahMenu = (id: string, selisih: number) => {
    const target = cart.find((x) => x.id === id);
    if (target) {
      if (selisih > 0 && target.stok !== undefined && target.qty + selisih > target.stok) {
        showToast(
          'Melebihi Stok Tersedia',
          `Stok "${target.name}" hanya tersisa ${target.stok} porsi.`,
          true
        );
        return;
      }
      const jumlahBaru = Math.max(0, target.qty + selisih);
      apiClient.updateItemKeranjangByMenu(target.menuId || target.id, jumlahBaru, buyerId).catch((err) => {
        console.warn('Gagal sync perubahan jumlah keranjang:', err);
      });
    }

    setCart((sebelumnya) => {
      return sebelumnya
        .map((item) => {
          if (item.id === id) {
            const jumlahBaru = item.qty + selisih;
            return { ...item, qty: jumlahBaru };
          }
          return item;
        })
        .filter((item) => item.qty > 0);
    });
  };

  const hapusMenuDariKeranjang = (id: string) => {
    const itemDihapus = cart.find((x) => x.id === id);
    if (itemDihapus) {
      apiClient.updateItemKeranjangByMenu(itemDihapus.menuId || itemDihapus.id, 0, buyerId).catch((err) => {
        console.warn('Gagal menghapus item dari keranjang DB:', err);
      });
    }
    setCart((sebelumnya) => sebelumnya.filter((x) => x.id !== id));
    if (itemDihapus) {
      showToast('Menu Dihapus', `${itemDihapus.name} dikeluarkan dari keranjang pesanan.`);
    }
  };

  // Jalankan pencarian via katalog_controller (Diagram Pencarian Normal & Salah Ketik / Preferensi)
  const jalankanPencarian = async (query: string, silentToast = false) => {
    const trimmed = query.trim();
    if (!trimmed) {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      setIsModePencarian(false);
      setHasilPencarian(null);
      return;
    }

    const requestId = ++searchRequestIdRef.current;
    setIsModePencarian(true);
    setSedangMencari(true);

    try {
      const res = await apiClient.searchKatalog(trimmed, filterKategoriAktif, buyerId);
      if (requestId !== searchRequestIdRef.current) return;
      setHasilPencarian(res);
      if (!silentToast) {
        if (res.ditemukan) {
          showToast(
            'Pencarian Berhasil',
            res.isFuzzyMatch
              ? `Menampilkan ${res.totalHasil ?? res.data.length} menu terdekat yang relevan.`
              : `Ditemukan ${res.totalHasil ?? res.data.length} menu.`
          );
        } else {
          showToast('Menu Tidak Ditemukan', 'Menampilkan rekomendasi alternatif sesuai preferensi.', true);
        }
      }
    } catch (err) {
      if (requestId !== searchRequestIdRef.current) return;
      console.error('Error saat pencarian katalog:', err);
      if (!silentToast) {
        showToast('Pencarian Gagal', 'Gagal memproses pencarian katalog ke backend.', true);
      }
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setSedangMencari(false);
      }
    }
  };

  const resetPencarian = () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchRequestIdRef.current++;
    setKataKunciPencarian('');
    setIsModePencarian(false);
    setHasilPencarian(null);
  };

  // Fungsi internal menambahkan item ke keranjang
  const eksekusiTambahMenu = (
    menu: MenuItem,
    timpaKeranjang = false,
    qty = 1,
    notes?: string,
    skipDbSync = false
  ) => {
    // Sinkronkan ke database Keranjang & ItemKeranjang (jika belum disinkronkan oleh HalamanDetailMenu)
    if (!skipDbSync) {
      const syncDb = async () => {
        try {
          if (timpaKeranjang) {
            await apiClient.kosongkanKeranjang();
          }
          await apiClient.masukanItemKeKeranjang(menu.id, qty, buyerId);
        } catch (err: any) {
          if (err?.status === 400 && err?.message) {
            showToast('Tidak Dapat Ditambahkan', err.message, true);
          } else {
            console.warn('Gagal sync menu ke database keranjang:', err);
          }
        }
      };
      syncDb();
    }

    setCart((sebelumnya) => {
      const daftarDasar = timpaKeranjang ? [] : sebelumnya;
      const sudahAda = daftarDasar.find((x) => x.menuId === menu.id || x.name === menu.name);
      if (sudahAda) {
        return daftarDasar.map((x) =>
          x.id === sudahAda.id ? { ...x, price: menu.price, stok: menu.stok, qty: x.qty + qty, sublabel: notes || x.sublabel } : x
        );
      }
      return [
        ...daftarDasar,
        {
          id: `cart-${Date.now()}`,
          menuId: menu.id,
          name: menu.name,
          price: menu.price,
          qty: qty,
          sublabel: notes || menu.modifier || 'Rasa Autentik Gurih',
          restaurant: menu.restaurant,
          stok: menu.stok,
          isAvailable: menu.isAvailable,
        }
      ];
    });

    if (!skipDbSync) {
      showToast('Berhasil Ditambahkan', 'Menu telah ditambahkan ke keranjang');
    }
  };

  // Menambahkan menu dengan aturan 1 Pesanan = 1 Toko & batas stok
  const tambahMenuKeKeranjang = (
    menu: MenuItem,
    qty = 1,
    notes?: string,
    alreadySyncedToDb = false
  ) => {
    if (!isStoreOpen) {
      showToast('Toko Sedang Tutup', `${menu.restaurant} sedang tutup dan tidak menerima pesanan saat ini.`, true);
      return;
    }

    if (!menu.isAvailable) {
      showToast('Stok Habis', `${menu.name} sedang tidak tersedia di resto.`, true);
      return;
    }

    // Cek apakah keranjang sudah berisi menu dari resto lain
    if (cart.length > 0) {
      const tokoSaatIni = cart[0].restaurant;
      if (tokoSaatIni && tokoSaatIni.trim().toLowerCase() !== menu.restaurant.trim().toLowerCase()) {
        setModalGantiToko({
          tokoLama: tokoSaatIni,
          tokoBaru: menu.restaurant,
          menuBaru: menu
        });
        return;
      }
    }

    const existing = cart.find((x) => x.menuId === menu.id || x.name === menu.name);
    if (!alreadySyncedToDb && menu.stok !== undefined && (existing?.qty || 0) + qty > menu.stok) {
      showToast(
        'Melebihi Stok Tersedia',
        `Stok "${menu.name}" hanya tersisa ${menu.stok} porsi.`,
        true
      );
      return;
    }

    eksekusiTambahMenu(menu, false, qty, notes, alreadySyncedToDb);
  };

  const konfirmasiGantiToko = () => {
    if (modalGantiToko) {
      eksekusiTambahMenu(modalGantiToko.menuBaru, true);
      showToast('Resto Diganti', `Keranjang diperbarui dengan menu dari ${modalGantiToko.tokoBaru}.`);
      setModalGantiToko(null);
    }
  };

  const kirimPesananSelesai = async () => {
    if (cart.length === 0) {
      showToast('Keranjang Kosong', 'Pilih menu favorit Anda sebelum checkout.', true);
      return;
    }

    const itemHabis = cart.find((item) => item.isAvailable === false);
    if (itemHabis) {
      showToast('Menu Stok Habis', `Menu "${itemHabis.name}" stoknya habis. Hapus menu dari keranjang.`, true);
      return;
    }

    const jumlahMelebihiStok = cart.find(
      (item) => item.stok !== undefined && item.qty > item.stok
    );
    if (jumlahMelebihiStok) {
      showToast(
        'Stok Menu Berubah',
        `Stok "${jumlahMelebihiStok.name}" sekarang ${jumlahMelebihiStok.stok} porsi. Kurangi jumlah di keranjang sebelum checkout.`,
        true
      );
      return;
    }

    if (!alamatTervalidasi) {
      showToast('Alamat Belum Diisi', 'Silakan tentukan alamat pengantaran yang valid.', true);
      onOpenAddressModal();
      return;
    }

    if (!isStoreOpen) {
      showToast('Toko Sedang Tutup', 'Resto sedang tutup dan tidak menerima pesanan.', true);
      return;
    }

    const namaPenyedia =
      metodePembayaranDipilih === 'ewallet'
        ? `E-Wallet (${ewalletDipilih})`
        : metodePembayaranDipilih === 'bank_va'
        ? `Transfer Bank (${bankDipilih})`
        : 'COD (Bayar Tunai di Tempat)';

    setSedangProsesPesanan(true);

    try {
      await jalankanCheckoutDanPembayaran({
        payload: {
          items: cart.map((c) => ({
            idMenu: c.menuId || c.id,
            name: c.name,
            price: c.price,
            qty: c.qty,
          })),
          alamatPengantaran: `${currentAddress.street}, ${currentAddress.details}`,
          metodePembayaran: metodePembayaranDipilih === 'cod' ? 'COD' : namaPenyedia,
          ongkir: biayaOngkir + biayaLayanan,
        },
        cart,
        setCart,
        totalPayment: totalPembayaran,
        paymentMethod: metodePembayaranDipilih,
        providerLabel: namaPenyedia,
        onOrderSuccess,
        onFinishUi: () => {
          setSedangProsesPesanan(false);
          setDrawerKeranjangTerbuka(false);
        },
        showToast,
      });
    } catch (err) {
      setSedangProsesPesanan(false);
      showToast(
        'Gagal Membuat Pesanan',
        err instanceof Error ? err.message : 'Terjadi kesalahan pada server saat memproses pesanan.',
        true
      );
    }
  };

  // Logika Drag Vertikal untuk Keranjang Mengambang
  const mulaiGeser = (clientY: number) => {
    setSedangMenggeser(true);
    referensiGeser.current = {
      mulaiY: clientY,
      posisiAwalY: posisiYKeranjang,
      sudahPindah: false
    };
  };

  useEffect(() => {
    const tanganiPergerakan = (e: MouseEvent | TouchEvent) => {
      if (!sedangMenggeser) return;
      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
      const deltaY = clientY - referensiGeser.current.mulaiY;
      if (Math.abs(deltaY) > 5) {
        referensiGeser.current.sudahPindah = true;
      }
      const batasAtas = 100; // di bawah menu bar
      const batasBawah = window.innerHeight - 130;
      const posisiBaru = Math.min(batasBawah, Math.max(batasAtas, referensiGeser.current.posisiAwalY + deltaY));
      setPosisiYKeranjang(posisiBaru);
    };

    const tanganiSelesaiGeser = () => {
      setSedangMenggeser(false);
    };

    if (sedangMenggeser) {
      window.addEventListener('mousemove', tanganiPergerakan);
      window.addEventListener('mouseup', tanganiSelesaiGeser);
      window.addEventListener('touchmove', tanganiPergerakan);
      window.addEventListener('touchend', tanganiSelesaiGeser);
    }

    return () => {
      window.removeEventListener('mousemove', tanganiPergerakan);
      window.removeEventListener('mouseup', tanganiSelesaiGeser);
      window.removeEventListener('touchmove', tanganiPergerakan);
      window.removeEventListener('touchend', tanganiSelesaiGeser);
    };
  }, [sedangMenggeser]);

  // Penyaringan Preferensi Selera Pembeli
  const seleraDipilihPengguna = userPreferences?.tastes && userPreferences.tastes.length > 0
    ? userPreferences.tastes
    : [];
  const kategoriDipilihPengguna = userPreferences?.categories && userPreferences.categories.length > 0
    ? userPreferences.categories
    : [];

  const normalisasiKunciRasa = (t: string) => {
    const s = t.toLowerCase();
    if (s.includes('manis')) return 'manis';
    if (s.includes('pedas')) return 'pedas';
    if (s.includes('gurih')) return 'gurih';
    if (s.includes('asam')) return 'asam';
    if (s.includes('asin')) return 'asin';
    return s;
  };

  const menuSesuaiPreferensi = menuList.filter((item) => {
    if (seleraDipilihPengguna.length === 0 && kategoriDipilihPengguna.length === 0) return false;
    const rasaItem = (item.tasteCategory || []).map((t) => normalisasiKunciRasa(t));

    if (seleraDipilihPengguna.length > 0) {
      const cocokRasa = seleraDipilihPengguna.some((t) => {
        const norm = normalisasiKunciRasa(t);
        return rasaItem.includes(norm);
      });
      if (!cocokRasa) return false;
    }

    if (kategoriDipilihPengguna.length > 0) {
      const cocokKategori = kategoriDipilihPengguna.some((c) => {
        const itemCat = item.category.toLowerCase().replace('-', '_');
        const cNorm = c.toLowerCase().replace('-', '_');
        if (cNorm === 'ayam_bebek') return itemCat === 'ayam_bebek' || item.name.toLowerCase().includes('ayam') || item.name.toLowerCase().includes('bebek');
        if (cNorm === 'mie_bakso') return itemCat === 'mie_bakso' || item.name.toLowerCase().includes('mie') || item.name.toLowerCase().includes('bakso');
        if (cNorm === 'nasi_bakar') return itemCat === 'nasi_bakar' || item.name.toLowerCase().includes('nasi');
        if (cNorm === 'minuman') return itemCat === 'minuman' || item.name.toLowerCase().includes('es') || item.name.toLowerCase().includes('teh') || item.name.toLowerCase().includes('jeruk') || item.name.toLowerCase().includes('cendol');
        if (cNorm === 'martabak' || cNorm === 'camilan') return itemCat === 'camilan' || item.name.toLowerCase().includes('martabak') || item.name.toLowerCase().includes('pisang');
        if (cNorm === 'sambal') return item.name.toLowerCase().includes('sambal');
        return itemCat.includes(cNorm) || cNorm.includes(itemCat);
      });
      if (seleraDipilihPengguna.length > 0) return true;
      return cocokKategori;
    }

    return true;
  });

  const daftarRekomendasi = (recommendedMenus && recommendedMenus.length > 0)
    ? recommendedMenus
    : (menuSesuaiPreferensi.length > 0
        ? menuSesuaiPreferensi
        : menuList.filter((x) => x.rating >= 4.8).slice(0, 4));

  const daftarTokoAktif = storeList && storeList.length > 0 ? storeList : Object.values(STORE_PROFILES);

  // Menu tersaring pencarian & tombol filter
  const menuTersaring = menuList.filter((item) => {
    const cocokPencarian =
      !kataKunciPencarian.trim() ||
      item.name.toLowerCase().includes(kataKunciPencarian.toLowerCase()) ||
      item.description.toLowerCase().includes(kataKunciPencarian.toLowerCase()) ||
      item.restaurant.toLowerCase().includes(kataKunciPencarian.toLowerCase());
    if (!cocokPencarian) return false;

    if (filterKategoriAktif === 'promo') {
      return Boolean(
        (item.originalPrice && item.originalPrice > item.price) ||
        (item.discountPercentage && item.discountPercentage > 0) ||
        item.tag.toLowerCase().includes('diskon')
      );
    }
    if (filterKategoriAktif === 'ayam-bebek') return item.category === 'ayam-bebek';
    if (filterKategoriAktif === 'sambal') return item.tasteCategory.includes('pedas');
    if (filterKategoriAktif === 'mie-bakso') return item.category === 'mie-bakso';
    if (filterKategoriAktif === 'rating') return item.rating >= 4.8;
    if (filterKategoriAktif === 'harga') return item.price < 30000;
    return true;
  });

  return (
    <div className="flex flex-col w-full relative">
      {/* ========================================================================= */}
      {/* 1. BILAH PENCARIAN DI BAWAH MENU BAR (STICKY, TIDAK IKUT TURUN KETIKA DI-SCROLL) */}
      {/* ========================================================================= */}
      <div className="sticky top-[112px] z-30 bg-[#f9f9ff]/95 backdrop-blur-xl border-b border-[#dee8ff] py-3 px-4 sm:px-6 lg:px-12 shadow-sm transition-all">
        <div className="max-w-7xl mx-auto flex items-center gap-2 sm:gap-3">
          {/* Baris Input Pencarian */}
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5a4138]">
              search
            </span>
            <input
              type="text"
              value={kataKunciPencarian}
              onChange={(e) => setKataKunciPencarian(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  jalankanPencarian(kataKunciPencarian);
                }
              }}
              placeholder="Cari makanan favorit, bebek bumbu hitam, bakso, nama resto..."
              className="w-full pl-11 pr-10 py-2.5 bg-white text-[#111c2d] rounded-2xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#cc4900] transition-all border border-[#dee8ff] shadow-2xs"
            />
            {kataKunciPencarian && (
              <button
                onClick={resetPencarian}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a4138] hover:text-[#111c2d] p-1 rounded-full transition-colors"
                title="Bersihkan Pencarian"
                type="button"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!kataKunciPencarian.trim()) {
                showToast('Input Kosong', 'Ketik kata kunci nama makanan atau resto.', true);
              } else {
                jalankanPencarian(kataKunciPencarian);
              }
            }}
            className="px-4 sm:px-5 py-2.5 bg-[#a33900] text-white rounded-2xl text-xs sm:text-sm font-bold hover:bg-[#cc4900] shadow-xs transition-all flex items-center justify-center gap-1.5 shrink-0"
          >
            <span className="material-symbols-outlined text-base">manage_search</span>
            <span className="hidden sm:inline">Cari Makanan</span>
          </button>
        </div>
      </div>

      {/* Jika dalam mode pencarian (Alternative Flow #1 & #2), tampilkan Boundary HalamanHasilPencarian */}
      {isModePencarian ? (
        <section className="w-full px-4 sm:px-6 lg:px-12 py-6 max-w-7xl mx-auto">
          <HalamanHasilPencarian
            searchQuery={kataKunciPencarian}
            onSearchChange={(q) => {
              setKataKunciPencarian(q);
              if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
              if (!q.trim()) {
                jalankanPencarian('');
                return;
              }
              searchDebounceRef.current = setTimeout(() => {
                jalankanPencarian(q, true);
              }, 350);
            }}
            onResetSearch={resetPencarian}
            isSearching={sedangMencari}
            searchResult={hasilPencarian}
            onSelectMenu={(menu) => pilihMenuUntukDetail(menu)}
            onAddToCart={(menu) => tambahMenuKeKeranjang(menu)}
            onOpenStoreProfile={(storeName) => {
              resetPencarian();
              onOpenStoreProfile && onOpenStoreProfile(storeName);
            }}
            userPreferences={userPreferences}
          />
        </section>
      ) : (
        <>
          {/* ========================================================================= */}
          {/* 2. REKOMENDASI DI BAWAH SEARCH (MENU PILIHAN SESUAI SELERA / RATING TERTINGGI) */}
          {/* ========================================================================= */}
          <section className="w-full px-4 sm:px-6 lg:px-12 pt-5 pb-2">
        <div className="max-w-7xl mx-auto">
          <div className="rounded-3xl bg-gradient-to-br from-[#fff7f4] via-[#ffede6] to-[#f0f3ff] p-5 sm:p-7 border-2 border-[#ffdbce] shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[#ffdbce]">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#cc4900] text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs">
                    <span className="material-symbols-outlined text-xs">recommend</span>
                    Rekomendasi Pilihan Untuk Anda
                  </span>
                  {seleraDipilihPengguna.map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-full bg-white text-[#a33900] text-[10px] font-bold border border-[#ffdbce] shadow-2xs capitalize">
                      🌶️ Rasa: {t.replace('_', ' ')}
                    </span>
                  ))}
                  {kategoriDipilihPengguna.map((c) => (
                    <span key={c} className="px-2 py-0.5 rounded-full bg-white text-[#111c2d] text-[10px] font-bold border border-[#dee8ff] shadow-2xs capitalize">
                      🍽️ {c.replace('_', ' ')}
                    </span>
                  ))}
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-[#111c2d] leading-tight">
                  Rekomendasi Hidangan Lezat Pilihan Hari Ini
                </h2>
                <p className="text-xs text-[#5a4138]">
                  Menampilkan hidangan terbaik dari mitra resto pilihan yang dikurasi khusus sesuai selera cita rasa Anda.
                </p>
              </div>

              {onOpenPreferenceModal && (
                <button
                  type="button"
                  onClick={onOpenPreferenceModal}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#ffdbce] text-[#a33900] text-xs font-bold border border-[#ffdbce] shadow-2xs transition-all flex items-center gap-1.5 self-start md:self-center"
                >
                  <span className="material-symbols-outlined text-sm">tune</span>
                  <span>Ubah Preferensi</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </button>
              )}
            </div>

            {/* Grid Menu Hasil Rekomendasi */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {daftarRekomendasi.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl p-3.5 border shadow-xs transition-all flex flex-col justify-between ${
                    item.isAvailable
                      ? 'bg-white border-[#ffdbce] hover:shadow-md'
                      : 'bg-[#f4f4f6] border-[#d8d8de] opacity-60 grayscale'
                  }`}
                >
                  <div>
                    <div className="relative h-36 w-full rounded-xl overflow-hidden mb-3 bg-[#f0f3ff]">
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src =
                            'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';
                        }}
                      />
                      {!item.isAvailable ? (
                        <div className="absolute inset-0 bg-black/50 backdrop-blur-2xs flex items-center justify-center">
                          <span className="px-3 py-1 rounded-xl bg-[#ba1a1a] text-white text-[10px] font-black uppercase tracking-wider shadow-sm">
                            Stok Habis
                          </span>
                        </div>
                      ) : (
                        <>
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#a33900] text-white text-[10px] font-extrabold uppercase">
                            Rekomendasi
                          </span>
                          {item.stok !== undefined && (
                            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-bold backdrop-blur-xs">
                              Stok: {item.stok}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 mb-1">
                      <button
                        type="button"
                        onClick={() => onOpenStoreProfile && onOpenStoreProfile(item.restaurant)}
                        className="text-[11px] font-bold text-[#a33900] hover:underline flex items-center gap-1 truncate text-left"
                        title={`Lihat profil toko ${item.restaurant}`}
                      >
                        <span className="material-symbols-outlined text-xs">store</span>
                        <span className="truncate">{item.restaurant}</span>
                      </button>
                      <div className="flex items-center gap-0.5 text-[11px] font-bold text-[#825100] shrink-0">
                        <span className="material-symbols-outlined text-xs text-[#825100]">star</span>
                        <span>{item.rating}</span>
                      </div>
                    </div>

                    <h4
                      onClick={() => item.isAvailable && pilihMenuUntukDetail(item)}
                      className="text-sm font-bold text-[#111c2d] leading-snug line-clamp-1 cursor-pointer hover:text-[#cc4900] transition-colors"
                    >
                      {item.name}
                    </h4>
                    <p className="text-[11px] text-[#5a4138] mt-1 line-clamp-2">{item.description}</p>
                  </div>

                  <div className="mt-3 pt-3 border-t border-[#f0f3ff] flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#111c2d]">
                      Rp {item.price.toLocaleString('id-ID')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => pilihMenuUntukDetail(item)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#cc4900] text-xs font-bold transition-all cursor-pointer"
                      >
                        Detail
                      </button>
                      {!item.isAvailable ? (
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="px-3 py-1.5 rounded-xl bg-[#e0e0e0] text-[#757575] text-[11px] font-bold cursor-not-allowed opacity-80"
                        >
                          Tambah ke Keranjang
                        </button>
                      ) : !isStoreOpen ? (
                        <button
                          type="button"
                          disabled
                          className="text-[10px] font-bold text-[#ba1a1a] bg-[#ffdad6] px-2 py-1 rounded-lg cursor-not-allowed opacity-80"
                        >
                          Toko Tutup
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => tambahMenuKeKeranjang(item)}
                          className="px-3 py-1.5 rounded-xl bg-[#cc4900] text-white text-xs font-bold hover:bg-[#a33900] transition-colors flex items-center gap-1 shadow-2xs active:scale-95"
                        >
                          <span className="material-symbols-outlined text-sm">add_shopping_cart</span>
                          <span>+ Keranjang</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 3. KERANJANG KECIL MENGAMBANG DI KANAN */}
      {/* ========================================================================= */}
      <div
        style={{ top: `${posisiYKeranjang}px` }}
        className="fixed right-3 sm:right-6 z-40 select-none transition-shadow"
      >
        {/* Tombol Keranjang: Fleksibel Digeser Langsung Seluruh Wadah */}
        <div
          onMouseDown={(e) => {
            if (e.button === 0) mulaiGeser(e.clientY);
          }}
          onTouchStart={(e) => mulaiGeser(e.touches[0].clientY)}
          onClick={(e) => {
            if (referensiGeser.current.sudahPindah) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            setDrawerKeranjangTerbuka(!drawerKeranjangTerbuka);
          }}
          className="flex items-center bg-white/95 backdrop-blur-md rounded-2xl shadow-xl border-2 border-[#ffdbce] hover:border-[#cc4900] transition-all p-2.5 gap-3 cursor-grab active:cursor-grabbing hover:shadow-2xl active:scale-[0.98]"
          title="Klik untuk membuka keranjang belanja atau geser ke atas/bawah"
        >
          {/* Hanya Ikon Keranjang dengan Badge Jumlah */}
          <div className="relative w-10 h-10 rounded-xl bg-[#cc4900] text-white flex items-center justify-center shadow-xs shrink-0 pointer-events-none">
            <span className="material-symbols-outlined text-2xl">shopping_cart</span>
            {totalJumlahItem > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#111c2d] text-white text-[10px] font-black flex items-center justify-center border-2 border-white shadow-2xs">
                {totalJumlahItem}
              </span>
            )}
          </div>

          {/* Keterangan Berapa Banyak Makanan yang Masuk Beserta Harga */}
          <div className="flex flex-col text-left pr-2 pointer-events-none">
            <span className="text-[11px] font-bold text-[#5a4138]">
              {totalJumlahItem > 0 ? `${totalJumlahItem} Makanan` : '0 Makanan'}
            </span>
            <span className="text-xs sm:text-sm font-black text-[#111c2d] leading-tight">
              Rp {subtotalHargaMenu.toLocaleString('id-ID')}
            </span>
          </div>
        </div>

        {/* Panel Cepat Keranjang Mini (Bisa di-scroll) */}
        {drawerKeranjangTerbuka && (
          <div className="absolute right-0 top-16 w-80 sm:w-96 max-h-[80vh] flex flex-col bg-white rounded-3xl shadow-2xl border-2 border-[#dee8ff] p-4 z-50 animate-in fade-in zoom-in-95">
            {/* Header Keranjang dengan Informasi Resto Aktif */}
            <div className="flex items-center justify-between pb-2.5 border-b border-[#e7eeff] shrink-0">
              <div className="flex flex-col text-left">
                <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[#cc4900] text-lg">shopping_bag</span>
                  <span className="text-sm font-bold text-[#111c2d]">Keranjang Pesanan</span>
                </div>
                {cart.length > 0 && (
                  <span className="text-[10px] text-[#006c49] font-bold mt-0.5 flex items-center gap-1">
                    <span className="material-symbols-outlined text-xs">store</span>
                    <span>Toko: {cart[0].restaurant}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrawerKeranjangTerbuka(false)}
                className="w-7 h-7 rounded-full bg-[#f0f3ff] text-[#5a4138] hover:text-[#111c2d] flex items-center justify-center shrink-0 cursor-pointer"
                title="Tutup Keranjang"
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>

            {/* Area Daftar Item Keranjang Kecil yang BISA DI-SCROLL */}
            <div className="flex-1 overflow-y-auto max-h-64 sm:max-h-72 divide-y divide-[#f0f3ff] my-2 pr-1.5 scrollbar-thin">
              {cart.length === 0 ? (
                <div className="py-8 text-center text-[#5a4138] flex flex-col items-center gap-1.5">
                  <span className="material-symbols-outlined text-3xl text-[#cfdaf2]">remove_shopping_cart</span>
                  <span className="text-xs font-bold text-[#111c2d]">Keranjang Masih Kosong</span>
                  <span className="text-[11px]">Pilih menu lezat di katalog untuk mulai memesan.</span>
                </div>
              ) : (
                cart.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex flex-col flex-1 text-left min-w-0">
                      <span className="text-xs font-bold text-[#111c2d] truncate">{item.name}</span>
                      <span className="text-[10px] text-[#cc4900] font-semibold truncate">{item.restaurant}</span>
                      <span className="text-xs font-bold text-[#111c2d] mt-0.5">
                        Rp {(item.price * item.qty).toLocaleString('id-ID')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 bg-[#f0f3ff] px-2 py-1 rounded-xl border border-[#dee8ff]">
                      <button
                        type="button"
                        onClick={() => ubahJumlahMenu(item.id, -1)}
                        className="w-5 h-5 rounded-md bg-white text-[#111c2d] flex items-center justify-center text-xs font-bold hover:bg-[#dee8ff] cursor-pointer"
                      >
                        -
                      </button>
                      <span className="text-xs font-bold px-1">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => ubahJumlahMenu(item.id, 1)}
                        className="w-5 h-5 rounded-md bg-white text-[#111c2d] flex items-center justify-center text-xs font-bold hover:bg-[#dee8ff] cursor-pointer"
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => hapusMenuDariKeranjang(item.id)}
                      className="p-1 text-[#5a4138] hover:text-[#ba1a1a] cursor-pointer"
                      title="Hapus"
                    >
                      <span className="material-symbols-outlined text-base">delete</span>
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Total Pembayaran & Tombol Lanjut */}
            {cart.length > 0 && (
              <div className="pt-3 border-t border-[#dee8ff] flex flex-col gap-2 shrink-0">
                <div className="space-y-1 text-[11px] text-[#5a4138]">
                  <div className="flex justify-between">
                    <span>Subtotal Menu:</span>
                    <span className="font-bold text-[#111c2d]">
                      Rp {subtotalHargaMenu.toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Ongkos Kirim & Layanan:</span>
                    <span className="font-bold text-[#111c2d]">
                      Rp {(biayaOngkir + biayaLayanan).toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>
                <div className="flex justify-between items-center text-xs pt-1.5 border-t border-[#f0f3ff]">
                  <span className="font-bold text-[#111c2d]">Total Bayar:</span>
                  <span className="font-extrabold text-sm text-[#cc4900]">
                    Rp {totalPembayaran.toLocaleString('id-ID')}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {onNavigateToCartCheckout && (
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerKeranjangTerbuka(false);
                        onNavigateToCartCheckout();
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-[#cc4900] text-white text-xs font-bold hover:bg-[#a33900] transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base">shopping_cart_checkout</span>
                      <span>Halaman Checkout</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={kirimPesananSelesai}
                    disabled={sedangProsesPesanan}
                    className="py-2.5 px-3 rounded-xl bg-[#006c49] text-white text-xs font-bold hover:bg-[#005236] transition-colors flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                  >
                    <span>Bayar Sekarang</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL KONFIRMASI GANTI TOKO (ATURAN 1 PESANAN = 1 TOKO) */}
      {/* ========================================================================= */}
      {modalGantiToko && (
        <div className="fixed inset-0 z-50 bg-[#111c2d]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 sm:p-7 shadow-2xl border border-[#dee8ff] animate-in zoom-in-95">
            <div className="w-14 h-14 rounded-2xl bg-[#ffdbce] text-[#cc4900] flex items-center justify-center mb-4 mx-auto shadow-xs">
              <span className="material-symbols-outlined text-3xl">swap_horiz</span>
            </div>

            <h3 className="text-lg font-black text-[#111c2d] text-center mb-1.5">
              Ganti Pesanan ke Resto Lain?
            </h3>

            <div className="bg-[#f0f3ff] p-4 rounded-2xl border border-[#dee8ff] text-xs text-[#5a4138] leading-relaxed my-3.5 text-left">
              <p>
                Keranjang Anda saat ini berisi menu dari <strong className="text-[#111c2d]">{modalGantiToko.tokoLama}</strong>.
              </p>
              <p className="mt-2 text-[#ba1a1a] font-bold">
                ⚠️ Satu pesanan hanya dapat diproses dari satu resto mitra dalam satu waktu.
              </p>
              <p className="mt-2">
                Jika memilih menu ini, maka seluruh menu di toko <strong>{modalGantiToko.tokoLama}</strong> yang ada di keranjang akan <strong>dihapus dan diganti</strong> dengan menu yang sedang Anda pilih di <strong>{modalGantiToko.tokoBaru}</strong>:
              </p>
              <div className="mt-3 p-2.5 bg-white rounded-xl border border-[#ffdbce] font-bold text-[#111c2d] flex items-center justify-between shadow-2xs">
                <span className="truncate pr-2">🍽️ {modalGantiToko.menuBaru.name}</span>
                <span className="text-[#cc4900] shrink-0">Rp {modalGantiToko.menuBaru.price.toLocaleString('id-ID')}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => setModalGantiToko(null)}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#5a4138] text-xs font-bold transition-colors cursor-pointer"
              >
                Tetap di {modalGantiToko.tokoLama}
              </button>
              <button
                type="button"
                onClick={konfirmasiGantiToko}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-[#cc4900] hover:bg-[#a33900] text-white text-xs font-bold shadow-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <span className="material-symbols-outlined text-sm">check</span>
                <span>Ganti Resto & Tambahkan</span>
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Konteks Alamat & Metode Pembayaran Ringkas */}
      <div className="w-full bg-white shadow-2xs border-b border-[#dee8ff]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-12 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ffdbce] flex items-center justify-center text-[#a33900] shrink-0">
              <span className="material-symbols-outlined text-lg">location_on</span>
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-[#5a4138] font-bold">
                  Alamat Pengantaran
                </span>
                <span className="px-1.5 py-0.2 rounded bg-[#6ffbbe] text-[#005236] text-[9px] font-extrabold uppercase">
                  {currentAddress.label}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-bold text-[#111c2d] truncate max-w-sm sm:max-w-md">
                  {currentAddress.street}, {currentAddress.details}
                </span>
                <button
                  type="button"
                  onClick={onOpenAddressModal}
                  className="text-xs text-[#a33900] font-bold hover:underline shrink-0"
                >
                  Ubah Alamat
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 bg-[#f0f3ff] rounded-xl border border-[#dee8ff]">
            <span className="material-symbols-outlined text-[#006c49] text-sm">verified_user</span>
            <span className="text-xs font-bold text-[#111c2d]">GoPay • DANA • OVO • Bank BCA • COD</span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. KATALOG UTAMA (SEMUA MENU ACAK DARI SELURUH TOKO & PROFIL TOKO) */}
      {/* ========================================================================= */}
      <main className="w-full px-4 sm:px-6 lg:px-12 py-6">
        <div className="max-w-7xl mx-auto flex flex-col gap-6">
          {/* Toko Tutup Banner Jika Ada */}
          {!isStoreOpen && (
            <div className="p-4 rounded-2xl bg-[#ffdad6] border border-[#ffb4ab] flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-2xl text-[#ba1a1a]">store</span>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-[#ba1a1a]">Resto Bebek Juara Sedang Tutup</h4>
                  <p className="text-[11px] text-[#5a4138]">Menu tetap dapat dilihat, namun pemesanan sementara dinonaktifkan.</p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white text-[#ba1a1a] text-[10px] font-extrabold uppercase border border-[#ffb4ab]">
                Tutup
              </span>
            </div>
          )}

          {/* Header Semua Menu Acak */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#dee8ff]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-6 rounded-full bg-[#cc4900]"></span>
              <div>
                <h2 className="text-lg font-extrabold text-[#111c2d]">
                  {filterKategoriAktif === 'promo' ? '🔥 Promo Diskon Spesial Mitra Penjual' : 'Semua Menu'}
                </h2>
                <span className="text-xs text-[#5a4138]">
                  Menampilkan hidangan populer dari berbagai resto mitra. Klik nama toko pada setiap menu untuk melihat profil resto.
                </span>
              </div>
            </div>

          </div>

          {/* Grid Menu Utama (Spacious Responsive Grid) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {menuTersaring.map((item) => (
              <div
                key={item.id}
                className={`rounded-3xl p-4 border shadow-xs transition-all flex flex-col justify-between group ${
                  item.isAvailable
                    ? 'bg-white border-[#dee8ff] hover:shadow-md'
                    : 'bg-[#f4f4f6] border-[#d8d8de] opacity-60 grayscale'
                }`}
              >
                <div>
                  <div
                    onClick={() => pilihMenuUntukDetail(item)}
                    className="relative h-44 w-full rounded-2xl overflow-hidden mb-3.5 bg-[#f0f3ff] cursor-pointer"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src =
                          'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';
                      }}
                    />
                    {!item.isAvailable ? (
                      <div className="absolute inset-0 bg-black/50 backdrop-blur-2xs flex items-center justify-center">
                        <span className="px-3 py-1 rounded-xl bg-[#ba1a1a] text-white text-xs font-black shadow-sm uppercase tracking-wider">
                          Stok Habis
                        </span>
                      </div>
                    ) : item.stok !== undefined && (
                      <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-white text-[10px] font-bold">
                        Sisa {item.stok} porsi
                      </span>
                    )}
                    {item.isAvailable && item.discountPercentage && item.discountPercentage > 0 && (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-[#ba1a1a] text-white text-[10px] font-extrabold uppercase shadow-xs">
                        Diskon {item.discountPercentage}%
                      </span>
                    )}
                    <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-white text-[10px] font-semibold">
                      {item.distance} • 15-20 mnt
                    </span>
                  </div>

                  {/* Keterangan Asal Toko & Nama Toko Bisa Dipencet */}
                  <div className="flex items-center justify-between gap-1 mb-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenStoreProfile && onOpenStoreProfile(item.restaurant)}
                      className="text-xs font-bold text-[#a33900] hover:text-[#cc4900] hover:underline flex items-center gap-1 truncate text-left"
                      title={`Klik untuk melihat detail profil toko ${item.restaurant}`}
                    >
                      <span className="material-symbols-outlined text-sm text-[#a33900]">store</span>
                      <span className="truncate">{item.restaurant}</span>
                    </button>

                    <div className="flex items-center gap-0.5 text-xs font-bold text-[#825100] shrink-0">
                      <span className="material-symbols-outlined text-sm text-[#825100]">star</span>
                      <span>{item.rating}</span>
                    </div>
                  </div>

                  <h3
                    onClick={() => pilihMenuUntukDetail(item)}
                    className="text-base font-bold text-[#111c2d] leading-snug line-clamp-1 cursor-pointer hover:text-[#cc4900] transition-colors"
                  >
                    {item.name}
                  </h3>
                  <p className="text-xs text-[#5a4138] mt-1 line-clamp-2">
                    {item.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#f0f3ff] flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    {item.originalPrice && item.originalPrice > item.price && (
                      <span className="text-[11px] text-[#5a4138] line-through">
                        Rp {item.originalPrice.toLocaleString('id-ID')}
                      </span>
                    )}
                    <span className="text-base font-extrabold text-[#111c2d]">
                      Rp {item.price.toLocaleString('id-ID')}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => pilihMenuUntukDetail(item)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#cc4900] text-xs font-bold transition-all cursor-pointer"
                    >
                      Detail
                    </button>
                    {!item.isAvailable ? (
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="px-3 py-2 rounded-xl bg-[#e0e0e0] text-[#757575] text-xs font-bold cursor-not-allowed opacity-80"
                      >
                        Tambah ke Keranjang
                      </button>
                    ) : !isStoreOpen ? (
                      <button
                        type="button"
                        disabled
                        className="px-3 py-1.5 rounded-xl bg-[#ffdad6] text-[#ba1a1a] text-xs font-bold cursor-not-allowed opacity-80"
                      >
                        Toko Tutup
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => tambahMenuKeKeranjang(item)}
                        className="px-3.5 py-2 rounded-xl bg-[#a33900] text-white text-xs font-bold hover:bg-[#cc4900] transition-colors flex items-center gap-1.5 shadow-2xs active:scale-95"
                      >
                        <span className="material-symbols-outlined text-sm">add_shopping_cart</span>
                        <span>+ Keranjang</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* ========================================================================= */}
          {/* DAFTAR PROFIL MITRA TOKO PILIHAN DI BAWAH SEMUA MENU */}
          {/* ========================================================================= */}
          <div className="mt-10 pt-6 border-t border-[#dee8ff]">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#111c2d]">
                  🏪 Mitra Resto & Dapur Pilihan di Sekitar Anda
                </h3>
                <p className="text-xs text-[#5a4138]">
                  Klik pada nama atau kartu resto mitra untuk melihat katalog khusus seluruh menu toko tersebut.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {daftarTokoAktif.map((store) => (
                <div
                  key={store.id}
                  onClick={() => onOpenStoreProfile && onOpenStoreProfile(store.name)}
                  className="rounded-2xl bg-white p-3.5 border border-[#dee8ff] hover:border-[#cc4900] shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={store.logoUrl}
                      alt={store.name}
                      className="w-12 h-12 rounded-xl object-cover border border-[#dee8ff]"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src =
                          'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=300&q=80';
                      }}
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-bold text-[#111c2d] truncate group-hover:text-[#cc4900] transition-colors">
                        {store.name}
                      </span>
                      <span className="text-[10px] text-[#5a4138] truncate">{store.cuisineType}</span>
                      <div className="flex items-center gap-1 text-[10px] text-[#825100] font-bold mt-0.5">
                        <span className="material-symbols-outlined text-xs">star</span>
                        <span>{store.rating} ({store.reviewCount})</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-[#f0f3ff] flex items-center justify-between text-[10px] text-[#5a4138]">
                    <span>📍 {store.distance}</span>
                    <span className="text-[#a33900] font-bold group-hover:underline">Buka Profil Toko →</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </>
  )}

  {/* Boundary: Halaman Detail Menu sesuai Robustness & Sequence Diagram */}
  <HalamanDetailMenu
    isOpen={menuDetailTerpilih !== null}
    menu={menuDetailTerpilih}
    onClose={() => setMenuDetailTerpilih(null)}
    onAddToCart={(menu, qty, notes, alreadySyncedToDb) => {
      tambahMenuKeKeranjang(menu, qty, notes, alreadySyncedToDb);
      setMenuDetailTerpilih(null);
    }}
    isStoreOpen={isStoreOpen}
    showToast={showToast}
    buyerId={buyerId}
    cartQtyForMenu={
      menuDetailTerpilih
        ? cart.find((c) => c.menuId === menuDetailTerpilih.id || c.name === menuDetailTerpilih.name)?.qty || 0
        : 0
    }
    activeCartRestaurant={cart.length > 0 ? cart[0].restaurant : undefined}
  />
</div>
  );
};

// Ekspor kompatibilitas
export const CatalogCheckoutView = HalamanCheckout;
export const TampilanKatalogKasir = HalamanCheckout;
export default HalamanCheckout;
