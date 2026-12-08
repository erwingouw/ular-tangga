-- Migration 002: Admin role & per-room predetermined winner seat override
USE `lan_board_race`;

ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `role` ENUM('PLAYER', 'ADMIN') NOT NULL DEFAULT 'PLAYER' AFTER `password_hash`;

ALTER TABLE `rooms`
  ADD COLUMN IF NOT EXISTS `forced_winner_seat` TINYINT UNSIGNED NULL DEFAULT NULL AFTER `max_players`;
