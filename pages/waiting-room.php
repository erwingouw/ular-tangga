<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
$roomCode = strtoupper(trim((string)($_GET['code'] ?? '')));
if (!preg_match('/^[A-Z0-9]{6}$/', $roomCode)) {
    header('Location: ' . url_for('pages/lobby.php'));
    exit;
}

render_head("Waiting Room {$roomCode}", $user);
render_navbar($user, 'lobby');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
        <h1 class="page-title" id="wrRoomName">Waiting Room</h1>
        <span class="room-code-pill" id="wrRoomCode"><?= html_escape($roomCode) ?></span>
        <button type="button" class="btn btn-secondary btn-sm" id="copyCodeBtn">Salin Kode</button>
      </div>
      <p class="page-subtitle">Bagikan kode 6 karakter ini kepada pemain lain di Wi-Fi / LAN yang sama.</p>
    </div>

    <div style="display:flex; gap:0.65rem; flex-wrap:wrap;">
      <button type="button" class="btn btn-success btn-lg" id="startGameBtn" style="display:none;" disabled>
        ▶ Mulai Permainan
      </button>
      <button type="button" class="btn btn-danger-outline" id="leaveWaitingBtn">Keluar Room</button>
    </div>
  </section>

  <div id="wrStatusAlert" class="alert alert-info">Menghubungkan ke server room...</div>

  <section class="grid-2">
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">👥 Daftar Pemain</h2>
        <span class="badge badge-waiting" id="wrPlayerCount">0 / 20</span>
      </div>
      <div id="wrSeatsGrid" class="player-seat-grid"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">💬 Chat Waiting Room</h2>
      </div>
      <div class="chat-box">
        <div class="chat-messages" id="wrChatMessages"></div>
        <form class="chat-form" id="wrChatForm">
          <input class="form-control" id="wrChatInput" type="text" maxlength="500"
                 placeholder="Ketik pesan (maks 500 karakter)...">
          <button type="submit" class="btn btn-primary">Kirim</button>
        </form>
      </div>
    </div>
  </section>
