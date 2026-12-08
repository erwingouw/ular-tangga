# ULAR TANGGA MULTIPLAYER — 20 PLAYERS EDITION

Website board game multiplayer **client-server** (Ular Tangga / Board Race) yang mendukung **2 hingga 20 pemain secara bersamaan** dalam satu room, baik melalui **jaringan Wi-Fi/LAN lokal** maupun **akses lintas jaringan menggunakan IP Statis**.

## Teknologi Utama

- **Frontend:** HTML5, CSS3 (Responsive Dark Gaming UI), Vanilla JavaScript ES6+ (`location.hostname` dinamis, tanpa ketergantungan CDN internet).
- **Backend Web & Auth:** PHP 8+ (XAMPP Apache), PDO Prepared Statements, `password_hash()` / `password_verify()`, CSRF protection, token WebSocket bertanda tangan HMAC-SHA256.
- **Real-Time Game Server:** Node.js + `ws` (port `8080`, bind `0.0.0.0`), `mysql2` connection pool, transaksi database atomik, `crypto.randomInt(1, 7)` server-side.
- **Database:** MySQL / MariaDB (`lan_board_race`, InnoDB, `utf8mb4`).

---

## Panduan Instalasi Cepat (Windows + XAMPP)

### A. Persiapan
1. Instal **XAMPP** (PHP 8+ & MariaDB/MySQL) dan **Node.js LTS** (18+).
2. Letakkan folder project di `C:\xampp\htdocs\ular-tangga` (seluruh URL dan redirect dideteksi otomatis sesuai nama folder di `htdocs`).
3. Buka **XAMPP Control Panel**, lalu klik **Start** pada **Apache** dan **MySQL**.

### B. Database
1. Buat database dan tabel dengan mengimpor `database\schema.sql`:
   - Melalui **phpMyAdmin** (`http://localhost/phpmyadmin` → tab **Import** → pilih `database/schema.sql`), **ATAU**
   - Jalankan `scripts\import-db.bat`.
2. Jika MySQL menggunakan password custom, sesuaikan `DB_USER` dan `DB_PASS` pada file `.env` dan `websocket\.env`.

### C. WebSocket Server & Konfigurasi Secret
1. Salin `.env.example` menjadi `.env`, dan `websocket\.env.example` menjadi `websocket\.env` (atau jalankan `scripts\setup-env.bat` untuk mengisi `WS_SHARED_SECRET` acak otomatis).
2. Pastikan nilai `WS_SHARED_SECRET` pada `.env` dan `websocket\.env` **sama persis**.
3. Instal dependensi Node.js:
   ```bat
   cd websocket
   npm install
   ```
4. Jalankan WebSocket server dengan klik ganda **`start-server.bat`** (atau `node server.js` di folder `websocket`).
   Untuk menghentikan server, tekan `Ctrl+C` atau jalankan **`stop-server.bat`**.

### D. Akses dari Komputer Server & Client (Wi-Fi / LAN)
1. Cek IP lokal komputer server menggunakan `ipconfig` (misal `192.168.1.10`) atau lihat daftar IP yang ditampilkan oleh `start-server.bat`.
2. Pastikan Windows Firewall mengizinkan port TCP **80** (Apache) dan **8080** (Node.js) pada profil jaringan **Private** (lihat [docs/NETWORK_SETUP.md](docs/NETWORK_SETUP.md)).
3. Dari browser HP atau laptop client, buka:
   - `http://192.168.1.10/ular-tangga/` (atau menggunakan IP Statis / domain publik jika diakses lintas jaringan).
4. Client otomatis menyambung WebSocket ke `ws://192.168.1.10:8080` (atau menggunakan `APP_PUBLIC_HOST` / `WS_PUBLIC_URL` yang dikunci pada `.env`).
5. Untuk menjalankan WebSocket server dari folder utama, cukup jalankan `node server.js` atau klik ganda `start-server.bat`.
6. Untuk login Admin (mengatur pemenang tiap room), buka `http://<IP_SERVER>/ular-tangga/pages/admin-login.php`.

> **Catatan Keamanan:** HTTP & WS hanya digunakan untuk jaringan lokal (LAN). Jika aplikasi dipublikasikan ke luar LAN/internet, wajib menggunakan **HTTPS** dan **WSS** di balik reverse proxy.

---

## Dokumentasi Lengkap

- [Arsitektur Client-Server & Protokol WebSocket](docs/ARCHITECTURE.md)
- [Panduan Instalasi Lengkap](docs/INSTALLATION.md)
- [Konfigurasi Jaringan Wi-Fi & Windows Firewall](docs/NETWORK_SETUP.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)

## Menjalankan Pengujian Otomatis

Pastikan Apache + MySQL di XAMPP sedang aktif dan schema sudah diimpor:

```bat
cd websocket
npm test
npm run test:sim
```

- `npm test` menjalankan unit test, integration test WebSocket + MySQL, dan end-to-end test PHP/Apache.
- `npm run test:sim` menjalankan simulasi multiplayer bersamaan untuk **2, 5, 10, dan 20 pemain**.
