<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = current_user();
if ($user !== null && ($user['role'] ?? 'PLAYER') === 'ADMIN') {
    header('Location: ' . url_for('pages/admin.php'));
    exit;
}

render_head('Login Admin');
?>
<main class="auth-shell">
  <section class="auth-card" style="border-color: rgba(245, 158, 11, 0.42);">
    <div class="auth-brand">
      <span class="brand-badge" aria-hidden="true" style="background: linear-gradient(135deg, #f59e0b, #a855f7);">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.2">
          <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z"/>
          <path d="M9 12l2 2 4-4"/>
        </svg>
      </span>
      <h1>ADMIN CONTROL LOGIN</h1>
      <p>Masuk sebagai Admin untuk mengatur target pemenang per room</p>
    </div>

    <div id="adminErrorBox" class="alert alert-error" style="display:none;"></div>

    <form id="adminLoginForm" novalidate>
      <div class="form-group">
        <label class="form-label" for="adminUsernameInput">Username Admin</label>
        <input class="form-control" id="adminUsernameInput" name="username" type="text"
               autocomplete="username" required placeholder="Contoh: admin">
      </div>
      <div class="form-group">
        <label class="form-label" for="adminPasswordInput">Password Admin</label>
        <input class="form-control" id="adminPasswordInput" name="password" type="password"
               autocomplete="current-password" required placeholder="Masukkan password admin">
      </div>
      <button type="submit" class="btn btn-amber btn-lg" id="adminSubmitBtn" style="width:100%;">
        🛡️ Masuk ke Admin Panel
      </button>
    </form>

    <p style="text-align:center; margin-top:1.25rem; color:var(--text-secondary); font-size:0.88rem;">
      Bukan admin?
      <a href="<?= html_escape(url_for('pages/login.php')) ?>">Kembali ke Login Pemain</a>
    </p>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  const form = document.getElementById('adminLoginForm');
  const errBox = document.getElementById('adminErrorBox');
  const btn = document.getElementById('adminSubmitBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';

    const username = document.getElementById('adminUsernameInput').value.trim();
    const password = document.getElementById('adminPasswordInput').value;

    if (!username || !password) {
      errBox.textContent = 'Username dan password admin wajib diisi.';
      errBox.style.display = 'block';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Memverifikasi Admin...';
    try {
      const res = await window.LBR.apiFetch('api/admin/login.php', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      window.location.href = res.redirect || window.LBR.urlFor('pages/admin.php');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
      btn.disabled = false;
      btn.textContent = '🛡️ Masuk ke Admin Panel';
    }
  });
})();
</script>