</main>
<?php render_footer(['assets/js/ws-client.js']); ?>
<script>
(() => {
  const roomCode = <?= json_encode($roomCode) ?>;
  const myUserId = Number(window.LBR.config.user?.id || 0);
  let currentRoom = null;

  const alertBox = document.getElementById('wrStatusAlert');
  const startBtn = document.getElementById('startGameBtn');
  const seatsGrid = document.getElementById('wrSeatsGrid');
  const chatBox = document.getElementById('wrChatMessages');

  function renderRoom(room) {
    currentRoom = room;
    if (room.status === 'PLAYING' || room.status === 'FINISHED') {
      window.location.href = window.LBR.urlFor(`pages/game.php?code=${encodeURIComponent(room.roomCode)}`);
      return;
    }

    document.getElementById('wrRoomName').textContent = room.roomName;
    document.getElementById('wrPlayerCount').textContent = `${room.players.length} / ${room.maxPlayers}`;

    const isHost = room.hostUserId === myUserId;
    startBtn.style.display = isHost ? 'inline-flex' : 'none';
    startBtn.disabled = room.players.length < 2;

    if (isHost) {
      alertBox.className = room.players.length >= 2 ? 'alert alert-success' : 'alert alert-info';
      alertBox.textContent = room.players.length >= 2
        ? 'Minimal 2 pemain terpenuhi. Klik "Mulai Permainan" jika semua sudah siap!'
        : `Anda adalah Host. Menunggu minimal 2 pemain bergabung (${room.players.length}/2).`;
    } else {
      alertBox.className = 'alert alert-info';
      alertBox.textContent = 'Menunggu Host memulai permainan...';
    }

    seatsGrid.innerHTML = '';
    room.players.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'seat-card';

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '0.55rem';

      const swatch = document.createElement('span');
      swatch.className = 'seat-swatch';
      swatch.style.backgroundColor = p.playerColor;

      const labelWrap = document.createElement('div');
      const name = document.createElement('div');
      name.style.fontWeight = '700';
      name.textContent = `#${p.seatNumber} ${p.username}` + (p.userId === myUserId ? ' (Anda)' : '');

      const tags = document.createElement('div');
      tags.style.fontSize = '0.75rem';
      tags.style.color = 'var(--text-secondary)';
      tags.textContent = (p.isHost ? '👑 Host • ' : '') + (p.connectionStatus === 'ONLINE' ? '● Online' : '○ Offline');

      labelWrap.appendChild(name);
      labelWrap.appendChild(tags);
      left.appendChild(swatch);
      left.appendChild(labelWrap);
      card.appendChild(left);
      seatsGrid.appendChild(card);
    });
  }

  function appendChat(msg, isSystem = false) {
    if (isSystem) {
      const sys = document.createElement('div');
      sys.className = 'chat-system';
      sys.textContent = msg;
      chatBox.appendChild(sys);
    } else {
      const item = document.createElement('div');
      item.className = 'chat-item';
      const meta = document.createElement('div');
      meta.className = 'chat-item-meta';
      const a = document.createElement('span');
      a.className = 'chat-author';
      a.textContent = msg.username;
      const t = document.createElement('span');
      t.className = 'chat-time';
      t.textContent = window.LBR.formatTimeOnly(msg.createdAt);
      meta.appendChild(a);
      meta.appendChild(t);
      const body = document.createElement('div');
      body.textContent = msg.text;
      item.appendChild(meta);
      item.appendChild(body);
      chatBox.appendChild(item);
    }
    chatBox.scrollTop = chatBox.scrollHeight;
  }

  const ws = window.LBRSocket;
  ws.on('player_joined', (ev) => {
    if (ev.roomCode === roomCode && ev.room) {
      renderRoom(ev.room);
      appendChat(`${ev.player.username} bergabung ke room.`, true);
    }
  });
  ws.on('player_left', (ev) => {
    if (ev.roomCode === roomCode && ev.room) {
      renderRoom(ev.room);
      appendChat(`${ev.username} keluar dari room.`, true);
    }
  });
  ws.on('player_status', (ev) => {
    if (ev.roomCode === roomCode && currentRoom) {
      const p = currentRoom.players.find((x) => x.userId === ev.userId);
      if (p) {
        p.connectionStatus = ev.connectionStatus;
        renderRoom(currentRoom);
      }
    }
  });
  ws.on('host_changed', (ev) => {
    if (ev.roomCode === roomCode && currentRoom) {
      currentRoom.hostUserId = ev.newHostUserId;
      currentRoom.players.forEach((p) => { p.isHost = p.userId === ev.newHostUserId; });
      renderRoom(currentRoom);
      appendChat(`👑 Host dipindahkan ke ${ev.newHostUsername}.`, true);
    }
  });
  ws.on('game_started', (ev) => {
    if (ev.roomCode === roomCode) {
      window.location.href = window.LBR.urlFor(`pages/game.php?code=${encodeURIComponent(roomCode)}`);
    }
  });
  ws.on('chat_message', (ev) => {
    if (ev.roomCode === roomCode && ev.message) {
      appendChat(ev.message, false);
    }
  });
  ws.on('status', ({ state }) => {
    if (state === 'connected') {
      ws.request('get_room_state', { roomCode }).then((res) => {
        if (res.room) renderRoom(res.room);
      }).catch(() => {});
    }
  });

  document.getElementById('copyCodeBtn').addEventListener('click', () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(roomCode).then(() => {
        window.LBR.showToast(`Kode room ${roomCode} disalin!`, 'success');
      }).catch(() => {});
    }
  });

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await ws.request('start_game', { roomCode });
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
      startBtn.disabled = false;
    }
  });

  document.getElementById('leaveWaitingBtn').addEventListener('click', async () => {
    try {
      await ws.request('leave_room', { roomCode });
      window.location.href = window.LBR.urlFor('pages/lobby.php');
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  });

  document.getElementById('wrChatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('wrChatInput');
    const text = input.value.trim();
    if (!text) return;
    try {
      await ws.request('chat_message', { roomCode, text });
      input.value = '';
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  });

  ws.connect()
    .then(() => ws.request('join_room', { roomCode }))
    .then((res) => {
      if (res.room) renderRoom(res.room);
      chatBox.innerHTML = '';
      if (Array.isArray(res.chatHistory) && res.chatHistory.length > 0) {
        res.chatHistory.forEach((m) => appendChat(m, false));
      } else {
        appendChat('Waiting room siap. Ajak teman Anda bergabung dengan kode room!', true);
      }
    })
    .catch((err) => {
      alertBox.className = 'alert alert-error';
      alertBox.textContent = err.message;
      window.LBR.showToast(err.message, 'error');
    });
})();
</script>
