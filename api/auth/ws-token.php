<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$user = require_auth_json();

try {
    $token = issue_ws_token($user['id'], $user['username']);
    $wsPort = (int)env_val('WS_PORT', '8080');
    $ttl = max(60, (int)env_val('WS_TOKEN_TTL_SECONDS', '3600'));

    $wsOnline = false;
    $errno = 0;
    $errstr = '';
    $probe = @stream_socket_client(
        sprintf('tcp://127.0.0.1:%d', $wsPort),
        $errno,
        $errstr,
        0.15
    );
    if ($probe !== false) {
        $wsOnline = true;
        fclose($probe);
    }

    json_response([
        'ok' => true,
        'token' => $token,
        'ws_port' => $wsPort,
        'ws_online' => $wsOnline,
        'expires_in' => $ttl,
        'user' => $user,
    ]);
} catch (Throwable $e) {
    app_log('ws-token error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Konfigurasi token WebSocket belum siap. Periksa file .env di server.'], 500);
}
