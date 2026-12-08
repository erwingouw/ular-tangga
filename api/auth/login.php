<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

ensure_session();
check_rate_limit('login', 50, 60);

$body = $_POST !== [] ? $_POST : read_json_body();
verify_csrf($body['csrf_token'] ?? null);

$username = trim((string)($body['username'] ?? ''));
$password = (string)($body['password'] ?? '');

if ($username === '' || $password === '') {
    json_response(['ok' => false, 'error' => 'Username dan password wajib diisi.'], 422);
}

$pdo = get_db();

try {
    $stmt = $pdo->prepare('SELECT id, username, password_hash, role FROM users WHERE username = :username LIMIT 1');
    $stmt->execute([':username' => $username]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        json_response(['ok' => false, 'error' => 'Username atau password salah.'], 401);
    }

    if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
        $newHash = password_hash($password, PASSWORD_DEFAULT);
        $upd = $pdo->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
        $upd->execute([':hash' => $newHash, ':id' => (int)$user['id']]);
    }

    $role = (string)($user['role'] ?? 'PLAYER');
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int)$user['id'];
    $_SESSION['username'] = (string)$user['username'];
    $_SESSION['role'] = $role;
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

    json_response([
        'ok' => true,
        'message' => 'Login berhasil.',
        'user' => [
            'id' => (int)$user['id'],
            'username' => (string)$user['username'],
            'role' => $role,
        ],
        'csrf_token' => $_SESSION['csrf_token'],
        'redirect' => url_for($role === 'ADMIN' ? 'pages/admin.php' : 'pages/dashboard.php'),
    ]);
} catch (PDOException $e) {
    app_log('Login error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Terjadi kesalahan saat memproses login.'], 500);
}
