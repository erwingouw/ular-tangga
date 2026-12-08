# Panduan Troubleshooting — LAN Board Race

## 1. Apache Tidak Bisa Berjalan / Port 80 Digunakan Aplikasi Lain
- Cek aplikasi yang memakai port 80 (sering kali IIS, Skype, atau VMware):
  ```bat
  netstat -ano | findstr ":80 "
  ```
- Hentikan layanan yang bentrok (misal World Wide Web Publishing Service di `services.msc`) atau ubah port Apache di `C:\xampp\apache\conf\httpd.conf` (misal ke `8088`, lalu akses `http://<IP>:8088/ular-tangga/`).

## 2. Node.js Tidak Berjalan
- Pastikan Node.js LTS sudah terinstal (`node -v`).
- Pastikan dependensi sudah diinstal di folder `websocket` (`npm install`).
- Periksa apakah port `8080` sudah dipakai proses lain; jalankan `stop-server.bat` lalu `start-server.bat` ulang.

## 3. Port 8080 Tidak Dapat Diakses dari Client
- Cek ulang apakah Node.js bind ke `0.0.0.0:8080` (bukan `127.0.0.1`).
- Cek `netstat -ano | findstr ":8080 "` harus menampilkan `0.0.0.0:8080`.
- Pastikan aturan Windows Firewall untuk TCP port `8080` pada profil **Private** sudah aktif.

## 4. WebSocket Gagal Tersambung (`Status: Menghubungkan ulang...`)
- Pastikan `start-server.bat` sedang berjalan di komputer server.
- Pastikan nilai `WS_SHARED_SECRET` di file `.env` dan `websocket\.env` identik.
- Periksa log pada jendela terminal `start-server.bat` dan file `logs\php-error.log`.

## 5. Database Gagal Tersambung
- Pastikan modul **MySQL** di XAMPP Control Panel berstatus **Running**.
- Pastikan database `lan_board_race` sudah dibuat dengan mengimpor `database\schema.sql`.
- Cek kecocokan `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, dan `DB_PASS` pada `.env` dan `websocket\.env`.

## 6. Client Tidak Bisa Membuka Website
- Pastikan server dan client berada di Wi-Fi yang sama dan bukan jaringan Guest Wi-Fi.
- Matikan sementara antivirus firewall pihak ketiga atau tambahkan pengecualian untuk port `80` dan `8080`.
- Pastikan fitur **AP Isolation / Client Isolation** pada router Wi-Fi nonaktif.

## 7. Pemain Tidak Tersinkronisasi
- Periksa indikator koneksi di pojok kanan atas (`Terhubung` berwarna hijau).
- Jika jaringan sempat putus, tunggu beberapa detik agar auto-reconnect memanggil `get_room_state` untuk sinkronisasi ulang dari server.
- Jangan membuka dua room berbeda dengan akun yang sama pada dua browser berbeda.
