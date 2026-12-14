-- Jalankan sekali sebelum versi backend ini. Nilai ENUM lama tetap di urutan semula.
ALTER TABLE Pembayaran
    MODIFY statusPembayaran ENUM(
        'Menunggu Pembayaran','Belum Dibayar (COD)','Pembayaran Berhasil',
        'Pembayaran Gagal','Pembayaran Dibatalkan','Kadaluarsa','settlement'
    ) NOT NULL DEFAULT 'Menunggu Pembayaran',
    ADD COLUMN midtransTransactionId VARCHAR(100) NULL,
    ADD UNIQUE KEY uq_pembayaran_midtrans_order (midtransOrderId);

ALTER TABLE Pesanan
    MODIFY statusPesanan ENUM(
        'Menunggu Pembayaran','Menunggu Konfirmasi Penjual','Pesanan Diterima oleh Penjual',
        'Sedang Disiapkan','Pesanan Disiapkan','Sedang Diantar','Pesanan Diantar',
        'Menunggu Konfirmasi Pembeli','Pesanan Selesai','Dibatalkan','Dibatalkan Otomatis','diproses'
    ) NOT NULL DEFAULT 'Menunggu Konfirmasi Penjual';
