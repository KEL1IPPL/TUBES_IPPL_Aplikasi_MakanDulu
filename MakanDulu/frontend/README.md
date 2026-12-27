## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`

## Pengujian frontend

Jalankan `npm test` dari folder frontend untuk menguji tampilan formulir,
pencarian, ketersediaan menu, dan checkout dengan respons API simulasi.
Jalankan `npm run coverage` sebelum memindai dengan SonarQube untuk membuat
`coverage/lcov.info` dan laporan lokal di `coverage/lcov-report/index.html`.
Perhitungan mencakup file TypeScript dan TSX di dalam `src`.

## Analisis SonarQube

Jalankan perintah dari folder `MakanDulu/frontend` dengan Node.js 22.12 atau lebih baru.
Gunakan `npm ci` saat pertama kali menyiapkan dependensi proyek.
Setelah itu jalankan `npm run coverage` agar hasil pengujian terbaru ikut dianalisis.

Konfigurasi `sonar-project.properties` menggunakan server lokal yang sama dengan
backend. Kunci proyek `frontend` memisahkan hasilnya dari proyek `backend`.
Gunakan token yang memiliki izin analisis untuk proyek `frontend`.

Jika variabel lingkungan `SONAR_TOKEN` sudah tersedia, jalankan `npm run sonar`.
Untuk memasukkan token sementara di PowerShell, gunakan perintah berikut.

```powershell
$token = Read-Host 'Token SonarQube untuk frontend' -AsSecureString
try {
    $env:SONAR_TOKEN = [System.Net.NetworkCredential]::new('', $token).Password
    npm.cmd run sonar
} finally {
    Remove-Item Env:SONAR_TOKEN -ErrorAction SilentlyContinue
    $token.Dispose()
}
```

Setelah server selesai memproses analisis, buka
[dasbor Frontend](http://127.0.0.1:9000/dashboard?id=frontend).
