-- ============================================================
-- LAN BOARD RACE — 20 PLAYERS EDITION
-- MySQL / MariaDB Schema (InnoDB, utf8mb4)
-- Importable directly via phpMyAdmin or mysql CLI
-- ============================================================

CREATE DATABASE IF NOT EXISTS `lan_board_race`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `lan_board_race`;

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
SET time_zone = "+00:00";

-- ------------------------------------------------------------
-- 1. users
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(30) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('PLAYER', 'ADMIN') NOT NULL DEFAULT 'PLAYER',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 2. rooms
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `rooms` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_code` CHAR(6) NOT NULL,
  `room_name` VARCHAR(60) NOT NULL DEFAULT 'LAN Race Room',
  `host_user_id` BIGINT UNSIGNED NOT NULL,
  `status` ENUM('WAITING', 'PLAYING', 'FINISHED') NOT NULL DEFAULT 'WAITING',
  `max_players` TINYINT UNSIGNED NOT NULL DEFAULT 20,
  `forced_winner_seat` TINYINT UNSIGNED NULL DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `started_at` DATETIME NULL DEFAULT NULL,
  `finished_at` DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rooms_room_code` (`room_code`),
  KEY `idx_rooms_status_created` (`status`, `created_at`),
  KEY `idx_rooms_host_user` (`host_user_id`),
  CONSTRAINT `fk_rooms_host_user`
    FOREIGN KEY (`host_user_id`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 3. room_players
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `room_players` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `seat_number` TINYINT UNSIGNED NOT NULL,
  `position` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `player_color` VARCHAR(20) NOT NULL,
  `connection_status` ENUM('ONLINE', 'OFFLINE') NOT NULL DEFAULT 'ONLINE',
  `joined_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_seen_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_room_players_room_user` (`room_id`, `user_id`),
  UNIQUE KEY `uq_room_players_room_seat` (`room_id`, `seat_number`),
  KEY `idx_room_players_user_status` (`user_id`, `connection_status`),
  KEY `idx_room_players_room_seat` (`room_id`, `seat_number`),
  CONSTRAINT `fk_room_players_room`
    FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_room_players_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 4. game_sessions
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `game_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id` BIGINT UNSIGNED NOT NULL,
  `status` ENUM('PLAYING', 'FINISHED') NOT NULL DEFAULT 'PLAYING',
  `current_turn_user_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `turn_number` INT UNSIGNED NOT NULL DEFAULT 1,
  `winner_user_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `started_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_game_sessions_room` (`room_id`),
  KEY `idx_game_sessions_status` (`status`),
  KEY `idx_game_sessions_winner` (`winner_user_id`),
  CONSTRAINT `fk_game_sessions_room`
    FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_game_sessions_current_turn`
    FOREIGN KEY (`current_turn_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_game_sessions_winner`
    FOREIGN KEY (`winner_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 5. game_moves
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `game_moves` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `game_session_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `turn_number` INT UNSIGNED NOT NULL,
  `dice_value` TINYINT UNSIGNED NOT NULL,
  `previous_position` TINYINT UNSIGNED NOT NULL,
  `new_position` TINYINT UNSIGNED NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_game_moves_session_id` (`game_session_id`, `id`),
  KEY `idx_game_moves_user_id` (`user_id`),
  CONSTRAINT `fk_game_moves_session`
    FOREIGN KEY (`game_session_id`) REFERENCES `game_sessions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_game_moves_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 6. chat_messages
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `chat_messages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_chat_messages_room_created` (`room_id`, `id`),
  KEY `idx_chat_messages_user` (`user_id`),
  CONSTRAINT `fk_chat_messages_room`
    FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_chat_messages_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 7. game_history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `game_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `game_session_id` BIGINT UNSIGNED NOT NULL,
  `winner_user_id` BIGINT UNSIGNED NOT NULL,
  `total_players` TINYINT UNSIGNED NOT NULL,
  `finished_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_game_history_session` (`game_session_id`),
  KEY `idx_game_history_winner` (`winner_user_id`, `finished_at`),
  KEY `idx_game_history_finished` (`finished_at`),
  CONSTRAINT `fk_game_history_session`
    FOREIGN KEY (`game_session_id`) REFERENCES `game_sessions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_game_history_winner`
    FOREIGN KEY (`winner_user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
