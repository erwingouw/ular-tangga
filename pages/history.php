<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Riwayat Pertandingan', $user);
render_navbar($user, 'history');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">📜 Riwayat Pertandingan</h1>
      <p class="page-subtitle">Catatan resmi seluruh pertandingan yang telah selesai.</p>
    </div>
    <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
      <button type="button" class="btn btn-primary btn-sm" id="filterAllBtn">Semua</button>
      <button type="button" class="btn btn-secondary btn-sm" id="filterMineBtn">Pertandingan Saya</button>
    </div>
  </section>

  <section class="card">
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Kode Room</th>
            <th>Nama Room</th>
            <th>Tanggal Selesai</th>
            <th>Jumlah Pemain</th>
            <th>Pemenang</th>
            <th>Hasil Akhir</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody id="historyTableBody">
          <tr><td colspan="7" style="color:var(--text-secondary);">Memuat riwayat pertandingan...</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</main>

<div class="modal-backdrop" id="matchDetailModal" role="dialog" aria-modal="true">
  <div class="modal-card" style="max-width:640px; text-align:left;">
    <div class="card-header">
      <h2 class="card-title" id="detailModalTitle">Detail Pertandingan</h2>
      <button type="button" class="btn btn-ghost btn-sm" id="closeDetailModalBtn">✕</button>
    </div>
    <div id="detailModalContent" style="max-height:60vh; overflow-y:auto;"></div>
  </div>
</div>

<?php render_footer(); ?>
<script>
(() => {
  const tbody = document.getElementById('historyTableBody');
  const allBtn = document.getElementById('filterAllBtn');
  const mineBtn = document.getElementById('filterMineBtn');
  const detailModal = document.getElementById('matchDetailModal');
  const detailContent = document.getElementById('detailModalContent');
  let mineOnly = false;

  async function loadHistory() {
    try {
      const res = await window.LBR.apiFetch(`api/history/matches.php?limit=50&mine=${mineOnly ? '1' : '0'}`);
      const rows = res.matches || [];
      tbody.innerHTML = '';

      if (rows.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 7;
        td.style.color = 'var(--text-secondary)';
        td.textContent = 'Belum ada riwayat pertandingan.';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      rows.forEach((m) => {
        const tr = document.createElement('tr');

        const tdCode = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = 'room-code-pill';
        pill.style.fontSize = '0.78rem';
        pill.textContent = m.room_code;
        tdCode.appendChild(pill);

        const tdName = document.createElement('td');
        tdName.textContent = m.room_name;

        const tdDate = document.createElement('td');
        tdDate.textContent = window.LBR.formatDateTime(m.finished_at);

        const tdPlayers = document.createElement('td');
        tdPlayers.textContent = `${m.total_players} pemain`;

        const tdWinner = document.createElement('td');
        tdWinner.style.fontWeight = '700';
        tdWinner.textContent = `🏆 ${m.winner_username}`;

        const tdResult = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = m.is_winner ? 'badge badge-finished' : 'badge badge-waiting';
        badge.textContent = m.is_winner ? 'Menang' : `Selesai (${m.turn_number} giliran)`;
        tdResult.appendChild(badge);

        const tdAction = document.createElement('td');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-secondary btn-sm';
        btn.textContent = 'Lihat';
        btn.addEventListener('click', () => openMatchDetail(m.game_session_id));
        tdAction.appendChild(btn);

        tr.append(tdCode, tdName, tdDate, tdPlayers, tdWinner, tdResult, tdAction);
        tbody.appendChild(tr);
      });
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  async function openMatchDetail(sessionId) {
    try {
      const res = await window.LBR.apiFetch(`api/history/matches.php?session_id=${encodeURIComponent(sessionId)}`);
      document.getElementById('detailModalTitle').textContent = `${res.match.room_name} (${res.match.room_code})`;
      detailContent.innerHTML = '';

      const summary = document.createElement('p');
      summary.style.color = 'var(--text-secondary)';
      summary.textContent = `Pemenang: ${res.match.winner_username} • Total Pemain: ${res.match.total_players} • Total Giliran: ${res.match.turn_number}`;
      detailContent.appendChild(summary);

      const h3 = document.createElement('h4');
      h3.textContent = 'Posisi Akhir Pemain';
      detailContent.appendChild(h3);

      res.players.forEach((p) => {
        const row = document.createElement('div');
        row.className = 'roster-row';
        row.style.marginBottom = '0.35rem';
        const left = document.createElement('span');
        left.textContent = `#${p.seat_number} ${p.username}`;
        const right = document.createElement('strong');
        right.textContent = `Petak ${p.position}/30`;
        row.append(left, right);
        detailContent.appendChild(row);
      });

      const h3Moves = document.createElement('h4');
      h3Moves.textContent = 'Log Dadu Terakhir';
      detailContent.appendChild(h3Moves);

      res.recent_moves.forEach((mv) => {
        const item = document.createElement('div');
        item.className = 'move-feed-item';
        item.style.marginBottom = '0.3rem';
        item.textContent = `Turn ${mv.turn_number}: ${mv.username} lempar ${mv.dice_value} (${mv.previous_position} → ${mv.new_position})`;
        detailContent.appendChild(item);
      });

      detailModal.classList.add('open');
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  allBtn.addEventListener('click', () => {
    mineOnly = false;
    allBtn.className = 'btn btn-primary btn-sm';
    mineBtn.className = 'btn btn-secondary btn-sm';
    loadHistory();
  });
  mineBtn.addEventListener('click', () => {
    mineOnly = true;
    mineBtn.className = 'btn btn-primary btn-sm';
    allBtn.className = 'btn btn-secondary btn-sm';
    loadHistory();
  });
  document.getElementById('closeDetailModalBtn').addEventListener('click', () => {
    detailModal.classList.remove('open');
  });

  loadHistory();
})();
</script>
