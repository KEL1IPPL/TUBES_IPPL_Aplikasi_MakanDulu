ini buat database make MySQL

Untuk database lama yang belum memiliki kolom `Penjual.statusToko`, jalankan `migrasi_status_toko.sql` sekali. Nilai `1` berarti buka dan `0` berarti tutup. Perubahan ini tidak mengubah stok, status aktif menu, atau pesanan yang sudah masuk.

Kolom `Penjual.saldo` menyimpan dompet internal penjual. Pembayaran non-COD ditambahkan ke saldo ini saat pembeli mengonfirmasi pesanan selesai. Untuk database lama, jalankan `migrasi_saldo_dompet_penjual.sql` satu kali pada database aktif; migrasi menambahkan kolom saldo, menyalin saldo dari tabel lama `SaldoPenjual` jika tersedia, lalu menghapus tabel lama. Tidak ada tabel baru yang dibuat. Fitur penarikan ke rekening belum tersedia.

Jalankan juga `migrasi_rating_ulasan.sql` satu kali untuk menambahkan ringkasan rating pada `Menu` dan `Penjual` serta memastikan satu pesanan hanya dapat memiliki satu ulasan.

Jalankan `migrasi_reservasi_stok.sql` satu kali untuk memastikan kolom stok `Menu` tersedia dan status pembayaran terminal dapat dicatat. Migrasi ini tidak membuat tabel baru. Checkout mengurangi stok `Menu` secara atomik; pembatalan/kedaluwarsa mengembalikan stok dari `DetailPesanan` dalam transaksi yang sama dengan perubahan status pesanan, sehingga pemrosesan ulang tidak menambah stok kedua kalinya.

Jalankan `migrasi_kelola_voucher.sql` satu kali untuk menambahkan status aktif voucher. Penghapusan voucher dilakukan dengan menonaktifkannya agar riwayat voucher pada pesanan tetap aman.

Jalankan `migrasi_snap_token.sql` satu kali pada database lama agar token Snap tersimpan dan tombol lanjut pembayaran tetap tersedia setelah halaman dimuat ulang.
