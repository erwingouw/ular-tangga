# Panduan Konfigurasi Jaringan & IP Statis (LAN & Lintas Jaringan)

Dokumen ini menjelaskan 2 skenario jaringan:
1. **LAN / Wi-Fi Lokal dengan IP Lokal Statis**, dan
2. **Akses Lintas Jaringan (Teman di Luar Wi-Fi Server) dengan IP Statis** sesuai kebutuhan presentasi/tugas.

---

## Bagian A — Mengunci IP Statis pada Aplikasi (`.env`)

Aplikasi ini mendukung mode **IP Statis** maupun mode otomatis:
1. Buka `.env` dan `websocket/.env`.
2. Jika ingin mengunci server pada satu IP Statis tertentu (misalnya `192.168.1.10` di LAN, `100.80.10.5` di Tailscale, atau `103.123.45.67` di VPS):
   ```env
   APP_PUBLIC_HOST=103.123.45.67
   ```
   *(Opsional jika memakai reverse proxy HTTPS/WSS seperti Nginx/Cloudflare Tunnel, isi `WS_PUBLIC_URL=wss://domain-anda.com/ws`)*
3. Jika `APP_PUBLIC_HOST` diisi, Node.js WebSocket server otomatis mengizinkan Origin dari IP Statis tersebut dan frontend selalu menyambung ke alamat WebSocket statis tersebut.
4. Restart server WebSocket (`stop-server.bat` lalu `node server.js` atau `start-server.bat`) setelah mengubah `.env`.

---

## Bagian B — Cara Agar Teman di Jaringan Berbeda Tetap Bisa Mengakses (Bukan Satu Wi-Fi)

IP lokal seperti `192.168.x.x` atau `10.x.x.x` hanya berlaku di dalam satu router/Wi-Fi. Agar teman dari jaringan internet berbeda (misal pakai kuota HP atau Wi-Fi rumah lain) bisa mengakses website dengan alamat/IP statis, gunakan salah satu dari **3 solusi nyata** berikut:

### Solusi 1: VPS dengan IP Publik Statis (Paling Stabil untuk Tugas/Produksi)
1. Sewa VPS (misal Ubuntu/Windows Server) yang langsung memiliki **IP Publik Statis** (contoh: `103.123.45.67`).
2. Pasang Apache/Nginx + PHP 8 + MySQL/MariaDB + Node.js di VPS tersebut.
3. Isi `APP_PUBLIC_HOST=103.123.45.67` pada `.env` dan `websocket/.env`.
4. Buka port `80` (atau `443` dengan SSL/HTTPS) dan `8080` pada firewall VPS.
5. Semua teman dari jaringan mana pun cukup membuka: `http://103.123.45.67/ular-tangga/`.

### Solusi 2: Port Forwarding Router + IP Publik Statis ISP
1. Tetapkan **IP Lokal Statis** pada PC Windows server (Control Panel → Network Adapter → IPv4 → *Use the following IP address*, misalnya `192.168.1.10`, Gateway `192.168.1.1`).
2. Masuk ke halaman admin router Wi-Fi → **Port Forwarding / Virtual Server**:
   - Forward port **80** (TCP) → `192.168.1.10:80`
   - Forward port **8080** (TCP) → `192.168.1.10:8080`
3. Catatan penting:
   - Cara ini **hanya berhasil jika ISP Anda memberikan IP Publik Statis (bukan CGNAT/IP dinamis privat)**. Banyak paket internet rumahan memakai CGNAT sehingga port forwarding router rumah tidak bisa ditembus dari internet luar.

### Solusi 3: Mesh VPN IP Statis (Tailscale / ZeroTier) — Gratis & Melewati CGNAT
Jika memakai laptop sendiri di rumah tanpa IP Publik Statis dari ISP:
1. Instal **Tailscale** atau **ZeroTier** di PC server dan perangkat teman-teman.
2. PC server mendapatkan **IP Statis tetap** (misal `100.64.10.25` dari Tailscale) yang **tidak berubah** meskipun berganti Wi-Fi atau jaringan internet!
3. Isi `APP_PUBLIC_HOST=100.64.10.25` di `.env` dan `websocket/.env`.
4. Teman dari jaringan mana saja dapat membuka `http://100.64.10.25/ular-tangga/` selama terhubung ke jaringan Tailscale/ZeroTier yang sama.

> **Catatan Keamanan:** Jika website dibuka ke internet publik, disarankan menaruh Apache & WebSocket di balik reverse proxy **HTTPS + WSS** agar password dan token terenkripsi saat transit.

---

## Bagian C — Checklist Konfigurasi Windows Firewall & Wi-Fi Lokal

1. **Cek IP Address (`ipconfig`)** di Command Prompt.
2. **Ubah profil jaringan Windows menjadi Private** (Settings → Network & internet).
3. **Izinkan Apache (`httpd.exe`) & Node.js (`node.exe`)** di Windows Defender Firewall.
4. **Buka Port TCP 80 dan 8080** (Command Prompt as Administrator):
   ```bat
   netsh advfirewall firewall add rule name="Ular Tangga Apache HTTP" dir=in action=allow protocol=TCP localport=80 profile=private
   netsh advfirewall firewall add rule name="Ular Tangga WebSocket 8080" dir=in action=allow protocol=TCP localport=8080 profile=private
   ```
5. **Matikan AP Isolation / Client Isolation** pada router Wi-Fi jika digunakan pada jaringan lokal.
6. **Akses dari browser client**: `http://<IP_STATIS_SERVER>/ular-tangga/`.
