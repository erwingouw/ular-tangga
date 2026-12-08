<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

redirect_if_authenticated();
render_head('Daftar Akun Baru');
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
      <h1>BUAT AKUN PEMAIN</h1>
      <p>Daftar sekali untuk bermain hingga 20 pemain via Wi-Fi / LAN</p>
    </div>

    <div id="regErrorBox" class="alert alert-error" style="display:none;"></div>

    <form id="registerForm" novalidate>
      <div class="form-group">
        <label class="form-label" for="usernameInput">Username</label>
        <input class="form-control" id="usernameInput" name="username" type="text"
               minlength="3" maxlength="30" pattern="[A-Za-z0-9_]{3,30}" autocomplete="username" required
               placeholder="3-30 karakter (huruf, angka, _)">
        <div class="form-hint">Hanya huruf, angka, dan underscore (_).</div>
      </div>
      <div class="form-group">
        <label class="form-label" for="passwordInput">Password</label>
        <input class="form-control" id="passwordInput" name="password" type="password"
               minlength="8" autocomplete="new-password" required
               placeholder="Minimal 8 karakter">
      </div>
      <div class="form-group">
        <label class="form-label" for="confirmPasswordInput">Konfirmasi Password</label>
        <input class="form-control" id="confirmPasswordInput" name="confirm_password" type="password"
               minlength="8" autocomplete="new-password" required
               placeholder="Ulangi password">
      </div>
      <button type="submit" class="btn btn-primary btn-lg" id="submitBtn" style="width:100%;">
        Daftar &amp; Mulai Bermain
      </button>
    </form>

    <p style="text-align:center; margin-top:1.25rem; color:var(--text-secondary); font-size:0.9rem;">
      Sudah punya akun?
      <a href="<?= html_escape(url_for('pages/login.php')) ?>">Masuk di sini</a>
    </p>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  const form = document.getElementById('registerForm');
  const errBox = document.getElementById('regErrorBox');
  const submitBtn = document.getElementById('submitBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';

    const username = document.getElementById('usernameInput').value.trim();
    const password = document.getElementById('passwordInput').value;
    const confirmPassword = document.getElementById('confirmPasswordInput').value;

    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
      errBox.textContent = 'Username harus 3-30 karakter (huruf, angka, atau underscore).';
      errBox.style.display = 'block';
      return;
    }
    if (password.length < 8) {
      errBox.textContent = 'Password minimal harus 8 karakter.';
      errBox.style.display = 'block';
      return;
    }
    if (password !== confirmPassword) {
      errBox.textContent = 'Konfirmasi password tidak cocok.';
      errBox.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Mendaftarkan akun...';
    try {
      const res = await window.LBR.apiFetch('api/auth/register.php', {
        method: 'POST',
        body: JSON.stringify({ username, password, confirm_password: confirmPassword }),
      });
      window.location.href = res.redirect || window.LBR.urlFor('pages/dashboard.php');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Daftar & Mulai Bermain';
    }
  });
})();
</script>
