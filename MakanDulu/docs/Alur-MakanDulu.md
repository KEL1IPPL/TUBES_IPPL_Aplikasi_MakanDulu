# Dari input ke database di MakanDulu

Panduan membaca kode untuk demo pembeli dan penjual. Contoh angka dan ID di sini adalah simulasi. Semua alamat API dihitung dari alamat aplikasi. Potongan kode disingkat agar aliran nilainya mudah diikuti.

## 1. Peta sistem

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant R as React
    participant A as apiClient.ts
    participant E as Express dan router
    participant C as Controller
    participant S as Service
    participant D as MySQL
    U->>R: Isi kolom atau pilih berkas
    R->>R: onChange memperbarui state
    U->>R: Klik Simpan
    R->>A: Kirim nilai yang diperlukan
    A->>E: HTTP dengan JSON atau FormData
    E->>E: Cocokkan rute dan jalankan middleware
    E->>C: Teruskan req dan res
    opt Aturan bersama atau integrasi
        C->>S: Misalnya validasi voucher
        S->>D: Baca syarat voucher
        D-->>S: Hasil query
        S-->>C: Nilai diskon atau alasan penolakan
    end
    C->>D: Baca atau simpan data sesuai operasi
    D-->>C: Hasil query
    C-->>A: Status HTTP dan JSON
    A-->>R: Data atau ApiError
    R-->>U: Tampilan baru atau pesan kesalahan
```

| Bagian | Peran dalam proyek |
|---|---|
| [App.tsx](../frontend/src/App.tsx) | Memilih halaman berdasarkan tahap aplikasi, peran dan tab. Menyimpan state bersama seperti profil, alamat dan keranjang. |
| `components` dan `views` | Menampilkan formulir. `useState` menyimpan nilai saat ini, `onChange` menangkap perubahan, `onSubmit` atau `onClick` memulai tindakan. `useEffect` juga dapat memulai proses otomatis seperti OCR. |
| API | Kesepakatan antara client dan server tentang metode HTTP, alamat, input, hasil dan status. Contohnya `POST /api/voucher/validate`. |
| [apiClient.ts](../frontend/src/services/apiClient.ts) | Kode browser yang memanggil API dengan `fetch`. Menyiapkan header, token dan data, membaca respons dengan `safeParseJson`, lalu meneruskan data atau melempar `ApiError`. Tipe TypeScript membantu saat pengembangan. Backend tetap memvalidasi permintaan yang masuk. |
| [vite.config.ts](../frontend/vite.config.ts) | Saat pengembangan, proxy Vite meneruskan `/api` dan `/uploads` ke `http://127.0.0.1:3001`. |
| [index.js](../backend/src/index.js) | Menyiapkan Express, CORS, pembaca JSON, folder statis, kelompok route, penanganan error dan server. |
| [routes](../backend/src/routes) | Memilih fungsi dari gabungan metode dan alamat. `app.use('/api/voucher', voucherRoutes)` ditambah `router.put('/:id', ...)` menghasilkan `PUT /api/voucher/7` untuk voucher 7. |
| [middleware](../backend/src/middleware) | Berjalan sebelum controller. `autentikasiJWT` memeriksa token dan mengisi `req.user`. Multer memisahkan bagian teks dan berkas. Middleware dapat menghentikan permintaan atau meneruskannya dengan `next()`. Rute berbeda bisa punya aturan berbeda. |
| [validation](../backend/src/validation) | Memeriksa bentuk input, misalnya `validateSellerRegistration`. Sebagian pemeriksaan lain ada langsung di controller dan service. |
| [controller](../backend/src/controller) | Membaca permintaan, memeriksa hak akses dan data, menjalankan query atau memanggil service, lalu menjawab melalui `res.status(...).json(...)`. |
| [services](../backend/src/services) | Menampung logika yang digunakan bersama atau integrasi seperti voucher, stok, Midtrans, email dan notifikasi. Sejumlah controller juga mengakses database langsung. |
| [db.js](../backend/src/config/db.js) | Membuat pool koneksi MySQL. `db.execute(sql, nilai)` mengikat parameter ke tanda `?`. Untuk transaksi, beberapa operasi memakai koneksi yang sama sampai `commit` atau `rollback`. |
| [utils](../frontend/src/utils) | `penyimpananLokal.ts` menyimpan dan membaca state browser. `pembayaranMidtrans.ts` mengatur pembuatan pesanan dan langkah pembayaran dari sisi browser. |

