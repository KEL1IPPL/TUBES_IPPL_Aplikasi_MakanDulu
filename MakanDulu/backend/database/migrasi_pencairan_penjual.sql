USE makandulu_db;

ALTER TABLE Pesanan
    MODIFY statusPesanan ENUM(
        'Menunggu Pembayaran',
        'Menunggu Konfirmasi Penjual',
        'Pesanan Diterima oleh Penjual',
        'Sedang Disiapkan',
        'Pesanan Disiapkan',
        'Sedang Diantar',
        'Pesanan Diantar',
        'Menunggu Konfirmasi Pembeli',
        'Pesanan Selesai',
        'Dibatalkan',
        'Dibatalkan Otomatis'
    ) NOT NULL DEFAULT 'Menunggu Konfirmasi Penjual';

CREATE TABLE IF NOT EXISTS SaldoPenjual (
    idPenjual INT PRIMARY KEY,
    saldo DECIMAL(14,2) NOT NULL DEFAULT 0,
    diperbaruiPada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_saldo_penjual
        FOREIGN KEY (idPenjual) REFERENCES Penjual(idPenjual)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT chk_saldo_penjual CHECK (saldo >= 0)
);

CREATE TABLE IF NOT EXISTS PencairanPenjual (
    idPencairan INT AUTO_INCREMENT PRIMARY KEY,
    idPembayaran INT NOT NULL UNIQUE,
    idPenjual INT NOT NULL,
    jumlah DECIMAL(12,2) NOT NULL,
    tanggalPencairan DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pencairan_pembayaran
        FOREIGN KEY (idPembayaran) REFERENCES Pembayaran(idPembayaran)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_pencairan_penjual
        FOREIGN KEY (idPenjual) REFERENCES Penjual(idPenjual)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_pencairan_jumlah CHECK (jumlah >= 0)
);
