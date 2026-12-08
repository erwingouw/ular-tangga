<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
$user = require_auth_json();
$pdo = get_db();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    try {
        $uStmt = $pdo->prepare('SELECT id, username, created_at FROM users WHERE id = :id LIMIT 1');
        $uStmt->execute([':id' => $user['id']]);
        $userRow = $uStmt->fetch();
        if (!$userRow) {
            json_response(['ok' => false, 'error' => 'Akun tidak ditemukan.'], 404);
        }

        $statsStmt = $pdo->prepare(
            "SELECT
                (SELECT COUNT(DISTINCT gs.id)
                 FROM room_players rp
                 INNER JOIN game_sessions gs ON gs.room_id = rp.room_id
                 WHERE rp.user_id = :u1 AND gs.status = 'FINISHED') AS total_matches,
                (SELECT COUNT(*)
                 FROM game_history gh
                 WHERE gh.winner_user_id = :u2) AS total_wins,
                (SELECT COUNT(*)
                 FROM game_moves gm
                 WHERE gm.user_id = :u3) AS total_rolls,
                (SELECT COALESCE(ROUND(AVG(gm.dice_value), 2), 0)
                 FROM game_moves gm
                 WHERE gm.user_id = :u4) AS avg_dice"
        );
        $statsStmt->execute([
            ':u1' => $user['id'],
            ':u2' => $user['id'],
            ':u3' => $user['id'],
            ':u4' => $user['id'],
        ]);
        $stats = $statsStmt->fetch() ?: [];
        $totalMatches = (int)($stats['total_matches'] ?? 0);
        $totalWins = (int)($stats['total_wins'] ?? 0);
        $winRate = $totalMatches > 0 ? round(($totalWins / $totalMatches) * 100, 1) : 0.0;

        $recentStmt = $pdo->prepare(
            "SELECT r.room_code, r.room_name, gh.total_players, gh.finished_at,
                    w.username AS winner_username,
                    (gh.winner_user_id = :u1) AS is_winner,
                    rp.position AS final_position
             FROM room_players rp
             INNER JOIN rooms r ON r.id = rp.room_id
             INNER JOIN game_sessions gs ON gs.room_id = r.id
             INNER JOIN game_history gh ON gh.game_session_id = gs.id
             INNER JOIN users w ON w.id = gh.winner_user_id
             WHERE rp.user_id = :u2
             ORDER BY gh.finished_at DESC
             LIMIT 10"
        );
        $recentStmt->execute([':u1' => $user['id'], ':u2' => $user['id']]);
        $recentMatches = $recentStmt->fetchAll();

        json_response([
            'ok' => true,
            'profile' => [
                'id' => (int)$userRow['id'],
                'username' => (string)$userRow['username'],
                'created_at' => (string)$userRow['created_at'],
            ],
            'stats' => [
                'total_matches' => $totalMatches,
                'total_wins' => $totalWins,
                'win_rate' => $winRate,
                'total_rolls' => (int)($stats['total_rolls'] ?? 0),
                'avg_dice' => (float)($stats['avg_dice'] ?? 0),
            ],
            'recent_matches' => $recentMatches,
        ]);
    } catch (PDOException $e) {
        app_log('profile GET error', ['message' => $e->getMessage()]);
        json_response(['ok' => false, 'error' => 'Gagal mengambil data profil.'], 500);
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $_POST !== [] ? $_POST : read_json_body();
    verify_csrf($body['csrf_token'] ?? null);

    $currentPassword = (string)($body['current_password'] ?? '');
    $newPassword = (string)($body['new_password'] ?? '');
    $confirmPassword = (string)($body['confirm_password'] ?? '');

    if ($currentPassword === '' || $newPassword === '') {
        json_response(['ok' => false, 'error' => 'Password lama dan password baru wajib diisi.'], 422);
    }
    if ($err = validate_password($newPassword)) {
        json_response(['ok' => false, 'error' => $err], 422);
    }
    if ($newPassword !== $confirmPassword) {
        json_response(['ok' => false, 'error' => 'Konfirmasi password baru tidak cocok.'], 422);
    }

    try {
        $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $user['id']]);
        $row = $stmt->fetch();
        if (!$row || !password_verify($currentPassword, $row['password_hash'])) {
            json_response(['ok' => false, 'error' => 'Password lama tidak sesuai.'], 401);
        }

        $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
        $upd = $pdo->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
        $upd->execute([':hash' => $newHash, ':id' => $user['id']]);

        json_response([
            'ok' => true,
            'message' => 'Password berhasil diperbarui.',
        ]);
    } catch (PDOException $e) {
        app_log('profile POST error', ['message' => $e->getMessage()]);
        json_response(['ok' => false, 'error' => 'Gagal memperbarui password.'], 500);
    }
}

json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