## 2. Telusuri satu input dari HalamanCheckout.tsx

Di [HalamanCheckout.tsx](../frontend/src/views/HalamanCheckout.tsx) pembeli melihat katalog, mencari menu dan membuka keranjang mini. [KeranjangPembeli.tsx](../frontend/src/views/KeranjangPembeli.tsx) menangani checkout lengkap. Cari nama fungsi dengan Ctrl+F agar tetap mudah ditemukan ketika nomor baris berubah.

### Mencari menu

1. Ketika pembeli mengetik, `onChange={(e) => ubahPencarian(e.target.value)}` menyalin teks dari elemen HTML ke state. Perubahan state ini sendiri belum menulis ke database.
2. Setelah jeda mengetik 350 ms atau saat menekan Enter atau tombol Cari, halaman memanggil `apiClient.searchKatalog(query.trim(), 'all', buyerId)`. Client menyusun query dengan `URLSearchParams`, misalnya `GET /api/katalog/search?q=ayam`.
3. Express mengenali awalan `/api/katalog`. [katalog_routes.js](../backend/src/routes/katalog_routes.js) memasangkan `GET /search` dengan `searchKatalog` di [katalog_controller.js](../backend/src/controller/katalog_controller.js).
4. Controller membaca `req.query.q` dan `req.query.kategori`, mencari data yang relevan dan mengembalikan JSON. Halaman memanggil `setHasilPencarian(hasil)`. Pemeriksaan `searchRequestIdRef` mencegah respons lama menimpa hasil pencarian terbaru.
5. Menu diurutkan berdasarkan kecocokan nama, kategori, rasa dan deskripsi. Pencocokan salah ketik dipakai jika tidak ada menu yang cocok langsung. Restoran yang namanya cocok atau yang menjual menu hasil pencarian muncul di bawah daftar menu.

### Menambah menu dan mengubah jumlah

```ts
// HalamanCheckout.tsx
await apiClient.masukanItemKeKeranjang(menu.id, qty, buyerId);

// apiClient.ts, sesudah ID seperti menu-17 dinormalisasi menjadi 17
const response = await fetch('/api/katalog/keranjang', {
  method: 'POST',
  headers,
  body: JSON.stringify({ idMenu: numericId, jumlah, idPembeli }),
});
```

Jika pembeli memilih dua porsi menu 17, `idMenu` bernilai 17 dan `jumlah` bernilai 2. `express.json()` mengubah JSON menjadi objek pada `req.body`. Fungsi `masukanItemKeKeranjang` di controller katalog mencari menu dan keranjang, membuat baris `Keranjang` jika perlu, lalu menambah atau memperbarui `ItemKeranjang`. React memperbarui daftar dengan `setCart`.

Tombol tambah dan kurang di keranjang memakai jalur berbeda. `updateItemKeranjangByMenu` mengirim `PATCH /api/keranjang/menu/17` ke [keranjang_routes.js](../backend/src/routes/keranjang_routes.js) dan [keranjang_controller.js](../backend/src/controller/keranjang_controller.js). Fungsi `updateJumlahItemKeranjang` membaca `req.params.idMenu` dan `req.body.jumlah`. Nilai 0 menghapus item. Jumlah yang dikirim adalah jumlah akhir.

