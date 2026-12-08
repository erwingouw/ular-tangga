# Panduan Instalasi Windows (XAMPP + Node.js)

## 1. Prasyarat
- Windows 10 / 11
- **XAMPP** (PHP 8.0+ dan MariaDB/MySQL)
- **Node.js LTS** (disarankan v18 atau lebih baru)

## 2. Penempatan File Project
Pastikan seluruh file berada di direktori `htdocs` XAMPP, misalnya:
- `C:\xampp\htdocs\ular-tangga\` (URL: `http://<IP_SERVER>/ular-tangga/`).

Aplikasi mendeteksi path dasar secara otomatis dari `$_SERVER['SCRIPT_NAME']`.

## 3. Menjalankan Layanan XAMPP
1. Buka **XAMPP Control Panel**.
2. Tekan **Start** pada modul **Apache**.
3. Tekan **Start** pada modul **MySQL**.
4. Pastikan keduanya berwarna hijau dan berjalan pada port `80` (Apache) dan `3306` (MySQL).

## 4. Membuat & Mengimpor Database MySQL
Pilih salah satu cara berikut:
- **Cara Otomatis:** Jalankan `scripts\import-db.bat`.
- **Cara phpMyAdmin:**
  1. Buka `http://localhost/phpmyadmin`.
  2. Klik tab **Import**.
  3. Pilih file `database\schema.sql`.
  4. Klik **Go / Import**.
  5. Pastikan database `lan_board_race` beserta 7 tabel (`users`, `rooms`, `room_players`, `game_sessions`, `game_moves`, `chat_messages`, `game_history`) berhasil dibuat.

## 5. Konfigurasi Environment (`.env`)
1. Jalankan `scripts\setup-env.bat` (akan menyalin `.env.example` ke `.env` dan `websocket\.env.example` ke `websocket\.env` dengan `WS_SHARED_SECRET` acak).
2. Jika MySQL XAMPP Anda memakai password (bukan kosong), ubah `DB_PASS=` pada `.env` dan `websocket\.env`.

## 6. Instalasi Dependensi & Menjalankan WebSocket Server
1. Buka Command Prompt / PowerShell pada folder `websocket`:
   ```bat
   npm install
   ```
2. Kembali ke folder utama dan jalankan **`start-server.bat`**.
3. Pastikan muncul log:
   `LAN Board Race WebSocket server listening on ws://0.0.0.0:8080`.
