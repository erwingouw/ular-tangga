<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Profil Pemain', $user);
render_navbar($user, 'profile');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">Profil Pemain</h1>
      <p class="page-subtitle">Statistik pribadi dan pengaturan keamanan akun.</p>
    </div>
  </section>

  <section class="grid-4" style="margin-bottom:1.25rem;">
    <div class="stat-card">
      <div class="stat-label">Username</div>
      <div class="stat-value" style="font-size:1.35rem;" id="profUsername"><?= html_escape($user['username']) ?></div>
      <div style="font-size:0.78rem; color:var(--text-secondary);" id="profJoinedAt">Bergabung: -</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Main</div>
      <div class="stat-value" id="profMatches">0</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Menang / Win Rate</div>
      <div class="stat-value" id="profWins">0 (0%)</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Lemparan / Rata-rata</div>
      <div class="stat-value" id="profRolls">0 (0)</div>
    </div>
  </section>

  <section class="grid-2">
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🔐 Ganti Password</h2>
      </div>
      <div id="pwdMsgBox" class="alert" style="display:none;"></div>
      <form id="changePasswordForm">
        <div class="form-group">
          <label class="form-label" for="currentPwdInput">Password Saat Ini</label>
          <input class="form-control" id="currentPwdInput" type="password" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="newPwdInput">Password Baru (min. 8 karakter)</label>
          <input class="form-control" id="newPwdInput" type="password" minlength="8" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="confirmPwdInput">Konfirmasi Password Baru</label>
          <input class="form-control" id="confirmPwdInput" type="password" minlength="8" required>
        </div>
        <button type="submit" class="btn btn-primary" id="savePwdBtn">Simpan Password Baru</button>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🏁 10 Pertandingan Terakhir</h2>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Room</th>
              <th>Posisi</th>
              <th>Pemenang</th>
              <th>Hasil</th>
            </tr>
          </thead>
          <tbody id="profMatchesBody">
            <tr><td colspan="4" style="color:var(--text-secondary);">Memuat...</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  async function loadProfile() {
    try {
      const res = await window.LBR.apiFetch('api/player/profile.php');
      document.getElementById('profUsername').textContent = res.profile.username;
      document.getElementById('profJoinedAt').textContent = `Bergabung: ${window.LBR.formatDateTime(res.profile.created_at)}`;
      document.getElementById('profMatches').textContent = String(res.stats.total_matches);
      document.getElementById('profWins').textContent = `${res.stats.total_wins} (${res.stats.win_rate}%)`;
      document.getElementById('profRolls').textContent = `${res.stats.total_rolls} (${res.stats.avg_dice})`;

      const tbody = document.getElementById('profMatchesBody');
      tbody.innerHTML = '';
      const list = res.recent_matches || [];
      if (list.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 4;
        td.style.color = 'var(--text-secondary)';
        td.textContent = 'Belum ada pertandingan selesai.';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      list.forEach((m) => {
        const tr = document.createElement('tr');
        [
          `${m.room_code}`,
          `${m.final_position}/30`,
          m.winner_username,
          Number(m.is_winner) === 1 ? '🏆 Menang' : 'Selesai',
        ].forEach((val) => {
          const td = document.createElement('td');
          td.textContent = val;
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = document.getElementById('pwdMsgBox');
    const btn = document.getElementById('savePwdBtn');
    box.style.display = 'none';

    const current_password = document.getElementById('currentPwdInput').value;
    const new_password = document.getElementById('newPwdInput').value;
    const confirm_password = document.getElementById('confirmPwdInput').value;

    btn.disabled = true;
    try {
      const res = await window.LBR.apiFetch('api/player/profile.php', {
        method: 'POST',
        body: JSON.stringify({ current_password, new_password, confirm_password }),
      });
      box.className = 'alert alert-success';
      box.textContent = res.message;
      box.style.display = 'block';
      e.target.reset();
    } catch (err) {
      box.className = 'alert alert-error';
      box.textContent = err.message;
      box.style.display = 'block';
    } finally {
      btn.disabled = false;
    }
  });

  loadProfile();
})();
</script>
