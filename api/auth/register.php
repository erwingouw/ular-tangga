<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

ensure_session();
check_rate_limit('register', 40, 60);

$body = $_POST !== [] ? $_POST : read_json_body();
verify_csrf($body['csrf_token'] ?? null);

$username = trim((string)($body['username'] ?? ''));
$password = (string)($body['password'] ?? '');
$confirm  = (string)($body['confirm_password'] ?? $password);

if ($err = validate_username($username)) {
    json_response(['ok' => false, 'error' => $err], 422);
}
if ($err = validate_password($password)) {
    json_response(['ok' => false, 'error' => $err], 422);
}
if ($password !== $confirm) {
    json_response(['ok' => false, 'error' => 'Konfirmasi password tidak cocok.'], 422);
}

$pdo = get_db();

try {
    $stmt = $pdo->prepare('SELECT id FROM users WHERE username = :username LIMIT 1');
    $stmt->execute([':username' => $username]);
    if ($stmt->fetch()) {
        json_response(['ok' => false, 'error' => 'Username sudah digunakan. Pilih username lain.'], 409);
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $insert = $pdo->prepare('INSERT INTO users (username, password_hash) VALUES (:username, :password_hash)');
    $insert->execute([
        ':username' => $username,
        ':password_hash' => $hash,
    ]);

    $userId = (int)$pdo->lastInsertId();

    session_regenerate_id(true);
    $_SESSION['user_id'] = $userId;
    $_SESSION['username'] = $username;
    $_SESSION['role'] = 'PLAYER';
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

    json_response([
        'ok' => true,
        'message' => 'Registrasi berhasil! Selamat datang di LAN Board Race.',
        'user' => [
            'id' => $userId,
            'username' => $username,
        ],
        'csrf_token' => $_SESSION['csrf_token'],
        'redirect' => url_for('pages/dashboard.php'),
    ], 201);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_response(['ok' => false, 'error' => 'Username sudah digunakan. Pilih username lain.'], 409);
    }
    app_log('Register error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal mendaftarkan akun. Silakan coba lagi.'], 500);
}
