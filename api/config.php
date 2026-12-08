<?php
declare(strict_types=1);

/**
 * LAN BOARD RACE — Core PHP Configuration, Security, DB & Token Helpers
 */

define('APP_ROOT', dirname(__DIR__));

/**
 * Load environment variables from .env without overriding existing process env.
 */
function load_env_file(string $path): void
{
    if (!is_file($path) || !is_readable($path)) {
        return;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ($key === '') {
            continue;
        }
        if (
            (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'"))
        ) {
            $val = substr($val, 1, -1);
        }
        if (!array_key_exists($key, $_ENV) && getenv($key) === false) {
            $_ENV[$key] = $val;
        }
    }
}

load_env_file(APP_ROOT . '/.env');

function env_val(string $key, string $default = ''): string
{
    if (array_key_exists($key, $_ENV)) {
        return (string)$_ENV[$key];
    }
    $v = getenv($key);
    return $v !== false ? (string)$v : $default;
}

function app_name(): string
{
    $name = trim(env_val('APP_NAME', 'Ular Tangga Multiplayer'));
    return $name !== '' ? $name : 'Ular Tangga Multiplayer';
}

function app_subtitle(): string
{
    $sub = trim(env_val('APP_SUBTITLE', '20 Players Edition'));
    return $sub !== '' ? $sub : '20 Players Edition';
}

/**
 * Configure error logging safely (never leak stack traces or DB credentials to browser).
 */
ini_set('display_errors', '0');
ini_set('log_errors', '1');
$logDir = APP_ROOT . '/logs';
if (!is_dir($logDir)) {
    @mkdir($logDir, 0750, true);
}
if (is_dir($logDir) && is_writable($logDir)) {
    ini_set('error_log', $logDir . '/php-error.log');
}

function app_log(string $message, array $context = []): void
{
    $line = '[' . gmdate('Y-m-d H:i:s') . ' UTC] ' . $message;
    if ($context !== []) {
        $line .= ' ' . json_encode($context, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
    error_log($line);
}

/**
 * Compute dynamic base URL path (works for /ular-tangga, /lan-board-race, or /).
 */
function app_base_url(): string
{
    static $base = null;
    if ($base !== null) {
        return $base;
    }
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '');
    foreach (['/pages/', '/api/auth/', '/api/player/', '/api/room/', '/api/history/', '/api/'] as $marker) {
        $pos = strpos($script, $marker);
        if ($pos !== false) {
            $base = rtrim(substr($script, 0, $pos), '/');
            return $base;
        }
    }
    $dir = str_replace('\\', '/', dirname($script));
    $base = ($dir === '/' || $dir === '.') ? '' : rtrim($dir, '/');
    return $base;
}

function url_for(string $path): string
{
    $base = app_base_url();
    $clean = '/' . ltrim($path, '/');
    return ($base === '' ? '' : $base) . $clean;
}

/**
 * Start hardened PHP session.
 */
function ensure_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $isHttps = (
        (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
        (($_SERVER['SERVER_PORT'] ?? '') === '443')
    );
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');

    $cookiePath = app_base_url();
    if ($cookiePath === '') {
        $cookiePath = '/';
    }

    session_name('LBR_SESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => $cookiePath,
        'domain' => '',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function send_security_headers(bool $isApi = false): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
    if ($isApi) {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    }
}

function json_response(array $payload, int $status = 200): never
{
    send_security_headers(true);
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        json_response(['ok' => false, 'error' => 'Format JSON tidak valid.'], 400);
    }
    return $decoded;
}

/**
 * CSRF protection for session-authenticated state-changing endpoints.
 */
function csrf_token(): string
{
    ensure_session();
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function verify_csrf(?string $providedToken = null): void
{
    ensure_session();
    $sessionToken = $_SESSION['csrf_token'] ?? '';
    $token = $providedToken ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($_POST['csrf_token'] ?? ''));
    if (!is_string($token) || !is_string($sessionToken) || $sessionToken === '' || !hash_equals($sessionToken, $token)) {
        json_response(['ok' => false, 'error' => 'Sesi keamanan (CSRF) tidak valid. Muat ulang halaman dan coba lagi.'], 403);
    }
}

/**
 * Simple file-based rate limiter per IP + action (no external service needed).
 */
function check_rate_limit(string $action, int $maxRequests = 60, int $windowSeconds = 60): void
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
    $key = hash('sha256', $action . '|' . $ip);
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'lbr_ratelimit';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $file = $dir . DIRECTORY_SEPARATOR . $key . '.json';
    $now = time();
    $fp = @fopen($file, 'c+');
    if ($fp === false) {
        return;
    }
    if (flock($fp, LOCK_EX)) {
        $raw = stream_get_contents($fp);
        $timestamps = [];
        if ($raw !== false && $raw !== '') {
            $parsed = json_decode($raw, true);
            if (is_array($parsed)) {
                $timestamps = array_values(array_filter(
                    $parsed,
                    static fn($ts): bool => is_int($ts) && ($now - $ts) < $windowSeconds
                ));
            }
        }
        if (count($timestamps) >= $maxRequests) {
            flock($fp, LOCK_UN);
            fclose($fp);
            json_response(['ok' => false, 'error' => 'Terlalu banyak permintaan. Coba lagi dalam beberapa saat.'], 429);
        }
        $timestamps[] = $now;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($timestamps));
        fflush($fp);
        flock($fp, LOCK_UN);
    }
    fclose($fp);
}

