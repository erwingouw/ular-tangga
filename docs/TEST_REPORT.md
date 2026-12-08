# Laporan Hasil Pengujian — LAN Board Race (20 Players Edition)

## 1. Ringkasan Eksekusi

Pengujian dijalankan pada lingkungan Windows dengan **PHP 8.3.36**, **Apache (port 80)**, **MariaDB 10.11.16 (port 3306)**, dan **Node.js v26.14.0**.

## 2. Pengujian yang Berhasil Dijalankan & Lolos

### A. Static & Syntax Check
- **PHP Lint (`php -l`)**: 22 file `.php` (`index.php`, `api/**`, `pages/**`) — **0 syntax error**.
- **JavaScript Syntax (`node --check`)**: Seluruh file JS di `assets/js/`, `websocket/`, dan `tests/` — **0 syntax error**.

### B. Automated Unit & Integration Suite (`npm test`) — **8/8 PASS**
1. `Token verification: accepts valid HMAC token` — PASS
2. `Token verification: rejects tampered signature and expired tokens` — PASS
3. `Origin validation: allows LAN origins and rejects external origins` — PASS
4. `Chat validation: enforces length and trims control characters` — PASS
5. `Rate limiter: blocks excess events within window` — PASS
6. `Player colors and room codes: 20 unique colors and 6-char codes` — PASS
7. `Integration: Full WebSocket + MySQL multiplayer lifecycle` — PASS
   - Menolak token di URL (`?token=...`), menolak token rusak, autentikasi HMAC pesan pertama.
   - Pembuatan room kode 6 karakter, validasi batas `maxPlayers`, validasi single active room, validasi host-only `start_game`, validasi minimal 2 pemain.
   - Validasi giliran (`NOT_YOUR_TURN`), pencegahan lempar dadu ganda simultan (race condition lock + transaksi MySQL).
   - Chat room terisolasi per room dan payload XSS tersimpan apa adanya tanpa eksekusi.
   - Reconnect dan sinkronisasi state (`get_room_state`).
   - Penyelesaian game hingga petak 30 dan pencatatan `game_history` di MariaDB.
8. `PHP Backend over Apache: Register, Login, CSRF, WS-Token, Profile, Leaderboard, History, Logout` — PASS
   - Validasi input username/password, proteksi duplikat (HTTP 409), password salah (HTTP 401), CSRF token, session cookie, ganti password, proteksi `.env` (HTTP 403/404), serta verifikasi lintas bahasa bahwa token HMAC dari `api/auth/ws-token.php` valid diverifikasi oleh Node.js `verifyWsToken`.

### C. Simulasi Kapasitas 20 Pemain Bersamaan (`npm run test:sim`) — **PASS**
- **2 pemain**: selesai dalam 13 giliran, seluruh client menerima `game_finished`.
- **5 pemain**: selesai dalam 31 giliran, seluruh client menerima `game_finished`.
- **10 pemain**: selesai dalam 64 giliran, seluruh client menerima `game_finished`.
- **20 pemain**: selesai dalam 141 giliran, 20 kursi & warna unik, seluruh 20 client menerima seluruh event `dice_rolled` dan `game_finished`.

### D. Probe HTTP Halaman Frontend (`http://127.0.0.1/ular-tangga/`)
- `pages/login.php` dan `pages/register.php` merespons HTTP `200`.
- Halaman terproteksi (`dashboard.php`, `lobby.php`, `create-room.php`, `waiting-room.php`, `game.php`, `leaderboard.php`, `history.php`, `profile.php`) mengarahkan (`302`) ke login saat belum login.

## 3. Pengujian yang Belum Diverifikasi Secara Fisik
- **Pengujian fisik 10–20 perangkat nyata** (HP/laptop berbeda melalui router Wi-Fi lokal sebenarnya, termasuk pengecekan aturan Windows Firewall dan AP Isolation pada router di jaringan fisik Anda) belum dijalankan karena lingkungan saat ini hanya menguji pada komputer server lokal. Silakan ikuti langkah di [NETWORK_SETUP.md](NETWORK_SETUP.md) saat menguji antar perangkat di Wi-Fi.
