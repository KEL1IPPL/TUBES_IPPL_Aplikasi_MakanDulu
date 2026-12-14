-- Jalankan sekali sebelum memperbarui backend. Voucher lama tetap tanpa batas minimum.
ALTER TABLE Voucher
    ADD COLUMN minimalBelanja INT UNSIGNED NOT NULL DEFAULT 0;