/**
 * PDO MySQL singleton connection.
 */
function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = env_val('DB_HOST', '127.0.0.1');
    $port = env_val('DB_PORT', '3306');
    $name = env_val('DB_NAME', 'lan_board_race');
    $user = env_val('DB_USER', 'root');
    $pass = env_val('DB_PASS', '');

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $name);
    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        return $pdo;
    } catch (PDOException $e) {
        app_log('Database connection failed', ['message' => $e->getMessage()]);
        if (str_contains($_SERVER['SCRIPT_NAME'] ?? '', '/api/')) {
            json_response(['ok' => false, 'error' => 'Tidak dapat terhubung ke database server. Pastikan MySQL di XAMPP sedang berjalan.'], 503);
        }
        http_response_code(503);
        exit('Database tidak terhubung. Pastikan MySQL di XAMPP aktif dan schema sudah diimpor.');
    }
}

function base64url_encode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function ws_shared_secret(): string
{
    $secret = env_val('WS_SHARED_SECRET', '');
    if ($secret === '' || $secret === 'change_this_to_a_long_random_64_char_secret_key_for_lan_play_only') {
        app_log('WS_SHARED_SECRET is missing or still using placeholder in .env');
    }
    return $secret;
}

/**
 * Issue short-lived HMAC-SHA256 signed WebSocket authentication token.
 */
function issue_ws_token(int $userId, string $username): string
{
    $secret = ws_shared_secret();
    if ($secret === '') {
        throw new RuntimeException('WS_SHARED_SECRET belum dikonfigurasi pada file .env.');
    }
    $ttl = max(60, (int)env_val('WS_TOKEN_TTL_SECONDS', '3600'));
    $now = time();
    $payload = [
        'sub' => $userId,
        'username' => $username,
        'iat' => $now,
        'exp' => $now + $ttl,
        'jti' => bin2hex(random_bytes(16)),
    ];
    $payloadB64 = base64url_encode((string)json_encode($payload, JSON_UNESCAPED_SLASHES));
    $sig = hash_hmac('sha256', $payloadB64, $secret, true);
    return $payloadB64 . '.' . base64url_encode($sig);
}

function validate_username(string $username): ?string
{
    if (!preg_match('/^[A-Za-z0-9_]{3,30}$/', $username)) {
        return 'Username harus 3-30 karakter dan hanya boleh berisi huruf, angka, serta underscore (_).';
    }
    return null;
}

function validate_password(string $password): ?string
{
    if (strlen($password) < 8) {
        return 'Password minimal harus 8 karakter.';
    }
    if (strlen($password) > 128) {
        return 'Password maksimal 128 karakter.';
    }
    return null;
}

function current_user(): ?array
{
    ensure_session();
    if (empty($_SESSION['user_id']) || empty($_SESSION['username'])) {
        return null;
    }
    return [
        'id' => (int)$_SESSION['user_id'],
        'username' => (string)$_SESSION['username'],
        'role' => (string)($_SESSION['role'] ?? 'PLAYER'),
    ];
}

function require_auth_json(): array
{
    $user = current_user();
    if ($user === null) {
        json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
    }
    return $user;
}

function require_admin_json(): array
{
    $user = require_auth_json();
    if (($user['role'] ?? 'PLAYER') !== 'ADMIN') {
        json_response(['ok' => false, 'error' => 'Akses ditolak. Hanya Admin yang diizinkan.'], 403);
    }
    return $user;
}

function require_auth_page(): array
{
    $user = current_user();
    if ($user === null) {
        header('Location: ' . url_for('pages/login.php'));
        exit;
    }
    return $user;
}

function require_admin_page(): array
{
    $user = current_user();
    if ($user === null || ($user['role'] ?? 'PLAYER') !== 'ADMIN') {
        header('Location: ' . url_for('pages/admin-login.php'));
        exit;
    }
    return $user;
}

function redirect_if_authenticated(): void
{
    $user = current_user();
    if ($user !== null) {
        $target = ($user['role'] ?? 'PLAYER') === 'ADMIN' ? 'pages/admin.php' : 'pages/dashboard.php';
        header('Location: ' . url_for($target));
        exit;
    }
}

function html_escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
