-- Di hosting gratis: hapus 2 baris pertama, import ke database yang sudah dibuat
CREATE DATABASE IF NOT EXISTS hotel_db;
USE hotel_db;
CREATE TABLE tipe_kamar(id INT AUTO_INCREMENT PRIMARY KEY, nama VARCHAR(50) NOT NULL UNIQUE, harga INT NOT NULL, kapasitas INT NOT NULL);
CREATE TABLE kamar(id INT AUTO_INCREMENT PRIMARY KEY, no_kamar VARCHAR(10) NOT NULL UNIQUE, tipe_id INT NOT NULL, kondisi ENUM('Siap','Perbaikan') NOT NULL DEFAULT 'Siap', FOREIGN KEY(tipe_id) REFERENCES tipe_kamar(id));
CREATE TABLE tamu(id INT AUTO_INCREMENT PRIMARY KEY, nik VARCHAR(16) NOT NULL UNIQUE, nama VARCHAR(100) NOT NULL, no_hp VARCHAR(20) NOT NULL, email VARCHAR(100));
CREATE TABLE reservasi(id INT AUTO_INCREMENT PRIMARY KEY, tamu_id INT NOT NULL, kamar_id INT NOT NULL, checkin DATE NOT NULL, checkout DATE NOT NULL, status ENUM('Booking','Check-in','Selesai','Batal') NOT NULL, total INT NOT NULL, FOREIGN KEY(tamu_id) REFERENCES tamu(id), FOREIGN KEY(kamar_id) REFERENCES kamar(id));
CREATE TABLE pembayaran(id INT AUTO_INCREMENT PRIMARY KEY, reservasi_id INT NOT NULL, tanggal DATE NOT NULL, jumlah INT NOT NULL, metode ENUM('Tunai','Transfer','QRIS') NOT NULL, FOREIGN KEY(reservasi_id) REFERENCES reservasi(id));

INSERT INTO tipe_kamar VALUES (1,'Standard',350000,2),(2,'Deluxe',550000,2),(3,'Suite',900000,4);
INSERT INTO kamar VALUES (1,'101',1,'Siap'),(2,'102',1,'Siap'),(3,'201',2,'Siap'),(4,'202',2,'Perbaikan'),(5,'301',3,'Siap');
INSERT INTO tamu VALUES (1,'3200000000000001','Andi Contoh','080000000001','andi@example.com'),(2,'3200000000000002','Sari Contoh','080000000002','sari@example.com'),(3,'3200000000000003','Budi Contoh','080000000003','budi@example.com');
INSERT INTO reservasi VALUES (1,1,1,'2026-10-05','2026-10-07','Selesai',700000),(2,2,3,'2026-11-10','2026-11-13','Selesai',1650000),(3,3,5,'2026-12-13','2026-12-16','Check-in',2700000),(4,1,2,'2026-12-20','2026-12-21','Booking',350000);
INSERT INTO pembayaran VALUES (1,1,'2026-10-05',700000,'Tunai'),(2,2,'2026-11-10',1650000,'Transfer'),(3,3,'2026-12-13',2700000,'QRIS');
