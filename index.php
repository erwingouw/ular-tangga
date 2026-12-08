<?php
declare(strict_types=1);

require_once __DIR__ . '/api/config.php';

if (current_user() !== null) {
    header('Location: ' . url_for('pages/dashboard.php'));
    exit;
}

header('Location: ' . url_for('pages/login.php'));
exit;