| Sumber nilai di Express | Contoh |
|---|---|
| `req.query` | `?q=ayam` menghasilkan `req.query.q` |
| `req.params` | Pada pola `/menu/:idMenu`, alamat `/menu/17` memberikan string `'17'` |
| `req.body` | Kolom JSON atau teks formulir, misalnya jumlah, catatan dan kode voucher |
| `req.user` | ID dan peran yang diperoleh middleware dari JWT pada rute terautentikasi |
| `req.file` atau `req.files` | Satu foto bukti atau beberapa berkas legalitas yang diproses Multer |

## 3. Input akun pembeli dan penjual

Rute akun masuk lewat [autentikasiperan.js](../backend/src/routes/autentikasiperan.js). Nama controller di tabel mengacu pada folder `backend/src/controller`.

| Tindakan dan input | API dan pengolahan |
|---|---|
| Pilih Pembeli atau Penjual | `App.tsx` mengubah peran dan tahap ke `auth`. Pemilihan kartu berlangsung lokal. |
| Daftar pembeli di `halaman_registrasi_pembeli.tsx` | `registerPembeli` mengirim `name, email, password, phone, address` ke `POST /api/auth/register/pembeli`. `registrasi_pembeli_controller.js` memvalidasi, memeriksa kontak, melakukan hash password dan menulis `Pembeli` serta `Role`. |
| Daftar penjual di `halaman_registrasi_penjual.tsx` | `registerPenjual` mengirim `ownerName, storeName, email, password, phone, storeAddress, nib, ktp, npwp` dan tiga berkas ke `POST /api/auth/register/penjual`. `registrasi_penjual_controller.js` memeriksa berkas, kontak dan nomor legalitas, melakukan hash password dengan bcrypt, lalu menulis `Penjual` dan `Role`. |
| Login kedua peran | `POST /api/auth/login` membawa `email, password, role`. `login_controller.js` mencari akun sesuai peran, memeriksa password dan membuat JWT berisi ID dan peran. Browser menyimpan token dengan kunci `makandulu_token`. Saat aplikasi dibuka kembali, `GET /api/auth/me` mengambil profil. |
| Lupa password | Di bawah `/api/auth/password-reset`, POST `/request` dan `/resend` memakai email dan peran. `/verify` menerima `kodeOtp`. `/reset` memakai `resetToken` dan `newPassword`. [Controller reset](../backend/src/controller/reset_password_controller.js) menyimpan permintaan sementara dalam Map dan memakai [mailtrap.js](../backend/src/services/mailtrap.js) untuk mengirim OTP lewat Nodemailer. Restart proses menghilangkan data sementara tersebut. |
| Preferensi | `PUT /api/halaman-preferensi-makanan` membawa `tastes, categories, dietary`. `preferensi_makanan_controller.js` memeriksa daftar teks lalu membuat atau memperbarui `PreferensiMakanan`. |
| Alamat tujuan | `ModalAlamat.tsx` mengumpulkan label, jalan, detail dan catatan. `onSave` memperbarui state App dan penyimpanan lokal. Checkout menggabungkan jalan dan detail ke `alamatPengantaran`. Catatan pesanan berasal dari kolom catatan checkout sendiri. |
| Logout | `ModalProfil.tsx` membuka konfirmasi. Pilihan **Tidak** hanya menutup dialog. Pilihan **Iya** memanggil `tanganiKeluarKeLanding`, menghapus token lokal dan menampilkan pilihan peran. |

## 4. Mengapa gambar bisa tampil dari sebuah string?

Browser bisa membaca beberapa bentuk nilai pada `<img src={menu.imageUrl} />`. Lihat awal string untuk mengetahui asal gambarnya.

| Bentuk | Isi dan masa berlaku |
|---|---|
| `data:image/jpeg;base64,...` | String memuat tipe gambar dan isi berkas yang disandikan menjadi teks. Browser mendekode isinya langsung. |
| `/uploads/menu/menu-123.jpg` | Path relatif terhadap alamat server. Browser meminta file melalui HTTP. Path hanya berfungsi selama file tersedia di lokasi yang dilayani server. |
| `blob:...` | Referensi sementara ke berkas di browser untuk pratinjau, seperti pada formulir bukti pengantaran. |
| `https://...` | Alamat lengkap sebuah sumber gambar, misalnya gambar cadangan dari penyedia eksternal. |

