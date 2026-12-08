<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config.php';

send_security_headers(true);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

require_admin_json();
$body = $_POST !== [] ? $_POST : read_json_body();
verify_csrf($body['csrf_token'] ?? null);

$roomCode = strtoupper(trim((string)($body['room_code'] ?? '')));
if (!preg_match('/^[A-Z0-9]{6}$/', $roomCode)) {
    json_response(['ok' => false, 'error' => 'Kode room tidak valid.'], 422);
}

$rawSeat = $body['forced_winner_seat'] ?? null;
$forcedSeat = null;
if ($rawSeat !== null && $rawSeat !== '' && (int)$rawSeat !== 0) {
    $forcedSeat = (int)$rawSeat;
}

$pdo = get_db();

try {
    $stmt = $pdo->prepare('SELECT id, room_code, status, max_players FROM rooms WHERE room_code = :code LIMIT 1');
    $stmt->execute([':code' => $roomCode]);
    $room = $stmt->fetch();

    if (!$room) {
        json_response(['ok' => false, 'error' => "Room {$roomCode} tidak ditemukan."], 404);
    }
    if ($room['status'] === 'FINISHED') {
        json_response(['ok' => false, 'error' => 'Room sudah selesai dan tidak dapat diubah.'], 409);
    }

    if ($forcedSeat !== null && ($forcedSeat < 1 || $forcedSeat > (int)$room['max_players'])) {
        json_response([
            'ok' => false,
            'error' => "Nomor player harus antara 1 sampai {$room['max_players']}.",
        ], 422);
    }

    $upd = $pdo->prepare('UPDATE rooms SET forced_winner_seat = :seat WHERE id = :id');
    $upd->execute([
        ':seat' => $forcedSeat,
        ':id' => (int)$room['id'],
    ]);

    $msg = $forcedSeat === null
        ? "Room {$roomCode} dikembalikan ke mode acak normal."
        : "Target pemenang Room {$roomCode} ditetapkan ke Player #{$forcedSeat}.";

    json_response([
        'ok' => true,
        'message' => $msg,
        'room_code' => $roomCode,
        'forced_winner_seat' => $forcedSeat,
    ]);
} catch (PDOException $e) {
    app_log('set-winner error', ['message' => $e->getMessage()]);
    json_response(['ok' => false, 'error' => 'Gagal menyimpan target pemenang room.'], 500);
}
