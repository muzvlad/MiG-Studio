-- Миграция 0004_episode_assembly: монтажный таймлайн эпизода.
--
-- Файл сгенерирован `drizzle-kit generate` из `src/schema/index.ts`.
--
-- Таблицы `episode_transitions` и `episode_audio_tracks` хранят только то, чего
-- нет в сцене: переход между кадрами и аудиодорожку эпизода. Видеодорожка
-- монтажа остаётся производной моделью — она собирается из сцен эпизода.
--
-- Правки в этот файл после первого применения запрещены: destructive change
-- проходит через expand/migrate/contract (§9.3, правило 8).
CREATE TABLE `episode_audio_tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`episode_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`asset_id` text NOT NULL,
	`start_ms` integer DEFAULT 0 NOT NULL,
	`volume` real DEFAULT 0.5 NOT NULL,
	`muted` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`asset_id`) REFERENCES `assets`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_episode_audio_tracks_kind" CHECK(kind in ('music', 'sound_effects')),
	CONSTRAINT "chk_episode_audio_tracks_start_ms" CHECK(start_ms >= 0),
	CONSTRAINT "chk_episode_audio_tracks_volume" CHECK(volume between 0 and 1),
	CONSTRAINT "chk_episode_audio_tracks_muted" CHECK(muted in (0, 1)),
	CONSTRAINT "chk_episode_audio_tracks_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_audio_tracks_project_id` ON `episode_audio_tracks` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_episode_audio_tracks_episode` ON `episode_audio_tracks` (`episode_id`);--> statement-breakpoint
CREATE INDEX `idx_episode_audio_tracks_asset` ON `episode_audio_tracks` (`asset_id`);--> statement-breakpoint
CREATE TABLE `episode_transitions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`type` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_episode_transitions_type" CHECK(type in ('dissolve', 'fade_to_black', 'wipe_left', 'wipe_right')),
	CONSTRAINT "chk_episode_transitions_duration_ms" CHECK(duration_ms > 0),
	CONSTRAINT "chk_episode_transitions_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_transitions_project_id` ON `episode_transitions` (`project_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_transitions_scene` ON `episode_transitions` (`scene_id`);--> statement-breakpoint
CREATE INDEX `idx_episode_transitions_scene` ON `episode_transitions` (`scene_id`);