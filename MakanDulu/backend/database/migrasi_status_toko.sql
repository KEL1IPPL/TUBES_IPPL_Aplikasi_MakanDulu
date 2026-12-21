-- Jalankan sekali pada database lama. Toko yang sudah ada tetap buka.
ALTER TABLE Penjual ADD COLUMN statusToko BOOLEAN NOT NULL DEFAULT TRUE;
