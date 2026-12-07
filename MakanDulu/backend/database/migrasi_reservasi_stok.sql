USE makandulu_db;

SET @stok_column_ada = (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'Menu'
      AND column_name = 'stok'
);
SET @stok_migration_sql = IF(
    @stok_column_ada = 0,
    'ALTER TABLE Menu ADD COLUMN stok INT NOT NULL DEFAULT 10',
    'SELECT 1'
);
PREPARE stok_migration_stmt FROM @stok_migration_sql;
EXECUTE stok_migration_stmt;
DEALLOCATE PREPARE stok_migration_stmt;

ALTER TABLE Pembayaran
    MODIFY statusPembayaran ENUM(
        'Menunggu Pembayaran',
        'Belum Dibayar (COD)',
        'Pembayaran Berhasil',
        'Pembayaran Gagal',
        'Pembayaran Dibatalkan',
        'Kadaluarsa'
    ) NOT NULL DEFAULT 'Menunggu Pembayaran';

CREATE TABLE IF NOT EXISTS ReservasiStokPesanan (
    idPesanan INT NOT NULL,
    idMenu INT NOT NULL,
    jumlah INT NOT NULL,
    statusReservasi ENUM('reserved', 'committed', 'released') NOT NULL DEFAULT 'reserved',
    dibuatPada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    diperbaruiPada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (idPesanan, idMenu),
    CONSTRAINT fk_reservasi_stok_pesanan
        FOREIGN KEY (idPesanan) REFERENCES Pesanan(idPesanan)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_reservasi_stok_menu
        FOREIGN KEY (idMenu) REFERENCES Menu(idMenu)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_reservasi_stok_jumlah CHECK (jumlah > 0)
);
