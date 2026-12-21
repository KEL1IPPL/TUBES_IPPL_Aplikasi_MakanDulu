import React from 'react';
import { MenuItem } from '../types';
import { SearchKatalogResponse } from '../services/apiClient';

interface HalamanHasilPencarianProps {
  searchQuery: string;
  onResetSearch: () => void;
  isSearching: boolean;
  searchResult: SearchKatalogResponse | null;
  onSelectMenu: (menu: MenuItem) => void;
  onAddToCart?: (menu: MenuItem) => void;
  onOpenStoreProfile?: (idPenjual: number) => void;
}

export const HalamanHasilPencarian: React.FC<HalamanHasilPencarianProps> = ({
  searchQuery,
  onResetSearch,
  isSearching,
  searchResult,
  onSelectMenu,
  onAddToCart,
  onOpenStoreProfile,
}) => {
  return (
    <div className="w-full flex flex-col gap-6">
      {/* Loading State */}
      {isSearching && (
        <div className="w-full bg-white rounded-3xl p-12 text-center border border-[#dee8ff]">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-[#cc4900] border-t-transparent mb-3" />
          <p className="text-xs text-[#5a4138] font-bold">
            Mencari menu dan restoran...
          </p>
        </div>
      )}

      {/* Alternative Flow #1: Hasil Ditemukan */}
      {!isSearching && searchResult && searchResult.data.length > 0 && (
        <div className="space-y-6">
          <div className="w-full bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 border-b border-[#f0f3ff] mb-6 gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#006c49] text-2xl">check_circle</span>
                  <h2 className="text-base font-extrabold text-[#111c2d]">
                    Ditemukan {searchResult.totalHasil ?? searchResult.data.length} Menu
                  </h2>
                </div>
                <p className="text-xs text-[#5a4138]">
                  {searchResult.isFuzzyMatch
                    ? 'Menampilkan menu yang paling mendekati kata kunci Anda, diurutkan dari yang paling relevan untuk '
                    : 'Hasil pencarian untuk '}
                  <span className="font-bold text-[#cc4900]">"{searchQuery}"</span>
                </p>
              </div>

              <button
                type="button"
                onClick={onResetSearch}
                className="text-xs font-bold text-[#cc4900] hover:underline"
              >
                Kembali ke Katalog
              </button>
            </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {searchResult.data.map((menu) => (
              <div
                key={menu.id}
                onClick={() => {
                  if (menu.isAvailable) onSelectMenu(menu);
                }}
                className={`group rounded-2xl p-4 border transition-all shadow-2xs flex flex-col justify-between ${
                  menu.isAvailable
                    ? 'bg-[#f9f9ff] hover:bg-white border-[#dee8ff] hover:border-[#cc4900] hover:shadow-md cursor-pointer'
                    : 'bg-[#f4f4f6] border-[#d8d8de] opacity-60 grayscale cursor-not-allowed'
                }`}
              >
                <div className="relative w-full h-44 rounded-xl overflow-hidden mb-3 bg-[#dee8ff]">
                  <img
                    src={menu.imageUrl}
                    alt={menu.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';
                    }}
                  />
                  {!menu.isAvailable ? (
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-2xs flex items-center justify-center">
                      <span className="px-3 py-1 rounded-xl bg-[#ba1a1a] text-white text-xs font-black uppercase tracking-wider shadow-sm">
                        {menu.statusToko ? 'Stok Habis' : 'Toko Tutup'}
                      </span>
                    </div>
                  ) : (
                    <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-black/60 text-white text-[10px] font-bold backdrop-blur-xs">
                      ★ {menu.rating}
                    </span>
                  )}
                  {menu.isAvailable && menu.stok !== undefined && (
                    <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-white text-[10px] font-bold">
                      Sisa {menu.stok} porsi
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-black text-[#cc4900] uppercase tracking-wider block">
                    🏪 {menu.restaurant}
                  </span>
                  <h3 className="text-sm font-extrabold text-[#111c2d] line-clamp-1 group-hover:text-[#cc4900] transition-colors">
                    {menu.name}
                  </h3>
                  <p className="text-xs text-[#5a4138] line-clamp-2 leading-relaxed">
                    {menu.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#dee8ff]/70 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-black text-[#cc4900] block">
                      Rp {menu.price.toLocaleString('id-ID')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMenu(menu);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#f0f3ff] hover:bg-[#dee8ff] text-[#cc4900] text-xs font-bold transition-all"
                    >
                      Detail
                    </button>
                    {!menu.isAvailable ? (
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="px-3 py-1.5 rounded-xl bg-[#e0e0e0] text-[#757575] text-xs font-bold cursor-not-allowed opacity-80"
                      >
                        {menu.statusToko ? 'Stok Habis' : 'Toko Tutup'}
                      </button>
                    ) : onAddToCart ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToCart(menu);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#cc4900] hover:bg-[#a33900] text-white text-xs font-bold transition-all shadow-xs active:scale-95"
                      >
                        + Keranjang
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
          </div>
        </div>
      )}
      {!isSearching && !searchResult && (
        <p role="alert">Pencarian gagal. Silakan coba lagi.</p>
      )}
      {!isSearching && searchResult && !searchResult.data.length && (
        <p className="text-sm text-[#5a4138]">Tidak ada menu yang cocok dengan "{searchQuery}".</p>
      )}
      {!isSearching && searchResult?.restoranCocok && searchResult.restoranCocok.length > 0 && (
          <div className="w-full bg-white rounded-3xl p-5 border border-[#dee8ff] shadow-xs">
            <div className="flex items-center gap-2 mb-3">
              <span className="material-symbols-outlined text-[#a33900] text-lg">storefront</span>
              <h3 className="text-sm font-extrabold text-[#111c2d]">
                Restoran yang Cocok ({searchResult.restoranCocok.length})
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {searchResult.restoranCocok.map((store) => (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => onOpenStoreProfile && onOpenStoreProfile(store.idPenjual)}
                  className="p-3 rounded-2xl bg-[#f9f9ff] hover:bg-[#ffdbce]/25 border border-[#dee8ff] hover:border-[#cc4900] transition-all flex items-center gap-3 text-left"
                >
                  <img
                    src={store.logoUrl}
                    alt={store.name}
                    className="w-11 h-11 rounded-xl object-cover border border-[#dee8ff]"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-extrabold text-[#111c2d] block truncate">{store.name}{!store.statusToko && ' • Toko Tutup'}</span>
                    <span className="text-[11px] text-[#5a4138] block truncate">{store.address || store.cuisineType}</span>
                  </div>
                  <span className="text-xs font-bold text-[#a33900]">Lihat →</span>
                </button>
              ))}
            </div>
          </div>
      )}
    </div>
  );
};

export default HalamanHasilPencarian;
