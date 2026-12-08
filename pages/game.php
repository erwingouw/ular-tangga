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

render_head("Game Board {$roomCode}", $user);
render_navbar($user, 'lobby');
?>
<main class="page-container">
  <section class="page-header" style="margin-bottom:1rem;">
    <div>
      <div style="display:flex; align-items:center; gap:0.65rem; flex-wrap:wrap;">
        <h1 class="page-title" id="roomNameTitle">Ular Tangga Multiplayer</h1>
        <span class="room-code-pill"><?= html_escape($roomCode) ?></span>
        <span class="badge badge-playing" id="roomStatusBadge">MEMUAT</span>
      </div>
      <p class="page-subtitle" id="lastDiceSummary">Menunggu lemparan dadu dari server...</p>
    </div>

    <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
      <button type="button" class="btn btn-success" id="startGameFromBoardBtn" style="display:none;">
        ▶ Mulai Permainan
      </button>
      <button type="button" class="btn btn-danger-outline" id="leaveRoomBtn">Keluar Room</button>
    </div>
  </section>

  <div id="reconnectAlert" class="alert alert-warning" style="display:none;">
    Koneksi WebSocket terputus. Mencoba menghubungkan ulang secara otomatis (exponential backoff)...
  </div>

  <div class="game-layout">
    <!-- Left / Main Board Column -->
    <div class="board-column">
      <div class="turn-banner" id="turnBanner">
        <div>
          <div style="font-size:1.05rem; font-weight:800;" id="turnStatusTitle">Menghubungkan ke arena...</div>
          <div style="font-size:0.84rem; color:var(--text-secondary);" id="turnStatusSub">Sinkronisasi posisi bidak dengan server...</div>
        </div>

        <div class="dice-widget">
          <div class="dice-box" id="diceBox" aria-label="Dadu"></div>
          <button type="button" class="btn btn-primary btn-lg" id="rollDiceBtn" disabled>
            🎲 Lempar Dadu
          </button>
        </div>
      </div>

      <section class="board-shell">
        <div class="start-zone">
          <div class="start-label">🏁 START (Petak 0) → Menuju Petak 1</div>
          <div class="tile-tokens" id="tileTokens_0"></div>
        </div>

        <div class="board-grid" id="boardGrid"></div>
      </section>

      <section class="card">
        <div class="card-header" style="margin-bottom:0.6rem; padding-bottom:0.5rem;">
          <h2 class="card-title">📝 Log Langkah Terbaru</h2>
        </div>
        <div class="move-feed" id="moveFeed">
          <div class="move-feed-item">Menunggu aktivitas permainan...</div>
        </div>
      </section>
    </div>

    <!-- Right Sidebar: Players + Room Chat -->
    <aside class="side-column">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">👥 Pemain &amp; Posisi</h2>
          <span class="badge badge-waiting" id="roomPlayerCountBadge">0 / 20</span>
        </div>
        <div class="roster-list" id="playerRosterList"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">💬 Room Chat</h2>
        </div>
        <div class="chat-box">
          <div class="chat-messages" id="chatMessages"></div>
          <form class="chat-form" id="chatForm">
            <input class="form-control" id="chatInput" type="text" maxlength="500"
                   placeholder="Kirim pesan (maks 500 karakter)...">
            <button type="submit" class="btn btn-primary">Kirim</button>
          </form>
        </div>
      </section>
    </aside>
  </div>
</main>

<div class="modal-backdrop" id="victoryModal" role="dialog" aria-modal="true" aria-labelledby="victoryTitle">
  <div class="modal-card">
    <div style="font-size:3rem; margin-bottom:0.35rem;">🏆</div>
    <h2 id="victoryTitle" style="margin:0; font-size:1.6rem;">PEMENANG DITEMUKAN!</h2>
    <p id="victoryWinnerName" style="font-size:1.4rem; font-weight:900; color:var(--accent-amber); margin:0.5rem 0;"></p>
    <p id="victoryInfoText" style="color:var(--text-secondary); font-size:0.92rem; margin-bottom:1.4rem;"></p>
    <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.75rem;">
      <a href="<?= html_escape(url_for('pages/leaderboard.php')) ?>" class="btn btn-amber">Lihat Leaderboard</a>
      <a href="<?= html_escape(url_for('pages/lobby.php')) ?>" class="btn btn-primary">Kembali ke Lobby</a>
      <button type="button" class="btn btn-secondary" id="closeVictoryModalBtn">Tutup</button>
    </div>
  </div>
</div>

<?php render_footer(['assets/js/ws-client.js', 'assets/js/board.js']); ?>
<script>
(() => {
  const roomCode = <?= json_encode($roomCode) ?>;
  window.LBRBoardGame.init(roomCode);
})();
</script>
