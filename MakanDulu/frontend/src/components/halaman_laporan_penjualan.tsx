import React, { useEffect, useMemo, useState } from 'react';
import { getLaporanPenjualan } from '../services/apiClient';
import type {
  LaporanPenjualanData,
  PeriodeLaporanPenjualan,
} from '../services/apiClient';

interface HalamanLaporanPenjualanProps {
  onBackToDashboard: () => void;
}

const pilihanPeriode: PeriodeLaporanPenjualan[] = ['harian', 'mingguan', 'bulanan'];
const formatRupiah = (nilai: number) => `Rp ${nilai.toLocaleString('id-ID')}`;

const HalamanLaporanPenjualan: React.FC<HalamanLaporanPenjualanProps> = ({
  onBackToDashboard,
}) => {
  const [period, setPeriod] = useState<PeriodeLaporanPenjualan>('harian');
  const [laporan, setLaporan] = useState<LaporanPenjualanData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [requestNumber, setRequestNumber] = useState(0);

  useEffect(() => {
    let isCurrentRequest = true;
    setIsLoading(true);
    setErrorMessage('');
    setLaporan(null);

    getLaporanPenjualan(period)
      .then((data) => {
        if (isCurrentRequest) setLaporan(data);
      })
      .catch((error: unknown) => {
        if (!isCurrentRequest) return;
        setErrorMessage(
          error instanceof Error ? error.message : 'Laporan penjualan gagal dimuat.'
        );
      })
      .finally(() => {
        if (isCurrentRequest) setIsLoading(false);
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [period, requestNumber]);

  const chartPoints = useMemo(() => {
    if (!laporan?.trenPenjualan.length) return [];
    const maxRevenue = Math.max(
      1,
      ...laporan.trenPenjualan.map((point) => point.totalPendapatan)
    );
    return laporan.trenPenjualan.map((point, index) => {
      const x =
        laporan.trenPenjualan.length === 1
          ? 400
          : 32 + (index * 736) / (laporan.trenPenjualan.length - 1);
      const y = 206 - (point.totalPendapatan / maxRevenue) * 160;
      return { ...point, x, y };
    });
  }, [laporan]);

  return (
    <div className="w-full max-w-5xl mx-auto space-y-6">
      <div className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToDashboard}
            aria-label="Kembali ke dashboard"
            className="p-2 rounded-xl text-[#5a4138] hover:bg-[#f0f3ff]"
          >
            <span className="material-symbols-outlined text-xl">arrow_back</span>
          </button>
          <div>
            <h1 className="text-xl font-black text-[#111c2d]">Laporan Penjualan & Omzet</h1>
            <p className="text-xs text-[#5a4138]">
              Ringkasan pesanan selesai dan performa menu toko Anda
            </p>
          </div>
        </div>

        <div
          className="inline-flex p-1 bg-[#f0f3ff] rounded-xl border border-[#dee8ff]"
          aria-label="Pilih periode laporan"
        >
          {pilihanPeriode.map((pilihan) => (
            <button
              key={pilihan}
              type="button"
              onClick={() => setPeriod(pilihan)}
              aria-pressed={period === pilihan}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-all ${
                period === pilihan
                  ? 'bg-[#825100] text-white shadow-2xs'
                  : 'text-[#5a4138] hover:text-[#111c2d]'
              }`}
            >
              {pilihan}
            </button>
          ))}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-red-800">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setRequestNumber((number) => number + 1)}
            className="rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <section className="bg-gradient-to-r from-[#e7fff4] to-white rounded-3xl p-6 border border-[#9fe8c5] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-2xl text-[#006c49]">account_balance_wallet</span>
          <div>
            <h2 className="text-xs font-bold text-[#004d33] uppercase tracking-wider">
              Saldo Dompet Internal
            </h2>
            <p className="mt-1 text-[11px] text-[#356454]">
              Dana pembayaran pesanan selesai tersimpan di saldo akun penjual. Fitur penarikan belum tersedia.
            </p>
          </div>
        </div>
        <span className="text-2xl sm:text-3xl font-black text-[#006c49]">
          {isLoading ? 'Memuat...' : errorMessage ? '—' : formatRupiah(laporan?.saldoDompet || 0)}
        </span>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Total Pendapatan
          </span>
          <span className="text-2xl sm:text-3xl font-black text-[#006c49]">
            {isLoading ? 'Memuat...' : errorMessage ? '—' : formatRupiah(laporan?.totalPendapatan || 0)}
          </span>
          <span className="text-[11px] text-[#5a4138] block">Dari pesanan berstatus selesai</span>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Jumlah Pesanan
          </span>
          <span className="text-2xl sm:text-3xl font-black text-[#825100]">
            {isLoading
              ? 'Memuat...'
              : errorMessage
                ? '—'
                : (laporan?.jumlahPesanan || 0).toLocaleString('id-ID')}
          </span>
          <span className="text-[11px] text-[#5a4138] block">Pesanan selesai pada periode ini</span>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm space-y-2">
          <span className="text-[11px] font-bold text-[#5a4138] uppercase tracking-wider block">
            Menu Terjual
          </span>
          <span className="text-2xl sm:text-3xl font-black text-[#111c2d]">
            {isLoading
              ? 'Memuat...'
              : errorMessage
                ? '—'
                : (laporan?.totalMenuTerjual || 0).toLocaleString('id-ID')}
          </span>
          <span className="text-[11px] text-[#5a4138] block">Porsi dari pesanan selesai</span>
        </div>
      </div>

      <section className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <div>
            <h2 className="text-sm font-black text-[#111c2d]">Tren Penjualan</h2>
            <p className="text-xs text-[#5a4138]">Pendapatan dari pesanan selesai per periode</p>
          </div>
          <span className="text-xs font-bold text-[#006c49]">Periode: {period}</span>
        </div>

        {isLoading ? (
          <div className="h-56 flex items-center justify-center text-sm text-[#5a4138]">
            Memuat tren penjualan…
          </div>
        ) : chartPoints.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-sm text-[#5a4138]">
            Belum ada data penjualan pada periode ini.
          </div>
        ) : (
          <div>
            <svg
              viewBox="0 0 800 240"
              role="img"
              aria-label="Grafik tren pendapatan penjualan"
              className="w-full h-56 overflow-visible"
            >
              <line x1="30" y1="206" x2="770" y2="206" stroke="#dee8ff" strokeWidth="2" />
              <line x1="30" y1="46" x2="770" y2="46" stroke="#f0f3ff" strokeWidth="1" />
              {chartPoints.length > 1 && (
                <polyline
                  points={chartPoints.map(({ x, y }) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke="#006c49"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {chartPoints.map((point) => (
                <circle
                  key={point.label}
                  cx={point.x}
                  cy={point.y}
                  r="6"
                  fill="#006c49"
                  stroke="white"
                  strokeWidth="3"
                >
                  <title>
                    {point.label}: {formatRupiah(point.totalPendapatan)} (
                    {point.jumlahPesanan} pesanan)
                  </title>
                </circle>
              ))}
            </svg>
            <div className="flex justify-between text-[11px] text-[#5a4138]">
              <span>{chartPoints[0].label}</span>
              <span>{chartPoints[chartPoints.length - 1].label}</span>
            </div>
          </div>
        )}
      </section>

      <section className="bg-white rounded-3xl p-6 border border-[#dee8ff] shadow-sm space-y-4">
        <h2 className="text-sm font-black text-[#111c2d] border-b border-[#f0f3ff] pb-3">
          Menu Terlaris ({period})
        </h2>

        {isLoading ? (
          <p className="py-6 text-center text-sm text-[#5a4138]">Memuat daftar menu…</p>
        ) : laporan?.menuTerlaris.length ? (
          <div className="divide-y divide-[#f0f3ff]">
            {laporan.menuTerlaris.map((menu, index) => (
              <div
                key={menu.idMenu}
                className="py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 shrink-0 rounded-full bg-[#f0f3ff] text-[#825100] font-black flex items-center justify-center">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <span className="font-extrabold text-[#111c2d] block truncate">
                      {menu.namaMenu}
                    </span>
                    <span className="text-[11px] text-[#5a4138]">
                      {menu.jumlahTerjual.toLocaleString('id-ID')} porsi terjual
                    </span>
                  </div>
                </div>
                <span className="font-black text-[#006c49] whitespace-nowrap">
                  {formatRupiah(menu.pendapatan)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-[#5a4138]">
            Belum ada pesanan selesai pada periode ini. Menu terlaris akan tampil setelah ada penjualan.
          </p>
        )}
      </section>
    </div>
  );
};

export { HalamanLaporanPenjualan };
export default HalamanLaporanPenjualan;