### Foto menu yang dipakai formulir sekarang

Di [halaman_form_menu.tsx](../frontend/src/components/halaman_form_menu.tsx), pengguna memilih file. Setelah pengecekan ukuran, kode ini membaca isi file secara asinkron.

```tsx
const reader = new FileReader();
reader.onloadend = () => {
  setPreviewUrl(reader.result as string);
};
reader.readAsDataURL(file);
```

Saat pembacaan selesai, `previewUrl` berisi Data URL. Saat Simpan, formulir mengisi `fotoUrl` dari nilai itu dan mengirim JSON bersama `namaMenu, kategori, harga, deskripsi, rasaKarakter, modifier, stok, statusAktif`. Fungsi `apiClient.tambahMenu` mengirim `POST /api/menu`.

[pencarianMenu.js](../backend/src/routes/pencarianMenu.js) memanggil `tambahMenu` di [menu_controller.js](../backend/src/controller/menu_controller.js). Controller memeriksa data, mengambil identitas penjual dan menulis nilai gambar ke kolom `Menu.foto` dan `Menu.fotoUrl`. Hasil dikirim sebagai `imageUrl`. Browser lain bisa menampilkan gambar karena menerima isi gambarnya bersama data menu. Konsekuensinya, respons katalog dapat berukuran besar.

Edit memakai `PUT /api/menu/:idMenu`, perubahan ketersediaan dan stok memakai `PATCH /api/menu/:idMenu/stok`, dan hapus memakai `DELETE /api/menu/:idMenu`.

### Jalur file fisik

Proyek juga menyediakan `uploadFotoMenu(file)` yang mengirim `FormData` dengan nama bagian `fotoMenu` ke `POST /api/menu/upload-foto`. Multer memakai `diskStorage`, membuat nama unik dan menyimpan file di `backend/uploads/menu`. Controller mengembalikan `/uploads/menu/<nama-file>`. Form tambah menu di atas langsung menggunakan Data URL sehingga endpoint terpisah ini tidak perlu muncul di Network.

```js
app.use('/uploads', express.static(uploadDirectory));
```

Baris di `index.js` memetakan permintaan HTTP ke folder `UPLOAD_DIR` atau folder bawaan `backend/uploads`. Memindahkan database saja tidak ikut menyalin berkas fisik.

Untuk bukti pengantaran, `POST /api/form-bukti-pengantaran/:idPesanan/unggah` membawa `file` dan `catatanPengantaran`. [Controller bukti](../backend/src/controller/form_bukti_pengantaran_controller.js) memeriksa file dari memori, menulisnya dengan `fs.promises.writeFile` ke `uploads/bukti-pengantaran`, lalu mencatat `pathFile`, ukuran, MIME, catatan dan ID di `bukti_pengantaran` serta memperbarui status pesanan.

## 5. Bagaimana nomor pada foto terbaca?

OCR berarti *Optical Character Recognition*, pengenalan karakter pada gambar. Ada dua permintaan berbeda pada pendaftaran penjual.

1. **Pindai.** [halaman_registrasi_penjual.tsx](../frontend/src/components/halaman_registrasi_penjual.tsx) memiliki `useEffect` yang menunggu ketiga foto dipilih. `bacaDokumenLegalitas` membuat `FormData` dengan nama `ktpFile`, `npwpFile`, `nibFile`, lalu mengirim `POST /api/dokumen/baca/legalitas`.
2. **Baca gambar.** [pembaca_foto.js](../backend/src/routes/pembaca_foto.js) memakai Multer `memoryStorage()`. Contohnya, byte foto KTP tersedia di `req.files.ktpFile[0].buffer`. [pembaca_foto_controller.js](../backend/src/controller/pembaca_foto_controller.js) menjalankan pekerjaan pemindaian secara paralel dengan `Promise.all`.

