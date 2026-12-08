<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

redirect_if_authenticated();
render_head('Login Pemain');
?>
<main class="auth-shell">
  <section class="auth-card">
    <div class="auth-brand">
      <span class="brand-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.2">
          <rect x="3" y="3" width="18" height="18" rx="4"/>
          <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
          <circle cx="15.5" cy="8.5" r="1.5" fill="currentColor"/>
          <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
          <circle cx="8.5" cy="15.5" r="1.5" fill="currentColor"/>
          <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor"/>
        </svg>
      </span>
      <h1><?= html_escape(strtoupper(app_name())) ?></h1>
      <p><?= html_escape(app_subtitle()) ?> • Masuk untuk bergabung ke arena permainan</p>
    </div>

    <div id="authErrorBox" class="alert alert-error" style="display:none;"></div>

    <form id="loginForm" novalidate>
      <div class="form-group">
        <label class="form-label" for="usernameInput">Username</label>
        <input class="form-control" id="usernameInput" name="username" type="text"
               minlength="3" maxlength="30" autocomplete="username" required
               placeholder="Contoh: pemain_01">
      </div>
      <div class="form-group">
        <label class="form-label" for="passwordInput">Password</label>
        <input class="form-control" id="passwordInput" name="password" type="password"
               minlength="8" autocomplete="current-password" required
               placeholder="Minimal 8 karakter">
      </div>
      <button type="submit" class="btn btn-primary btn-lg" id="submitBtn" style="width:100%;">
        Masuk ke Dashboard
      </button>
    </form>

    <p style="text-align:center; margin-top:1.25rem; color:var(--text-secondary); font-size:0.9rem;">
      Belum punya akun?
      <a href="<?= html_escape(url_for('pages/register.php')) ?>">Daftar akun baru</a>
    </p>
    <p style="text-align:center; margin-top:0.5rem; color:var(--text-muted); font-size:0.82rem;">
      Pengelola arena? <a href="<?= html_escape(url_for('pages/admin-login.php')) ?>">Login Admin</a>
    </p>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  const form = document.getElementById('loginForm');
  const errBox = document.getElementById('authErrorBox');
  const submitBtn = document.getElementById('submitBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';

    const username = document.getElementById('usernameInput').value.trim();
    const password = document.getElementById('passwordInput').value;

    if (!username || !password) {
      errBox.textContent = 'Username dan password wajib diisi.';
      errBox.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Memeriksa akun...';
    try {
      const res = await window.LBR.apiFetch('api/auth/login.php', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      window.location.href = res.redirect || window.LBR.urlFor('pages/dashboard.php');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Masuk ke Dashboard';
    }
  });
})();
</script>
