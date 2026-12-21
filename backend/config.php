<?php
// Ganti sesuai hosting. Default ini untuk Laragon/XAMPP lokal.
$db = new PDO('mysql:host=127.0.0.1;dbname=hotel_db;charset=utf8mb4', 'root', '', [
  PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
  PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
