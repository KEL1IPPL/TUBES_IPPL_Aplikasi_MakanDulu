ini buat database make MySQL

Setelah membuat skema dasar dari `creatTabel.md`, jalankan `migrasi_pencairan_penjual.sql` satu kali untuk menambahkan tabel saldo penjual dan ledger pencairan pembayaran.

Jalankan juga `migrasi_rating_ulasan.sql` satu kali untuk menambahkan ringkasan rating pada `Menu` dan `Penjual` serta memastikan satu pesanan hanya dapat memiliki satu ulasan.

Jalankan `migrasi_reservasi_stok.sql` satu kali untuk memastikan kolom stok menu tersedia dan membuat ledger reservasi stok pesanan. Checkout akan mengurangi stok secara atomik; reservasi pembayaran yang dibatalkan atau kedaluwarsa akan dikembalikan satu kali.