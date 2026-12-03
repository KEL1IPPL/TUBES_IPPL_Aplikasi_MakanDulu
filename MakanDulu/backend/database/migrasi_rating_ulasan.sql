USE makandulu_db;

ALTER TABLE Penjual
    ADD COLUMN ratingRataRata DECIMAL(3,2) NOT NULL DEFAULT 0,
    ADD COLUMN jumlahUlasan INT NOT NULL DEFAULT 0;

ALTER TABLE Menu
    ADD COLUMN ratingRataRata DECIMAL(3,2) NOT NULL DEFAULT 0,
    ADD COLUMN jumlahUlasan INT NOT NULL DEFAULT 0;

ALTER TABLE Ulasan
    ADD CONSTRAINT uq_ulasan_pesanan UNIQUE (idPesanan);
