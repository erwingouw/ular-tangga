# Arsitektur Sistem — LAN Board Race (20 Players Edition)

## 1. Pembagian Tanggung Jawab

| Komponen | Peran Utama |
|---|---|
| **Apache + PHP 8+ (`api/`, `pages/`)** | Registrasi, login/logout, manajemen session cookie (`HttpOnly`, `SameSite=Lax`), CSRF validation, penerbitan token WebSocket HMAC-SHA256 (`api/auth/ws-token.php`), profil pemain, leaderboard, dan riwayat pertandingan. |
| **Node.js WebSocket Server (`websocket/`)** | Bind `0.0.0.0:8080`, autentikasi token pada pesan pertama, validasi Origin LAN, manajemen room (kode 6 karakter, maks 20 pemain), sistem giliran, RNG dadu `crypto.randomInt(1, 7)`, pergerakan bidak atomik via transaksi MySQL, chat real-time per room, heartbeat ping/pong, dan grace period reconnect 60 detik. |
| **MariaDB / MySQL (`lan_board_race`)** | Sumber persistensi data (`users`, `rooms`, `room_players`, `game_sessions`, `game_moves`, `chat_messages`, `game_history`) dengan engine InnoDB dan `utf8mb4`. |
| **Browser Client (`assets/js/`)** | Rendering antarmuka gelap responsif, papan 30 petak + START, animasi dadu & langkah bidak berdasarkan event resmi server, auto-reconnect exponential backoff, dan rendering chat aman via `textContent`. |

## 2. Alur Autentikasi WebSocket (Tanpa Token di URL)

1. Pemain login melalui `POST api/auth/login.php` dan memperoleh cookie session PHP.
2. Halaman game/lobby memanggil `GET api/auth/ws-token.php` untuk menerima token bertanda tangan HMAC-SHA256 (`payloadB64.signatureB64`) dengan masa berlaku (`exp`).
3. Browser membuka koneksi `ws://<location.hostname>:8080` tanpa parameter token di URL.
4. Pesan pertama yang dikirim browser adalah `{ "type": "auth", "token": "..." }`.
5. Node.js memverifikasi signature dengan `crypto.timingSafeEqual` dan `WS_SHARED_SECRET`, memeriksa `exp`, lalu menandai koneksi sebagai terautentikasi.

## 3. Aturan Sinkronisasi & Anti-Curang

- Server adalah satu-satunya sumber kebenaran (*authoritative server*).
- Angka dadu dihitung di server dengan `crypto.randomInt(1, 7)`.
- Setiap aksi lempar dadu dikunci dengan per-room mutex (`withRoomLock`) dan transaksi MySQL (`SELECT ... FOR UPDATE`) sehingga klik ganda atau dua aksi simultan tidak pernah memproses giliran yang sama dua kali.
- Jika posisi baru `>= 30`, posisi dipatok di `30`, status `game_sessions` dan `rooms` berubah ke `FINISHED`, hasil dicatat ke `game_history`, dan event `game_finished` dikirim ke seluruh anggota room.

## 4. Manajemen Reconnect & Disconnect (Grace Period 60 Detik)

- Heartbeat `ping`/`pong` berjalan setiap 15 detik untuk mendeteksi koneksi mati.
- Jika pemain terputus sementara, posisi bidak dan keanggotaan room **tidak dihapus**; status berubah menjadi `OFFLINE` dan timer toleransi 60 detik dimulai.
- Jika Host tidak kembali dalam 60 detik dan masih ada pemain online, hak Host otomatis dipindahkan ke pemain online berikutnya berdasarkan urutan kursi.
- Jika pemain yang sedang mendapat giliran tidak kembali dalam 60 detik, gilirannya dilewati otomatis agar permainan tidak macet.
- Jika seluruh pemain terputus, timer dijeda dan kondisi permainan tetap tersimpan di MySQL hingga pemain terhubung kembali.