```js
const { data } = await Tesseract.recognize(buffer, 'ind', {
  tessedit_ocr_engine_mode: 1,
});
return data.text || '';
```

3. **Ambil angka.** Model bahasa Indonesia menghasilkan teks mentah. `cleanDigitConfusion` membantu mengoreksi karakter yang mirip, misalnya O menjadi 0. `ekstrakNIK`, `ekstrakNPWP` dan `ekstrakNIB` memakai pola teks dan panjang angka. Kode mencari NIK 16 digit, NPWP 15 atau 16 digit dan NIB 13 digit.
4. **Isi formulir.** Respons `data.nik` masuk ke `setKtpNumber`, begitu pula NPWP dan NIB ke state masing-masing. Pengguna dapat memeriksa dan memperbaiki hasil. OCR hanya membaca teks. Keaslian dokumen belum terverifikasi oleh proses ini.
5. **Daftar.** Saat formulir dikirim, `registerPenjual` mengirim kembali berkas dan kolom yang sudah diperiksa. [uploadLegalitas.js](../backend/src/middleware/uploadLegalitas.js) memakai penyimpanan disk, nama acak dan batas 2 MB per foto. Query pendaftaran menyimpan nomor legalitas di tabel `Penjual`. Query itu tidak mencantumkan path ketiga foto.

**Catatan privasi untuk demo.** Gunakan gambar fiktif. Pada konfigurasi bawaan, `uploads/legalitas` berada di bawah folder statis `/uploads`. Siapa pun yang bisa menjangkau server dan mengetahui path berkas berpotensi membacanya. Sebelum memakai dokumen asli, pisahkan folder privat dari folder publik dan batasi akses melalui pemeriksaan izin.

## 6. Voucher dari penjual sampai pembeli

1. [Formulir penjual](../frontend/src/components/formulir_voucher_kelola.tsx) mengubah input `minSpend` menjadi angka `minimalBelanja`. Payload juga berisi `kodeVoucher, jenisDiskon, nilaiDiskon, kuota, tanggalBerakhir`.
2. [Halaman kelola](../frontend/src/components/halaman_kelola_voucher.tsx) memilih tambah atau edit. [Router voucher](../backend/src/routes/voucher_routes.js) meneruskan `POST /api/voucher` atau `PUT /api/voucher/:id` ke [controller voucher](../backend/src/controller/voucher_controller.js). Controller memeriksa peran, nilai, tanggal dan duplikasi kode, lalu menulis tabel `Voucher`. Tombol aktif memakai `PATCH /api/voucher/:id/status` dengan boolean `statusAktif`.
3. [ModalVoucher.tsx](../frontend/src/components/ModalVoucher.tsx) memuat `GET /api/pemesanan/vouchers`. Nilai database `minimalBelanja` dikirim sebagai `minSpend` di daftar. Jika kurang, kartu menunjukkan selisih belanja.
4. Memilih voucher atau memasukkan kode memanggil `POST /api/voucher/validate` dengan kode, ID bila tersedia dan item. [layanan_voucher.js](../backend/src/services/layanan_voucher.js) mengambil harga dari tabel Menu dan memeriksa toko, masa berlaku, status, kuota dan subtotal.
5. Saat checkout, `buatPesanan` memanggil pemeriksaan yang sama dengan `lock: true`. Voucher dikunci selama transaksi sebelum kuota dikurangi. Jika kurang, backend mengembalikan HTTP 422 dan `VOUCHER_MIN_SPEND`. Jika pembeli mengurangi jumlah di keranjang hingga di bawah batas, halaman melepas diskon.

Contoh untuk voucher 10% dengan minimal Rp30.000 dan ongkir serta layanan Rp12.000.

| Subtotal menu | Hasil | Total jika pesanan dilanjutkan |
|---|---|---|
| Rp25.000 | Kurang Rp5.000 | Rp37.000 tanpa voucher |
| Rp30.000 | Diskon Rp3.000 | Rp39.000 |
| Rp40.000 | Diskon Rp4.000 | Rp48.000 |

