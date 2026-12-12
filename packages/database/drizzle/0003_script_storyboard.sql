-- Миграция 0003_script_storyboard: сценарий эпизода, строки сценария и
-- каталог локаций.
--
-- Файл сгенерирован `drizzle-kit generate` из `src/schema/index.ts` и вручную
-- приведён к порядку применения.
--
-- SQLite не умеет добавлять внешние ключи к существующей таблице, поэтому
-- таблица `scenes` пересобирается: старые данные переносятся в новую таблицу,
-- где появляются составные внешние ключи на `episode_scripts` и `locations`
-- (граница проектов, ADR-033).
--
-- Пересборка таблицы `scenes` выполнена по стандартной схеме Drizzle: новая
-- таблица создаётся рядом, данные переносятся, старая удаляется. Проверка
-- внешних ключей на время миграции выключается мигратором
-- (`src/migrations/run-migrations.ts`): иначе неявный `DELETE FROM` при
-- `DROP TABLE` удалил бы строки зависимых таблиц (`scene_characters` и другие).
--
-- Правки в этот файл после первого применения запрещены: destructive change
-- проходит через expand/migrate/contract (§9.3, правило 8).
CREATE TABLE `episode_scripts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`episode_id` text NOT NULL,
	`title` text NOT NULL,
	`logline` text DEFAULT '' NOT NULL,
	`synopsis` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`submitted_at` integer,
	`approved_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_episode_scripts_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_episode_scripts_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_scripts_project_id` ON `episode_scripts` (`project_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_scripts_active` ON `episode_scripts` (`episode_id`) WHERE "episode_scripts"."status" in ('draft', 'pending_approval');--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episode_scripts_approved` ON `episode_scripts` (`episode_id`) WHERE "episode_scripts"."status" = 'approved';--> statement-breakpoint
CREATE INDEX `idx_episode_scripts_project_status` ON `episode_scripts` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `locations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`background_asset_id` text,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`background_asset_id`) REFERENCES `assets`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_locations_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_locations_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_locations_project_id` ON `locations` (`project_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_locations_active_name` ON `locations` (`project_id`,`name`) WHERE "locations"."status" != 'archived';--> statement-breakpoint
CREATE INDEX `idx_locations_project_status` ON `locations` (`project_id`,`status`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_scenes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`episode_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`duration_seconds` integer NOT NULL,
	`script_text` text DEFAULT '' NOT NULL,
	`readiness_status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`metadata_json` text NOT NULL,
	`script_id` text,
	`heading` text,
	`location_id` text,
	`shot_type` text,
	`camera_movement` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`script_id`) REFERENCES `episode_scripts`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`location_id`) REFERENCES `locations`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_scenes_sort_order" CHECK(sort_order >= 0),
	CONSTRAINT "chk_scenes_duration_seconds" CHECK(duration_seconds > 0),
	CONSTRAINT "chk_scenes_readiness_status" CHECK(readiness_status in ('draft', 'ready_for_assets', 'ready_for_animation', 'ready_for_render', 'approved')),
	CONSTRAINT "chk_scenes_shot_type" CHECK(shot_type in ('establishing', 'wide', 'medium', 'close', 'insert', 'over_the_shoulder', 'two_shot', 'pov')),
	CONSTRAINT "chk_scenes_camera_movement" CHECK(camera_movement in ('static', 'pan', 'tilt', 'dolly', 'zoom', 'handheld', 'crane')),
	CONSTRAINT "chk_scenes_metadata_json" CHECK(json_valid(metadata_json)),
	CONSTRAINT "chk_scenes_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
INSERT INTO `__new_scenes`("id", "project_id", "episode_id", "sort_order", "title", "description", "duration_seconds", "script_text", "readiness_status", "notes", "metadata_json", "script_id", "heading", "location_id", "shot_type", "camera_movement", "created_at", "updated_at") SELECT "id", "project_id", "episode_id", "sort_order", "title", "description", "duration_seconds", "script_text", "readiness_status", "notes", "metadata_json", NULL, NULL, NULL, NULL, NULL, "created_at", "updated_at" FROM `scenes`;--> statement-breakpoint
DROP TABLE `scenes`;--> statement-breakpoint
ALTER TABLE `__new_scenes` RENAME TO `scenes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scenes_episode_order` ON `scenes` (`episode_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scenes_project_id` ON `scenes` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_scenes_episode_readiness` ON `scenes` (`episode_id`,`readiness_status`);--> statement-breakpoint
CREATE INDEX `idx_scenes_script` ON `scenes` (`script_id`);--> statement-breakpoint
CREATE INDEX `idx_scenes_location` ON `scenes` (`location_id`);--> statement-breakpoint
CREATE TABLE `script_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`kind` text NOT NULL,
	`character_id` text,
	`text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_script_lines_kind" CHECK(kind in ('action', 'dialogue')),
	CONSTRAINT "chk_script_lines_sort_order" CHECK(sort_order >= 0),
	CONSTRAINT "chk_script_lines_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_script_lines_scene_order` ON `script_lines` (`scene_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_script_lines_scene` ON `script_lines` (`scene_id`);--> statement-breakpoint
CREATE INDEX `idx_script_lines_character` ON `script_lines` (`character_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`summary` text NOT NULL,
	`details_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_audit_logs_entity_type" CHECK(entity_type in ('project', 'character', 'canonical_asset', 'canonical_asset_version', 'asset', 'episode', 'scene', 'job', 'settings', 'production_settings', 'output_profile', 'voice_model', 'animation_clip', 'location', 'episode_script', 'deletion_operation')),
	CONSTRAINT "chk_audit_logs_details_json" CHECK(json_valid(details_json))
);
--> statement-breakpoint
INSERT INTO `__new_audit_logs`("id", "project_id", "actor", "action", "entity_type", "entity_id", "summary", "details_json", "created_at") SELECT "id", "project_id", "actor", "action", "entity_type", "entity_id", "summary", "details_json", "created_at" FROM `audit_logs`;--> statement-breakpoint
DROP TABLE `audit_logs`;--> statement-breakpoint
ALTER TABLE `__new_audit_logs` RENAME TO `audit_logs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_audit_project_created` ON `audit_logs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_logs` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_action_created` ON `audit_logs` (`action`,`created_at`);
