<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only.');
}

require_once dirname(__DIR__) . '/api/config.php';

$username = trim((string)($argv[1] ?? 'admin'));
$password = (string)($argv[2] ?? '');

if ($err = validate_username($username)) {
    fwrite(STDERR, "[ERROR] {$err}\n");
    exit(1);
}
if ($err = validate_password($password)) {
    fwrite(STDERR, "[ERROR] {$err}\nUsage: php scripts/create-admin.php <username> <password>\n");
    exit(1);
}

$pdo = get_db();
$hash = password_hash($password, PASSWORD_DEFAULT);

$stmt = $pdo->prepare('SELECT id FROM users WHERE username = :u LIMIT 1');
$stmt->execute([':u' => $username]);
$existing = $stmt->fetch();

if ($existing) {
    $upd = $pdo->prepare("UPDATE users SET password_hash = :h, role = 'ADMIN' WHERE id = :id");
    $upd->execute([':h' => $hash, ':id' => (int)$existing['id']]);
    echo "[OK] Akun '{$username}' diperbarui menjadi ADMIN.\n";
} else {
    $ins = $pdo->prepare("INSERT INTO users (username, password_hash, role) VALUES (:u, :h, 'ADMIN')");
    $ins->execute([':u' => $username, ':h' => $hash]);
    echo "[OK] Akun ADMIN '{$username}' berhasil dibuat.\n";
}