## 7. Pesanan, pembayaran dan pemantauan

- `handleSubmitCheckout` di `KeranjangPembeli.tsx` menyiapkan item, jumlah, alamat, catatan, metode pembayaran, kode dan ID voucher. [pembayaranMidtrans.ts](../frontend/src/utils/pembayaranMidtrans.ts) memanggil `buatPesanan` di client. `POST /api/pemesanan` diteruskan oleh [pemesanan_routes.js](../backend/src/routes/pemesanan_routes.js) setelah pemeriksaan JWT dan peran pembeli.
- [pemesanan_controller.js](../backend/src/controller/pemesanan_controller.js) memeriksa pembeli, alamat, toko dan stok, mengambil harga resmi dan menghitung subtotal, diskon serta total bayar. Transaksi mencakup `Pesanan`, `DetailPesanan` dan `Pembayaran`. Perubahan yang belum disahkan dapat dibatalkan dengan `rollback` jika pemeriksaan gagal.
- Untuk pembayaran online, [layanan_midtrans.js](../backend/src/services/layanan_midtrans.js) membuat transaksi Snap. COD mengikuti alur tunai. Untuk pembayaran online, hasil tampilan Snap saja belum cukup untuk mengesahkan pembayaran.
- Midtrans dapat mengirim notifikasi ke `POST /api/midtrans/webhook`. [sinkronisasi_pembayaran.js](../backend/src/services/sinkronisasi_pembayaran.js) memeriksa status ke Midtrans, mencocokkan `order_id` dengan `midtransOrderId`, memeriksa ID transaksi bila tersedia, nominal dan mata uang. Saat pembayaran baru terkonfirmasi settlement, pembayaran menjadi `settlement` dan pesanan masuk `diproses`.
- Dashboard membaca `GET /api/pesanan/penjual`. Aksi penjual memakai ID pesanan dengan akhiran `/konfirmasi`, `/tolak` atau `/siap-diantar` di [pesanan_routes.js](../backend/src/routes/pesanan_routes.js). Pembeli mengonfirmasi penerimaan melalui `/konfirmasi-diterima`.
- [Halaman status pembeli](../frontend/src/components/halaman_status_pesanan_pembeli.tsx) membuka `EventSource` ke `/api/tracking/:idPesanan/stream` untuk menerima perubahan dari server. Halaman juga melakukan sinkronisasi berkala setiap 15 detik selama pemantauan aktif.
- Riwayat memakai `GET /api/pemesanan/riwayat`. `form_ulasan.tsx` mengompres foto ke WebP dalam Data URL. `POST /api/ulasan` membawa `idPesanan, rating, tags, komentar, fotoUlasan`. `ulasan_controller.js` memeriksa input dan menulis `Ulasan`. Filter periode laporan memanggil `GET /api/laporan-penjualan?periode=...` ke `laporan_penjualan_controller.js`.

## 8. Cara membuktikannya saat presentasi

1. Buka DevTools dengan F12, pilih **Network**, lalu **Fetch/XHR**. Gunakan akun uji. Jangan tampilkan token, password atau dokumen pribadi.
2. Cari menu. Perlihatkan metode GET dan **Query String Parameters**. Tambahkan menu dan lihat **Payload** untuk membandingkan JSON dengan parameter pencarian.
3. Tunjukkan satu request di `apiClient.ts`, cocokkan awalan di `index.js`, cari metode yang sama di router, lalu buka nama controller yang diimpor.
4. Coba voucher di bawah dan tepat pada batas. Perlihatkan selisih yang muncul. Kartu yang diblokir di browser dapat berhenti sebelum ada request. Gunakan input kode manual untuk menunjukkan penolakan server pada **Response**.
5. Untuk demo OCR, pilih tiga dokumen fiktif, amati permintaan pindai dan respons angka. Tombol Daftar mengirim permintaan kedua dan membuat akun, jadi berhenti sebelum langkah itu jika hanya mendemonstrasikan pemindaian.

