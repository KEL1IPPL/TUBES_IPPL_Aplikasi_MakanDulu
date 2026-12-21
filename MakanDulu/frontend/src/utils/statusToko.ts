import { useEffect, useState } from 'react';
import apiClient from '../services/apiClient';
import type { CartItem, MenuItem } from '../types';

export type StatusPerToko = Record<number, boolean>;

// Satu daftar status untuk katalog, profil, keranjang, dan dashboard penjual.
export function useStatusToko(aktif: boolean) {
  const [statusPerToko, setStatusPerToko] = useState<StatusPerToko>({});
  const [sedangMenyimpan, setSedangMenyimpan] = useState(false);

  useEffect(() => {
    if (!aktif) {
      setStatusPerToko({});
      return;
    }
    if (sedangMenyimpan) return;

    let berhenti = false;
    let sedangMemuat = false;
    async function muatStatus() {
      if (sedangMemuat || document.hidden) return;
      sedangMemuat = true;
      try {
        const hasil = await apiClient.getStatusToko();
        const terbaru: StatusPerToko = {};
        for (const toko of hasil.data) {
          terbaru[toko.idPenjual] = toko.statusToko;
        }
        if (!berhenti) setStatusPerToko(terbaru);
      } catch (error) {
        console.warn('Gagal memuat status toko.', error);
      } finally {
        sedangMemuat = false;
      }
    }

    muatStatus();
    const timer = setInterval(muatStatus, 10000);
    document.addEventListener('visibilitychange', muatStatus);
    return () => {
      berhenti = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', muatStatus);
    };
  }, [aktif, sedangMenyimpan]);

  async function ubahStatus(buka: boolean) {
    setSedangMenyimpan(true);
    try {
      const hasil = await apiClient.ubahStatusToko(buka);
      const { idPenjual, statusToko } = hasil.data;
      setStatusPerToko((lama) => ({ ...lama, [idPenjual]: statusToko }));
      return hasil.message;
    } finally {
      setSedangMenyimpan(false);
    }
  }

  return { statusPerToko, sedangMenyimpan, ubahStatus };
}

// Saat toko dibuka kembali, menu yang nonaktif atau habis tetap tidak bisa dipesan.
export function ketersediaanMenu(menu: MenuItem | CartItem, statusPerToko: StatusPerToko) {
  const statusToko = statusPerToko[Number(menu.idPenjual)] ?? menu.statusToko;
  const aktif = menu.statusAktif ?? menu.isAvailable;
  const isAvailable = statusToko === true && aktif === true && (menu.stok ?? 0) > 0;
  return { statusToko, isAvailable };
}
