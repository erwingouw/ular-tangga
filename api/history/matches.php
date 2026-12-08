<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$user = require_auth_json();
$pdo = get_db();

$sessionId = isset($_GET['session_id']) ? (int)$_GET['session_id'] : 0;
$mineOnly = isset($_GET['mine']) && $_GET['mine'] === '1';
$limit = min(100, max(5, (int)($_GET['limit'] ?? 30)));

try {
    if ($sessionId > 0) {
        $matchStmt = $pdo->prepare(
            "SELECT gh.id, gh.game_session_id, r.room_code, r.room_name, gh.total_players,
                    gh.finished_at, gs.started_at, gs.turn_number,
                    w.id AS winner_user_id, w.username AS winner_username
             FROM game_history gh
             INNER JOIN game_sessions gs ON gs.id = gh.game_session_id
             INNER JOIN rooms r ON r.id = gs.room_id
             INNER JOIN users w ON w.id = gh.winner_user_id
             WHERE gh.game_session_id = :sid
             LIMIT 1"
        );
        $matchStmt->execute([':sid' => $sessionId]);
        $match = $matchStmt->fetch();
        if (!$match) {
            json_response(['ok' => false, 'error' => 'Detail pertandingan tidak ditemukan.'], 404);
        }

        $playersStmt = $pdo->prepare(
            "SELECT rp.user_id, u.username, rp.seat_number, rp.position, rp.player_color
             FROM game_sessions gs
             INNER JOIN room_players rp ON rp.room_id = gs.room_id
             INNER JOIN users u ON u.id = rp.user_id
             WHERE gs.id = :sid
             ORDER BY rp.position DESC, rp.seat_number ASC"
        );
        $playersStmt->execute([':sid' => $sessionId]);
        $players = $playersStmt->fetchAll();

        $movesStmt = $pdo->prepare(
            "SELECT gm.turn_number, u.username, gm.dice_value, gm.previous_position, gm.new_position, gm.created_at
             FROM game_moves gm
             INNER JOIN users u ON u.id = gm.user_id
             WHERE gm.game_session_id = :sid
             ORDER BY gm.id DESC
             LIMIT 50"
        );
        $movesStmt->execute([':sid' => $sessionId]);
        $moves = $movesStmt->fetchAll();

        json_response([
            'ok' => true,
            'match' => $match,
            'players' => $players,
            'recent_moves' => $moves,
        ]);
    }

    if ($mineOnly) {
        $sql = "
            SELECT gh.id, gh.game_session_id, r.room_code, r.room_name, gh.total_players,
                   gh.finished_at, gs.turn_number, w.username AS winner_username,
                   (gh.winner_user_id = :uid1) AS is_winner
            FROM game_history gh
            INNER JOIN game_sessions gs ON gs.id = gh.game_session_id
            INNER JOIN rooms r ON r.id = gs.room_id
            INNER JOIN users w ON w.id = gh.winner_user_id
            INNER JOIN room_players rp ON rp.room_id = r.id AND rp.user_id = :uid2
            ORDER BY gh.finished_at DESC
            LIMIT :lim
        ";
        $stmt = $pdo->prepare($sql);
        $stmt->bindValue(':uid1', $user['id'], PDO::PARAM_INT);
        $stmt->bindValue(':uid2', $user['id'], PDO::PARAM_INT);
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->execute();
    } else {
        $sql = "
            SELECT gh.id, gh.game_session_id, r.room_code, r.room_name, gh.total_players,
                   gh.finished_at, gs.turn_number, w.username AS winner_username,
                   (gh.winner_user_id = :uid1) AS is_winner
            FROM game_history gh
            INNER JOIN game_sessions gs ON gs.id = gh.game_session_id
            INNER JOIN rooms r ON r.id = gs.room_id
            INNER JOIN users w ON w.id = gh.winner_user_id
            ORDER BY gh.finished_at DESC
            LIMIT :lim
        ";
        $stmt = $pdo->prepare($sql);
        $stmt->bindValue(':uid1', $user['id'], PDO::PARAM_INT);
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        $stmt->execute();
    }

    $matches = $stmt->fetchAll();
    json_response([
        'ok' => true,
        'matches' => array_map(static function (array $m): array {
            return [
                'id' => (int)$m['id'],
                'game_session_id' => (int)$m['game_session_id'],
                'room_code' => (string)$m['room_code'],
                'room_name' => (string)$m['room_name'],
                'total_players' => (int)$m['total_players'],
                'turn_number' => (int)$m['turn_number'],
                'winner_username' => (string)$m['winner_username'],
                'is_winner' => (bool)$m['is_winner'],
                'finished_at' => (string)$m['finished_at'],
            ];
        }, $matches),
    ]);
} catch (PDOException $e) {
    app_log('matches error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal memuat riwayat pertandingan.'], 500);
}
