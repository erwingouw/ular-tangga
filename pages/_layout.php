<?php
declare(strict_types=1);

/**
 * Shared HTML layout helpers for LAN Board Race pages.
 */

function render_head(string $title, ?array $user = null, array $extraScripts = []): void
{
    send_security_headers(false);
    $csrf = csrf_token();
    $baseUrl = app_base_url();
    $wsPort = (int)env_val('WS_PORT', '8080');
    $publicHost = trim(env_val('APP_PUBLIC_HOST', ''));
    $wsPublicUrl = trim(env_val('WS_PUBLIC_URL', ''));
    $configJson = json_encode([
        'baseUrl' => $baseUrl,
        'wsPort' => $wsPort,
        'publicHost' => $publicHost,
        'wsPublicUrl' => $wsPublicUrl,
        'csrfToken' => $csrf,
        'user' => $user ? ['id' => (int)$user['id'], 'username' => (string)$user['username']] : null,
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    ?>
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="csrf-token" content="<?= html_escape($csrf) ?>">
  <title><?= html_escape($title) ?> — <?= html_escape(app_name()) ?></title>
  <link rel="stylesheet" href="<?= html_escape(url_for('assets/css/style.css')) ?>">
  <script>
    window.LBR_CONFIG = <?= $configJson ?>;
  </script>
</head>
<body>
<?php
}

function render_navbar(array $user, string $activeNav = ''): void
{
    $navItems = [
        ['id' => 'dashboard', 'label' => 'Dashboard', 'href' => url_for('pages/dashboard.php')],
        ['id' => 'lobby', 'label' => 'Lobby', 'href' => url_for('pages/lobby.php')],
        ['id' => 'create', 'label' => 'Buat Room', 'href' => url_for('pages/create-room.php')],
        ['id' => 'leaderboard', 'label' => 'Leaderboard', 'href' => url_for('pages/leaderboard.php')],
        ['id' => 'history', 'label' => 'Riwayat', 'href' => url_for('pages/history.php')],
        ['id' => 'profile', 'label' => 'Profil', 'href' => url_for('pages/profile.php')],
    ];
    if (($user['role'] ?? 'PLAYER') === 'ADMIN') {
        $navItems[] = ['id' => 'admin', 'label' => 'Admin Panel', 'href' => url_for('pages/admin.php')];
    }
    ?>
<header class="topbar">
  <div class="topbar-inner">
    <a href="<?= html_escape(url_for('pages/dashboard.php')) ?>" class="brand">
      <span class="brand-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2">
          <rect x="3" y="3" width="18" height="18" rx="4"/>
          <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
          <circle cx="15.5" cy="8.5" r="1.5" fill="currentColor"/>
          <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
          <circle cx="8.5" cy="15.5" r="1.5" fill="currentColor"/>
          <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor"/>
        </svg>
      </span>
      <span class="brand-text">
        <strong><?= html_escape(strtoupper(app_name())) ?></strong>
        <small><?= html_escape(strtoupper(app_subtitle())) ?></small>
      </span>
    </a>

    <button type="button" class="nav-toggle" id="navToggleBtn" aria-label="Buka menu navigasi">
      <span></span><span></span><span></span>
    </button>

    <nav class="topnav" id="topNavMenu">
      <?php foreach ($navItems as $item): ?>
        <a href="<?= html_escape($item['href']) ?>"
           class="nav-link <?= $activeNav === $item['id'] ? 'active' : '' ?>">
          <?= html_escape($item['label']) ?>
        </a>
      <?php endforeach; ?>
    </nav>

    <div class="topbar-user">
      <div class="ws-pill" id="globalWsStatus" title="Status koneksi server">
        <span class="dot dot-muted"></span>
        <span class="ws-pill-text">Siap</span>
      </div>
      <a href="<?= html_escape(url_for('pages/profile.php')) ?>" class="user-chip">
        <span class="user-avatar"><?= html_escape(strtoupper(substr($user['username'], 0, 2))) ?></span>
        <span class="user-name"><?= html_escape($user['username']) ?></span>
      </a>
      <button type="button" class="btn btn-ghost btn-sm" id="soundToggleBtn" title="Suara efek permainan">🔊</button>
      <button type="button" class="btn btn-danger-outline btn-sm" id="logoutBtn">Logout</button>
    </div>
  </div>
</header>
<?php
}

function render_footer(array $extraScripts = []): void
{
    ?>
<div id="toastContainer" class="toast-container" aria-live="polite"></div>
<script src="<?= html_escape(url_for('assets/js/sound.js')) ?>"></script>
<script src="<?= html_escape(url_for('assets/js/app.js')) ?>"></script>
<?php foreach ($extraScripts as $scriptPath): ?>
<script src="<?= html_escape(url_for($scriptPath)) ?>"></script>
<?php endforeach; ?>
</body>
</html>
<?php
}
