<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_admin_page();
render_head('Admin Control Panel', $user);
render_navbar($user, 'admin');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">🛡️ Admin Control Panel</h1>
      <p class="page-subtitle">Pilih room yang sedang berjalan atau menunggu, lalu tentukan nomor Player (#1–#20) yang akan menang.</p>
    </div>
    <div style="display:flex; gap:0.65rem; align-items:center; flex-wrap:wrap;">
      <input class="form-control" id="roomFilterInput" type="text" maxlength="6"
             placeholder="Cari kode room..." style="width:170px; text-transform:uppercase;">
      <button type="button" class="btn btn-secondary" id="refreshAdminRoomsBtn">↻ Segarkan</button>
    </div>
  </section>

  <div class="alert alert-info">
    <strong>Cara Kerja:</strong> Setiap room dapat diatur secara terpisah. Jika target pemenang ditetapkan ke <strong>Player #N</strong> (misal Player #3), dadu server akan langsung mengarahkan Player #N di room tersebut menuju petak FINISH (30) pada lemparan-lemparan berikutnya. Pilih <strong>Mode Acak Normal</strong> untuk mengembalikan ke acak murni.
  </div>

  <section id="adminRoomsList" style="display:flex; flex-direction:column; gap:1rem;">
    <div class="card"><p style="color:var(--text-secondary); margin:0;">Memuat daftar room...</p></div>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  const container = document.getElementById('adminRoomsList');
  const filterInput = document.getElementById('roomFilterInput');
  let cachedRooms = [];

  async function loadRooms() {
    try {
      const res = await window.LBR.apiFetch('api/admin/rooms.php');
      cachedRooms = res.rooms || [];
      renderRooms();
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  async function saveWinnerTarget(roomCode, seatValue, btnEl) {
    if (btnEl) btnEl.disabled = true;
    try {
      const res = await window.LBR.apiFetch('api/admin/set-winner.php', {
        method: 'POST',
        body: JSON.stringify({
          room_code: roomCode,
          forced_winner_seat: seatValue === '' ? null : Number(seatValue),
        }),
      });
      window.LBR.showToast(res.message, 'success');
      await loadRooms();
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function renderRooms() {
    const query = filterInput.value.trim().toUpperCase();
    const filtered = query
      ? cachedRooms.filter((r) => r.room_code.includes(query) || r.room_name.toUpperCase().includes(query))
      : cachedRooms;

    container.innerHTML = '';
    if (filtered.length === 0) {
      const card = document.createElement('div');
      card.className = 'card';
      const p = document.createElement('p');
      p.style.color = 'var(--text-secondary)';
      p.style.margin = '0';
      p.textContent = 'Tidak ada room aktif atau baru selesai yang cocok.';
      card.appendChild(p);
      container.appendChild(card);
      return;
    }

    filtered.forEach((r) => {
      const card = document.createElement('article');
      card.className = 'card';

      const header = document.createElement('div');
      header.className = 'card-header';
      header.style.flexWrap = 'wrap';

      const titleGroup = document.createElement('div');
      titleGroup.style.display = 'flex';
      titleGroup.style.alignItems = 'center';
      titleGroup.style.gap = '0.6rem';
      titleGroup.style.flexWrap = 'wrap';

      const codePill = document.createElement('span');
      codePill.className = 'room-code-pill';
      codePill.textContent = r.room_code;

      const title = document.createElement('strong');
      title.style.fontSize = '1.08rem';
      title.textContent = r.room_name;

      const statusBadge = document.createElement('span');
      statusBadge.className = 'badge ' + (
        r.status === 'WAITING' ? 'badge-waiting' :
        r.status === 'PLAYING' ? 'badge-playing' : 'badge-finished'
      );
      statusBadge.textContent = r.status;

      const modeBadge = document.createElement('span');
      modeBadge.className = r.forced_winner_seat ? 'badge badge-host' : 'badge badge-online';
      modeBadge.textContent = r.forced_winner_seat
        ? `🎯 Target: Player #${r.forced_winner_seat}`
        : '🎲 Mode Acak Normal';

      titleGroup.append(codePill, title, statusBadge, modeBadge);

      const metaRight = document.createElement('div');
      metaRight.style.fontSize = '0.84rem';
      metaRight.style.color = 'var(--text-secondary)';
      metaRight.textContent = `Host: ${r.host_username} • ${r.players.length}/${r.max_players} Pemain`;

      header.append(titleGroup, metaRight);
      card.appendChild(header);

      // Controls row (for WAITING / PLAYING)
      if (r.status !== 'FINISHED') {
        const ctrlRow = document.createElement('div');
        ctrlRow.style.display = 'flex';
        ctrlRow.style.flexWrap = 'wrap';
        ctrlRow.style.gap = '0.75rem';
        ctrlRow.style.alignItems = 'flex-end';
        ctrlRow.style.marginBottom = '1rem';

        const selectWrap = document.createElement('div');
        selectWrap.style.flex = '1';
        selectWrap.style.minWidth = '240px';

        const lbl = document.createElement('label');
        lbl.className = 'form-label';
        lbl.textContent = `Pilih Pemenang untuk Room ${r.room_code} (berdasarkan Nomor Player):`;

        const select = document.createElement('select');
        select.className = 'form-control';

        const optNone = document.createElement('option');
        optNone.value = '';
        optNone.textContent = '🎲 Mode Acak Normal (Fair RNG)';
        select.appendChild(optNone);

        const playerBySeat = new Map(r.players.map((p) => [p.seat_number, p]));
        for (let seat = 1; seat <= r.max_players; seat += 1) {
          const opt = document.createElement('option');
          opt.value = String(seat);
          const p = playerBySeat.get(seat);
          opt.textContent = p
            ? `Player #${seat} — ${p.username} (Petak ${p.position}/30, ${p.connection_status})`
            : `Player #${seat} — (Belum terisi)`;
          if (r.forced_winner_seat === seat) {
            opt.selected = true;
          }
          select.appendChild(opt);
        }

        selectWrap.append(lbl, select);

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-amber';
        saveBtn.textContent = '💾 Simpan Target';
        saveBtn.addEventListener('click', () => saveWinnerTarget(r.room_code, select.value, saveBtn));

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'btn btn-secondary';
        resetBtn.textContent = 'Reset Acak';
        resetBtn.disabled = r.forced_winner_seat === null;
        resetBtn.addEventListener('click', () => saveWinnerTarget(r.room_code, '', resetBtn));

        ctrlRow.append(selectWrap, saveBtn, resetBtn);
        card.appendChild(ctrlRow);
      }

      // Players table inside this room
      const seatGrid = document.createElement('div');
      seatGrid.className = 'player-seat-grid';
      if (r.players.length === 0) {
        const emptyP = document.createElement('p');
        emptyP.style.color = 'var(--text-secondary)';
        emptyP.textContent = 'Belum ada pemain di room ini.';
        seatGrid.appendChild(emptyP);
      } else {
        r.players.forEach((p) => {
          const item = document.createElement('div');
          item.className = 'seat-card';
          if (r.forced_winner_seat === p.seat_number) {
            item.style.borderColor = 'rgba(245, 158, 11, 0.75)';
            item.style.background = 'rgba(245, 158, 11, 0.08)';
          }

          const left = document.createElement('div');
          left.style.display = 'flex';
          left.style.alignItems = 'center';
          left.style.gap = '0.5rem';

          const swatch = document.createElement('span');
          swatch.className = 'seat-swatch';
          swatch.style.backgroundColor = p.player_color;

          const text = document.createElement('div');
          const nm = document.createElement('div');
          nm.style.fontWeight = '700';
          nm.textContent = `Player #${p.seat_number}: ${p.username}` + (r.forced_winner_seat === p.seat_number ? ' 🎯' : '');
          const sub = document.createElement('div');
          sub.style.fontSize = '0.75rem';
          sub.style.color = 'var(--text-secondary)';
          sub.textContent = `Petak ${p.position}/30 • ${p.connection_status}`;
          text.append(nm, sub);

          left.append(swatch, text);
          item.appendChild(left);

          if (r.status !== 'FINISHED') {
            const pickBtn = document.createElement('button');
            pickBtn.type = 'button';
            pickBtn.className = r.forced_winner_seat === p.seat_number ? 'btn btn-amber btn-sm' : 'btn btn-ghost btn-sm';
            pickBtn.textContent = r.forced_winner_seat === p.seat_number ? 'Dipilih' : 'Menangkan';
            pickBtn.addEventListener('click', () => saveWinnerTarget(r.room_code, p.seat_number, pickBtn));
            item.appendChild(pickBtn);
          }

          seatGrid.appendChild(item);
        });
      }
      card.appendChild(seatGrid);
      container.appendChild(card);
    });
  }

  document.getElementById('refreshAdminRoomsBtn').addEventListener('click', loadRooms);
  filterInput.addEventListener('input', renderRooms);
  loadRooms();
  setInterval(loadRooms, 6000);
})();
</script>
