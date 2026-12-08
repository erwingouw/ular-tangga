<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

require_auth_json();
$pdo = get_db();

$limit = min(100, max(5, (int)($_GET['limit'] ?? 50)));

try {
    $sql = "
        SELECT
            u.id AS user_id,
            u.username,
            COALESCE(m.total_matches, 0) AS total_matches,
            COALESCE(w.total_wins, 0) AS total_wins,
            CASE
                WHEN COALESCE(m.total_matches, 0) > 0
                THEN ROUND((COALESCE(w.total_wins, 0) * 100.0) / m.total_matches, 1)
                ELSE 0.0
            END AS win_rate
        FROM users u
        LEFT JOIN (
            SELECT rp.user_id, COUNT(DISTINCT gs.id) AS total_matches
            FROM room_players rp
            INNER JOIN game_sessions gs ON gs.room_id = rp.room_id
            WHERE gs.status = 'FINISHED'
            GROUP BY rp.user_id
        ) m ON m.user_id = u.id
        LEFT JOIN (
            SELECT gh.winner_user_id AS user_id, COUNT(*) AS total_wins
            FROM game_history gh
            GROUP BY gh.winner_user_id
        ) w ON w.user_id = u.id
        WHERE COALESCE(m.total_matches, 0) > 0 OR COALESCE(w.total_wins, 0) > 0
        ORDER BY total_wins DESC, win_rate DESC, total_matches DESC, u.username ASC
        LIMIT :lim
    ";
    $stmt = $pdo->prepare($sql);
    $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
    $stmt->execute();
    $rows = $stmt->fetchAll();

    $ranked = [];
    $rank = 1;
    foreach ($rows as $row) {
        $ranked[] = [
            'rank' => $rank++,
            'user_id' => (int)$row['user_id'],
            'username' => (string)$row['username'],
            'total_matches' => (int)$row['total_matches'],
            'total_wins' => (int)$row['total_wins'],
            'win_rate' => (float)$row['win_rate'],
        ];
    }

    json_response([
        'ok' => true,
        'leaderboard' => $ranked,
    ]);
} catch (PDOException $e) {
    app_log('leaderboard error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal memuat leaderboard.'], 500);
}
