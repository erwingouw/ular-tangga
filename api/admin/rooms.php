<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

require_admin_json();
$pdo = get_db();

try {
    $roomStmt = $pdo->query(
        "SELECT
            r.id,
            r.room_code,
            r.room_name,
            r.host_user_id,
            u.username AS host_username,
            r.status,
            r.max_players,
            r.forced_winner_seat,
            r.created_at,
            r.started_at,
            r.finished_at,
            gs.current_turn_user_id,
            gs.turn_number,
            gs.winner_user_id
         FROM rooms r
         INNER JOIN users u ON u.id = r.host_user_id
         LEFT JOIN game_sessions gs ON gs.room_id = r.id
         WHERE r.status IN ('WAITING', 'PLAYING')
            OR (r.status = 'FINISHED' AND r.finished_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR))
         ORDER BY FIELD(r.status, 'PLAYING', 'WAITING', 'FINISHED'), r.id DESC
         LIMIT 50"
    );
    $rooms = $roomStmt->fetchAll();

    if ($rooms === []) {
        json_response(['ok' => true, 'rooms' => []]);
    }

    $roomIds = array_map(static fn(array $r): int => (int)$r['id'], $rooms);
    $placeholders = implode(',', array_fill(0, count($roomIds), '?'));
    $playerStmt = $pdo->prepare(
        "SELECT rp.room_id, rp.user_id, u.username, rp.seat_number, rp.position, rp.player_color, rp.connection_status
         FROM room_players rp
         INNER JOIN users u ON u.id = rp.user_id
         WHERE rp.room_id IN ({$placeholders})
         ORDER BY rp.room_id ASC, rp.seat_number ASC"
    );
    $playerStmt->execute($roomIds);
    $allPlayers = $playerStmt->fetchAll();

    $playersByRoom = [];
    foreach ($allPlayers as $p) {
        $rid = (int)$p['room_id'];
        $playersByRoom[$rid][] = [
            'user_id' => (int)$p['user_id'],
            'username' => (string)$p['username'],
            'seat_number' => (int)$p['seat_number'],
            'position' => (int)$p['position'],
            'player_color' => (string)$p['player_color'],
            'connection_status' => (string)$p['connection_status'],
        ];
    }

    $result = [];
    foreach ($rooms as $r) {
        $rid = (int)$r['id'];
        $result[] = [
            'id' => $rid,
            'room_code' => (string)$r['room_code'],
            'room_name' => (string)$r['room_name'],
            'host_user_id' => (int)$r['host_user_id'],
            'host_username' => (string)$r['host_username'],
            'status' => (string)$r['status'],
            'max_players' => (int)$r['max_players'],
            'forced_winner_seat' => $r['forced_winner_seat'] !== null ? (int)$r['forced_winner_seat'] : null,
            'turn_number' => $r['turn_number'] !== null ? (int)$r['turn_number'] : null,
            'current_turn_user_id' => $r['current_turn_user_id'] !== null ? (int)$r['current_turn_user_id'] : null,
            'winner_user_id' => $r['winner_user_id'] !== null ? (int)$r['winner_user_id'] : null,
            'created_at' => (string)$r['created_at'],
            'players' => $playersByRoom[$rid] ?? [],
        ];
    }

    json_response(['ok' => true, 'rooms' => $result]);
} catch (PDOException $e) {
    app_log('admin rooms error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal memuat daftar room untuk admin.'], 500);
}
