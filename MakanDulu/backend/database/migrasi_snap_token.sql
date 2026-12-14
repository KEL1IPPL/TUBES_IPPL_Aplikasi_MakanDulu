ALTER TABLE Pembayaran
    ADD COLUMN snapToken VARCHAR(255) NULL AFTER midtransOrderId;
