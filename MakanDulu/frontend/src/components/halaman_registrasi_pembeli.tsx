import React, { useState } from 'react';
import { UserProfile } from '../types';
import { registerPembeli, mulaiSesi } from '../services/apiClient';

interface HalamanRegistrasiPembeliProps {
  onSuccess: (profile: UserProfile) => void;
  onNavigateToLogin: () => void;
  showToast: (title: string, message: string, isError?: boolean) => void;
  embedded?: boolean;
}

const HalamanRegistrasiPembeli: React.FC<HalamanRegistrasiPembeliProps> = ({
  onSuccess,
  onNavigateToLogin,
  showToast,
  embedded = false,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast('Nama Wajib Diisi', 'Masukkan nama lengkap Anda.', true);
      return;
    }
    if (!email.trim()) {
      showToast('Email Wajib Diisi', 'Masukkan alamat email Anda.', true);
      return;
    }
    if (!email.includes('@') || !email.includes('.')) {
      showToast('Format Email Salah', 'Masukkan alamat email yang valid.', true);
      return;
    }
    if (!phone.trim()) {
      showToast('Nomor HP Wajib Diisi', 'Masukkan nomor WhatsApp atau HP Anda.', true);
      return;
    }
    if (!password.trim()) {
      showToast('Password Wajib Diisi', 'Masukkan kata sandi akun Anda.', true);
      return;
    }
    if (password.length < 8) {
      showToast('Password Terlalu Pendek', 'Kata sandi minimal 8 karakter.', true);
      return;
    }
    if (!address.trim()) {
      showToast('Alamat Wajib Diisi', 'Masukkan alamat pengantaran utama Anda.', true);
      return;
    }

    setIsLoading(true);
    try {
      const data = await registerPembeli({
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
        address: address.trim(),
      });
      const newProfile = mulaiSesi(data, 'Pembeli');
      showToast('Registrasi Berhasil!', `Selamat datang, ${name}.`);
      onSuccess(newProfile);
    } catch (error) {
      showToast('Registrasi Gagal', error instanceof Error ? error.message : 'Tidak dapat terhubung ke backend.', true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={embedded ? 'w-full' : 'w-full max-w-xl mx-auto bg-white rounded-3xl p-6 sm:p-8 border border-[#dee8ff] shadow-xl'}>
      {!embedded && <div className="flex items-center gap-3 mb-6 pb-4 border-b border-[#f0f3ff]">
        <div className="w-12 h-12 rounded-2xl bg-[#ffdbce] text-[#a33900] flex items-center justify-center font-bold">
          <span className="material-symbols-outlined text-2xl">person_add</span>
        </div>
        <div>
          <h2 className="text-xl font-extrabold text-[#111c2d]">Registrasi Pembeli</h2>
          <p className="text-xs text-[#5a4138]">Buat akun baru untuk mulai memesan makanan favorit Anda</p>
        </div>
      </div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="daftar-pembeli-nama" className="block text-xs font-bold text-[#111c2d] mb-1.5">Nama Lengkap</label>
          <input id="daftar-pembeli-nama"
            type="text"
            required
            placeholder="misal: Siti Rahmawati"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#cc4900]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="daftar-pembeli-email" className="block text-xs font-bold text-[#111c2d] mb-1.5">Email</label>
            <input id="daftar-pembeli-email"
              type="email"
              required
              placeholder="nama@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#cc4900]"
            />
          </div>
          <div>
            <label htmlFor="daftar-pembeli-telepon" className="block text-xs font-bold text-[#111c2d] mb-1.5">Nomor WhatsApp / HP</label>
            <input id="daftar-pembeli-telepon"
              type="tel"
              required
              placeholder="0812-xxxx-xxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#cc4900]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="daftar-pembeli-alamat" className="block text-xs font-bold text-[#111c2d] mb-1.5">Alamat Pengantaran Utama</label>
          <input id="daftar-pembeli-alamat"
            type="text"
            placeholder="Jl. Sudirman No. 42 (Gedung B Lt. 3), Jakarta Selatan"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-4 py-2.5 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#cc4900]"
          />
        </div>

        <div>
          <label htmlFor="daftar-pembeli-sandi" className="block text-xs font-bold text-[#111c2d] mb-1.5">Kata Sandi *</label>
          <div className="relative flex items-center">
            <input id="daftar-pembeli-sandi"
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="Minimal 8 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 pr-11 bg-[#f9f9ff] text-xs sm:text-sm rounded-xl border border-[#dee8ff] focus:outline-none focus:ring-2 focus:ring-[#cc4900]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a4138] hover:text-[#111c2d] flex items-center justify-center p-0.5 focus:outline-none"
              aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
            >
              <span className="material-symbols-outlined text-lg leading-none">{showPassword ? 'visibility_off' : 'visibility'}</span>
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full mt-4 py-3.5 px-6 rounded-2xl bg-[#a33900] hover:bg-[#cc4900] text-white font-bold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2"
        >
          {isLoading ? (
            <span className="material-symbols-outlined animate-spin text-base">progress_activity</span>
          ) : (
            <span className="material-symbols-outlined text-base">how_to_reg</span>
          )}
          <span>{isLoading ? 'Mendaftarkan Akun...' : 'Daftar Sebagai Pembeli'}</span>
        </button>

        <p className="text-center text-xs text-[#5a4138] pt-3">
          Sudah memiliki akun?{' '}
          <button
            type="button"
            onClick={onNavigateToLogin}
            className="text-[#a33900] font-bold hover:underline"
          >
            Masuk Di Sini
          </button>
        </p>
      </form>
    </div>
  );
};

export default HalamanRegistrasiPembeli;
