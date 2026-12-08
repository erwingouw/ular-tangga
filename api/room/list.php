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
    $stmt = $pdo->query(
        "SELECT
            r.id,
            r.room_code,
            r.room_name,
            r.host_user_id,
            u.username AS host_username,
            r.status,
            r.max_players,
            r.created_at,
            r.started_at,
            COUNT(rp.id) AS player_count,
            SUM(CASE WHEN rp.connection_status = 'ONLINE' THEN 1 ELSE 0 END) AS online_count
         FROM rooms r
         INNER JOIN users u ON u.id = r.host_user_id
         LEFT JOIN room_players rp ON rp.room_id = r.id
         WHERE r.status IN ('WAITING', 'PLAYING')
         GROUP BY r.id, r.room_code, r.room_name, r.host_user_id, u.username, r.status, r.max_players, r.created_at, r.started_at
         ORDER BY FIELD(r.status, 'WAITING', 'PLAYING'), r.created_at DESC
         LIMIT 50"
    );
    $rooms = $stmt->fetchAll();

    $myStmt = $pdo->prepare(
        "SELECT r.id AS room_id, r.room_code, r.room_name, r.status
         FROM room_players rp
         INNER JOIN rooms r ON r.id = rp.room_id
         WHERE rp.user_id = :uid AND r.status IN ('WAITING', 'PLAYING')
         ORDER BY r.id DESC
         LIMIT 1"
    );
    $myStmt->execute([':uid' => $user['id']]);
    $myActiveRoom = $myStmt->fetch() ?: null;

    json_response([
        'ok' => true,
        'rooms' => array_map(static function (array $r): array {
            return [
                'id' => (int)$r['id'],
                'room_code' => (string)$r['room_code'],
                'room_name' => (string)$r['room_name'],
                'host_user_id' => (int)$r['host_user_id'],
                'host_username' => (string)$r['host_username'],
                'status' => (string)$r['status'],
                'max_players' => (int)$r['max_players'],
                'player_count' => (int)$r['player_count'],
                'online_count' => (int)($r['online_count'] ?? 0),
                'created_at' => (string)$r['created_at'],
                'started_at' => $r['started_at'],
            ];
        }, $rooms),
        'my_active_room' => $myActiveRoom,
    ]);
} catch (PDOException $e) {
    app_log('room list error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal memuat daftar room.'], 500);
}
