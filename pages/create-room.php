<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Buat Room Baru', $user);
render_navbar($user, 'create');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">Buat Room Multiplayer</h1>
      <p class="page-subtitle">Siapkan arena balapan LAN untuk 2 sampai 20 pemain sekaligus.</p>
    </div>
    <a href="<?= html_escape(url_for('pages/lobby.php')) ?>" class="btn btn-secondary">← Kembali ke Lobby</a>
  </section>

  <section class="card" style="max-width:560px;">
    <div id="createRoomError" class="alert alert-error" style="display:none;"></div>

    <form id="createRoomForm">
      <div class="form-group">
        <label class="form-label" for="roomNameInput">Nama Room</label>
        <input class="form-control" id="roomNameInput" type="text" maxlength="60"
               value="<?= html_escape('Arena ' . $user['username']) ?>" required>
        <div class="form-hint">Maksimal 60 karakter.</div>
      </div>

      <div class="form-group">
        <label class="form-label" for="maxPlayersSelect">Maksimal Pemain</label>
        <select class="form-control" id="maxPlayersSelect">
          <option value="20" selected>20 Pemain (Kapasitas Penuh)</option>
          <option value="15">15 Pemain</option>
          <option value="10">10 Pemain</option>
          <option value="6">6 Pemain</option>
          <option value="4">4 Pemain</option>
          <option value="2">2 Pemain</option>
        </select>
        <div class="form-hint">Minimal 2 pemain untuk memulai permainan.</div>
      </div>

      <button type="submit" class="btn btn-success btn-lg" id="createRoomBtn" style="width:100%;">
        🚀 Buat Room &amp; Masuk Waiting Room
      </button>
    </form>
  </section>
</main>
<?php render_footer(['assets/js/ws-client.js']); ?>
<script>
(() => {
  const form = document.getElementById('createRoomForm');
  const errBox = document.getElementById('createRoomError');
  const submitBtn = document.getElementById('createRoomBtn');

  window.LBRSocket.on('status', ({ state }) => {
    if (state === 'connected') {
      errBox.style.display = 'none';
    }
  });

  window.LBRSocket.connect().catch((err) => {
    errBox.textContent = err.message;
    errBox.style.display = 'block';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';

    const roomName = document.getElementById('roomNameInput').value.trim();
    const maxPlayers = Number(document.getElementById('maxPlayersSelect').value);

    if (roomName.length < 2) {
      errBox.textContent = 'Nama room minimal 2 karakter.';
      errBox.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Membuat room...';
    try {
      const res = await window.LBRSocket.request('create_room', { roomName, maxPlayers });
      const code = res.room.roomCode;
      window.location.href = window.LBR.urlFor(`pages/waiting-room.php?code=${encodeURIComponent(code)}`);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = '🚀 Buat Room & Masuk Waiting Room';
    }
  });
})();
</script>
