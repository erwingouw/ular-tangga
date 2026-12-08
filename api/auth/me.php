<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$user = require_auth_json();
$pdo = get_db();

try {
    $activeStmt = $pdo->prepare(
        "SELECT r.id AS room_id, r.room_code, r.room_name, r.status, r.host_user_id, rp.seat_number, rp.position, rp.player_color
         FROM room_players rp
         INNER JOIN rooms r ON r.id = rp.room_id
         WHERE rp.user_id = :user_id AND r.status IN ('WAITING', 'PLAYING')
         ORDER BY r.id DESC
         LIMIT 1"
    );
    $activeStmt->execute([':user_id' => $user['id']]);
    $activeRoom = $activeStmt->fetch() ?: null;

    $statsStmt = $pdo->prepare(
        "SELECT
            (SELECT COUNT(DISTINCT gs.id)
             FROM room_players rp
             INNER JOIN game_sessions gs ON gs.room_id = rp.room_id
             WHERE rp.user_id = :uid1 AND gs.status = 'FINISHED') AS total_matches,
            (SELECT COUNT(*)
             FROM game_history gh
             WHERE gh.winner_user_id = :uid2) AS total_wins"
    );
    $statsStmt->execute([':uid1' => $user['id'], ':uid2' => $user['id']]);
    $stats = $statsStmt->fetch() ?: ['total_matches' => 0, 'total_wins' => 0];

    $matches = (int)$stats['total_matches'];
    $wins = (int)$stats['total_wins'];
    $winRate = $matches > 0 ? round(($wins / $matches) * 100, 1) : 0.0;

    json_response([
        'ok' => true,
        'user' => [
            'id' => $user['id'],
            'username' => $user['username'],
        ],
        'active_room' => $activeRoom,
        'stats' => [
            'total_matches' => $matches,
            'total_wins' => $wins,
            'win_rate' => $winRate,
        ],
        'csrf_token' => csrf_token(),
    ]);
} catch (PDOException $e) {
    app_log('me.php error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal memuat profil pemain.'], 500);
}
