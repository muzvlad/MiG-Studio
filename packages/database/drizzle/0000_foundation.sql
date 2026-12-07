-- Миграция 0000_foundation: полная схема M&G Studio.
--
-- Файл сгенерирован `drizzle-kit generate` из `src/schema/index.ts`, затем
-- переставлен в порядок `docs/IMPLEMENTATION_PLAN.md` §9.2 и дополнен DDL
-- триггеров из `src/schema/triggers.sql` скриптом
-- `scripts/finalize-foundation-migration.mjs`.
--
-- Правки в этот файл после первого применения запрещены: destructive change
-- проходит через expand/migrate/contract (§9.3, правило 8).
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_app_settings_value_json" CHECK(json_valid(value_json))
);;
--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`display_name` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`version` text,
	`last_checked_at` integer,
	`details_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_integrations_kind" CHECK(kind in ('ai', 'tts', 'animation', 'render', 'media')),
	CONSTRAINT "chk_integrations_status" CHECK(status in ('available', 'unavailable', 'misconfigured', 'error', 'not_checked')),
	CONSTRAINT "chk_integrations_details_json" CHECK(json_valid(details_json)),
	CONSTRAINT "chk_integrations_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_integrations_key` ON `integrations` (`key`);;
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_projects_status" CHECK(status in ('active', 'archived')),
	CONSTRAINT "chk_projects_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE INDEX `idx_projects_updated_at` ON `projects` (`updated_at`);;
--> statement-breakpoint
CREATE INDEX `idx_projects_status` ON `projects` (`status`);;
--> statement-breakpoint
CREATE TABLE `project_bible` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`visual_style_json` text NOT NULL,
	`script_rules_json` text NOT NULL,
	`metadata_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_project_bible_visual_style_json" CHECK(json_valid(visual_style_json)),
	CONSTRAINT "chk_project_bible_script_rules_json" CHECK(json_valid(script_rules_json)),
	CONSTRAINT "chk_project_bible_metadata_json" CHECK(json_valid(metadata_json)),
	CONSTRAINT "chk_project_bible_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_project_bible_project` ON `project_bible` (`project_id`);;
--> statement-breakpoint
CREATE TABLE `production_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`fps` integer DEFAULT 24 NOT NULL,
	`master_width` integer NOT NULL,
	`master_height` integer NOT NULL,
	`master_aspect_ratio` text DEFAULT '16:9' NOT NULL,
	`render_settings_json` text NOT NULL,
	`export_settings_json` text NOT NULL,
	`production_settings_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_production_settings_fps" CHECK(fps > 0),
	CONSTRAINT "chk_production_settings_master_width" CHECK(master_width > 0 and master_width % 2 = 0),
	CONSTRAINT "chk_production_settings_master_height" CHECK(master_height > 0 and master_height % 2 = 0),
	CONSTRAINT "chk_production_settings_master_aspect_ratio" CHECK(master_aspect_ratio in ('16:9')),
	CONSTRAINT "chk_production_settings_render_settings_json" CHECK(json_valid(render_settings_json)),
	CONSTRAINT "chk_production_settings_export_settings_json" CHECK(json_valid(export_settings_json)),
	CONSTRAINT "chk_production_settings_production_settings_json" CHECK(json_valid(production_settings_json)),
	CONSTRAINT "chk_production_settings_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_production_settings_project` ON `production_settings` (`project_id`);;
--> statement-breakpoint
CREATE TABLE `output_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`role` text NOT NULL,
	`name` text NOT NULL,
	`aspect_ratio` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`export_container` text NOT NULL,
	`codec` text NOT NULL,
	`bitrate` text NOT NULL,
	`subtitle_settings_json` text NOT NULL,
	`reframe_policy_json` text NOT NULL,
	`revision` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_output_profiles_role" CHECK(role in ('master', 'adapted')),
	CONSTRAINT "chk_output_profiles_aspect_ratio" CHECK(aspect_ratio in ('16:9', '9:16')),
	CONSTRAINT "chk_output_profiles_role_aspect_ratio" CHECK(("output_profiles"."role" = 'master' and "output_profiles"."aspect_ratio" = '16:9') or ("output_profiles"."role" = 'adapted' and "output_profiles"."aspect_ratio" = '9:16')),
	CONSTRAINT "chk_output_profiles_width" CHECK(width > 0 and width % 2 = 0),
	CONSTRAINT "chk_output_profiles_height" CHECK(height > 0 and height % 2 = 0),
	CONSTRAINT "chk_output_profiles_export_container" CHECK(export_container in ('mp4', 'mov', 'mkv', 'webm')),
	CONSTRAINT "chk_output_profiles_codec" CHECK(codec in ('h264', 'h265', 'vp9', 'av1')),
	CONSTRAINT "chk_output_profiles_bitrate" CHECK(length(bitrate) >= 2 and substr(bitrate, -1) in ('k', 'K', 'm', 'M') and substr(bitrate, 1, length(bitrate) - 1) not glob '*[^0-9.]*' and substr(bitrate, 1, length(bitrate) - 1) not glob '.*.*' and substr(bitrate, 1, length(bitrate) - 1) glob '[0-9]*' and (instr(substr(bitrate, 1, length(bitrate) - 1), '.') = 0 or substr(bitrate, 1, length(bitrate) - 1) glob '*.[0-9]*')),
	CONSTRAINT "chk_output_profiles_subtitle_settings_json" CHECK(json_valid(subtitle_settings_json)),
	CONSTRAINT "chk_output_profiles_reframe_policy_json" CHECK(json_valid(reframe_policy_json)),
	CONSTRAINT "chk_output_profiles_revision" CHECK(revision >= 1),
	CONSTRAINT "chk_output_profiles_status" CHECK(status in ('active', 'archived')),
	CONSTRAINT "chk_output_profiles_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_output_profiles_project_role` ON `output_profiles` (`project_id`,`role`) WHERE "output_profiles"."status" = 'active';;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_output_profiles_project_name` ON `output_profiles` (`project_id`,`name`) WHERE "output_profiles"."status" = 'active';;
--> statement-breakpoint
CREATE INDEX `idx_output_profiles_project_status` ON `output_profiles` (`project_id`,`status`);;
--> statement-breakpoint
CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`age` text DEFAULT '' NOT NULL,
	`height` text DEFAULT '' NOT NULL,
	`appearance_features` text DEFAULT '' NOT NULL,
	`personality_features` text DEFAULT '' NOT NULL,
	`speech_style` text DEFAULT '' NOT NULL,
	`approval_status` text NOT NULL,
	`additional_metadata_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_characters_approval_status" CHECK(approval_status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_characters_additional_metadata_json" CHECK(json_valid(additional_metadata_json)),
	CONSTRAINT "chk_characters_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE INDEX `idx_characters_project_status` ON `characters` (`project_id`,`approval_status`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_characters_project_name` ON `characters` (`project_id`,`name`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_characters_project_id` ON `characters` (`project_id`,`id`);;
--> statement-breakpoint
CREATE TABLE `canonical_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`character_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_canonical_assets_kind" CHECK(kind in ('model_sheet', 'turnaround', 'reference')),
	CONSTRAINT "chk_canonical_assets_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_canonical_assets_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_canonical_assets_character_kind` ON `canonical_assets` (`project_id`,`character_id`,`kind`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_canonical_assets_project_id` ON `canonical_assets` (`project_id`,`id`);;
--> statement-breakpoint
CREATE INDEX `idx_canonical_assets_project_status` ON `canonical_assets` (`project_id`,`status`);;
--> statement-breakpoint
CREATE TABLE `canonical_asset_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`canonical_asset_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`original_filename` text NOT NULL,
	`stored_path` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum_sha256` text NOT NULL,
	`status` text NOT NULL,
	`replacement_reason` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`submitted_at` integer,
	`approved_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`canonical_asset_id`) REFERENCES `canonical_assets`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_canonical_asset_versions_version_number" CHECK(version_number > 0),
	CONSTRAINT "chk_canonical_asset_versions_size_bytes" CHECK(size_bytes >= 0),
	CONSTRAINT "chk_canonical_asset_versions_checksum_sha256" CHECK(length(checksum_sha256) = 64),
	CONSTRAINT "chk_canonical_asset_versions_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived'))
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_canonical_version_number` ON `canonical_asset_versions` (`canonical_asset_id`,`version_number`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_canonical_versions_asset_id` ON `canonical_asset_versions` (`canonical_asset_id`,`id`);;
--> statement-breakpoint
CREATE INDEX `idx_canonical_versions_status` ON `canonical_asset_versions` (`canonical_asset_id`,`status`);;
--> statement-breakpoint
CREATE INDEX `idx_canonical_versions_checksum` ON `canonical_asset_versions` (`checksum_sha256`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_canonical_one_approved` ON `canonical_asset_versions` (`canonical_asset_id`) WHERE "canonical_asset_versions"."status" = 'approved';;
--> statement-breakpoint
CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`episode_id` text,
	`canonical_version_id` text,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`stored_path` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum_sha256` text NOT NULL,
	`status` text NOT NULL,
	`is_canonical` integer NOT NULL,
	`metadata_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`canonical_version_id`) REFERENCES `canonical_asset_versions`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_assets_category" CHECK(category in ('characters', 'character_poses', 'character_expressions', 'backgrounds', 'props', 'audio', 'music', 'sound_effects', 'animations', 'fonts', 'other')),
	CONSTRAINT "chk_assets_size_bytes" CHECK(size_bytes >= 0),
	CONSTRAINT "chk_assets_checksum_sha256" CHECK(length(checksum_sha256) = 64),
	CONSTRAINT "chk_assets_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_assets_is_canonical" CHECK(is_canonical in (0, 1)),
	CONSTRAINT "chk_assets_canonical_linkage" CHECK(("assets"."is_canonical" = 0 and "assets"."canonical_version_id" is null) or ("assets"."is_canonical" = 1 and "assets"."canonical_version_id" is not null)),
	CONSTRAINT "chk_assets_metadata_json" CHECK(json_valid(metadata_json)),
	CONSTRAINT "chk_assets_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_assets_project_checksum` ON `assets` (`project_id`,`checksum_sha256`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_assets_project_id` ON `assets` (`project_id`,`id`);;
--> statement-breakpoint
CREATE INDEX `idx_assets_project_category_status` ON `assets` (`project_id`,`category`,`status`);;
--> statement-breakpoint
CREATE INDEX `idx_assets_episode` ON `assets` (`episode_id`);;
--> statement-breakpoint
CREATE INDEX `idx_assets_checksum` ON `assets` (`checksum_sha256`);;
--> statement-breakpoint
CREATE INDEX `idx_assets_name` ON `assets` (`name`);;
--> statement-breakpoint
CREATE TABLE `episodes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`episode_number` integer NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`target_duration_seconds` integer DEFAULT 180 NOT NULL,
	`primary_profile_role` text DEFAULT 'master' NOT NULL,
	`secondary_profile_role` text DEFAULT 'adapted' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_episodes_episode_number" CHECK(episode_number > 0),
	CONSTRAINT "chk_episodes_status" CHECK(status in ('idea', 'scripting', 'storyboard', 'production', 'review', 'completed', 'archived')),
	CONSTRAINT "chk_episodes_target_duration_seconds" CHECK(target_duration_seconds > 0),
	CONSTRAINT "chk_episodes_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episodes_project_number` ON `episodes` (`project_id`,`episode_number`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_episodes_project_id` ON `episodes` (`project_id`,`id`);;
--> statement-breakpoint
CREATE INDEX `idx_episodes_project_status` ON `episodes` (`project_id`,`status`);;
--> statement-breakpoint
CREATE INDEX `idx_episodes_updated_at` ON `episodes` (`updated_at`);;
--> statement-breakpoint
CREATE TABLE `scenes` (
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
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_scenes_sort_order" CHECK(sort_order >= 0),
	CONSTRAINT "chk_scenes_duration_seconds" CHECK(duration_seconds > 0),
	CONSTRAINT "chk_scenes_readiness_status" CHECK(readiness_status in ('draft', 'ready_for_assets', 'ready_for_animation', 'ready_for_render', 'approved')),
	CONSTRAINT "chk_scenes_metadata_json" CHECK(json_valid(metadata_json)),
	CONSTRAINT "chk_scenes_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scenes_episode_order` ON `scenes` (`episode_id`,`sort_order`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scenes_project_id` ON `scenes` (`project_id`,`id`);;
--> statement-breakpoint
CREATE INDEX `idx_scenes_episode_readiness` ON `scenes` (`episode_id`,`readiness_status`);;
--> statement-breakpoint
CREATE TABLE `scene_characters` (
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`character_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`scene_id`, `character_id`),
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict
);;
--> statement-breakpoint
CREATE INDEX `idx_scene_characters_character` ON `scene_characters` (`character_id`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scene_characters_project_scene_character` ON `scene_characters` (`project_id`,`scene_id`,`character_id`);;
--> statement-breakpoint
CREATE TABLE `scene_assets` (
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`purpose` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`scene_id`, `asset_id`),
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`asset_id`) REFERENCES `assets`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict
);;
--> statement-breakpoint
CREATE INDEX `idx_scene_assets_asset` ON `scene_assets` (`asset_id`);;
--> statement-breakpoint
CREATE TABLE `scene_canonical_references` (
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`character_id` text NOT NULL,
	`canonical_asset_id` text NOT NULL,
	`version_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`scene_id`, `character_id`, `role`),
	FOREIGN KEY (`project_id`,`scene_id`,`character_id`) REFERENCES `scene_characters`(`project_id`,`scene_id`,`character_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`project_id`,`canonical_asset_id`) REFERENCES `canonical_assets`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`canonical_asset_id`,`version_id`) REFERENCES `canonical_asset_versions`(`canonical_asset_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_scene_canonical_references_role" CHECK(role in ('model_sheet', 'turnaround', 'reference'))
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scene_canonical_references_scene_version` ON `scene_canonical_references` (`scene_id`,`version_id`);;
--> statement-breakpoint
CREATE TABLE `voice_models` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`language` text NOT NULL,
	`version` text NOT NULL,
	`model_file_name` text NOT NULL,
	`voices_root_label` text NOT NULL,
	`model_card_asset_id` text NOT NULL,
	`dataset_license` text NOT NULL,
	`base_model` text NOT NULL,
	`training_chain_json` text NOT NULL,
	`commercial_use_status` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`model_card_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chk_voice_models_provider" CHECK(provider in ('piper')),
	CONSTRAINT "chk_voice_models_commercial_use_status" CHECK(commercial_use_status in ('approved', 'review_required', 'not_allowed')),
	CONSTRAINT "chk_voice_models_status" CHECK(status in ('draft', 'approved', 'archived')),
	CONSTRAINT "chk_voice_models_training_chain_json" CHECK(json_valid(training_chain_json)),
	CONSTRAINT "chk_voice_models_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_voice_models_global_identity` ON `voice_models` (`provider`,`name`,`version`) WHERE "voice_models"."project_id" is null;;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_voice_models_project_identity` ON `voice_models` (`project_id`,`name`,`version`) WHERE "voice_models"."project_id" is not null;;
--> statement-breakpoint
CREATE INDEX `idx_voice_models_language_status` ON `voice_models` (`language`,`status`);;
--> statement-breakpoint
CREATE INDEX `idx_voice_models_commercial_use` ON `voice_models` (`commercial_use_status`);;
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`episode_id` text,
	`scene_id` text,
	`type` text NOT NULL,
	`status` text NOT NULL,
	`progress` integer NOT NULL,
	`input_json` text NOT NULL,
	`output_json` text,
	`error_code` text,
	`error_message` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 1 NOT NULL,
	`cancel_requested_at` integer,
	`worker_id` text,
	`protocol_version` text,
	`idempotency_key` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`heartbeat_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`episode_id`) REFERENCES `episodes`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_jobs_status" CHECK(status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "chk_jobs_progress" CHECK(progress between 0 and 100),
	CONSTRAINT "chk_jobs_attempts" CHECK(attempts >= 0),
	CONSTRAINT "chk_jobs_max_attempts" CHECK(max_attempts > 0),
	CONSTRAINT "chk_jobs_input_json" CHECK(json_valid(input_json)),
	CONSTRAINT "chk_jobs_output_json" CHECK(json_valid(output_json)),
	CONSTRAINT "chk_jobs_episode_requires_project" CHECK("jobs"."episode_id" is null or "jobs"."project_id" is not null),
	CONSTRAINT "chk_jobs_scene_requires_project" CHECK("jobs"."scene_id" is null or "jobs"."project_id" is not null)
);;
--> statement-breakpoint
CREATE INDEX `idx_jobs_status_created` ON `jobs` (`status`,`created_at`);;
--> statement-breakpoint
CREATE INDEX `idx_jobs_project_created` ON `jobs` (`project_id`,`created_at`);;
--> statement-breakpoint
CREATE INDEX `idx_jobs_episode` ON `jobs` (`episode_id`);;
--> statement-breakpoint
CREATE INDEX `idx_jobs_scene` ON `jobs` (`scene_id`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_jobs_idempotency` ON `jobs` (`type`,`idempotency_key`) WHERE "jobs"."idempotency_key" is not null;;
--> statement-breakpoint
CREATE TABLE `job_attempts` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`job_id` text NOT NULL,
	`attempt_number` integer NOT NULL,
	`worker_id` text,
	`status` text NOT NULL,
	`temp_dir` text,
	`cancel_requested_at` integer,
	`started_at` integer,
	`finished_at` integer,
	`result_manifest_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_job_attempts_attempt_number" CHECK(attempt_number >= 1),
	CONSTRAINT "chk_job_attempts_status" CHECK(status in ('assigned', 'running', 'publishing', 'succeeded', 'failed', 'cancelled', 'superseded')),
	CONSTRAINT "chk_job_attempts_result_manifest_json" CHECK(json_valid(result_manifest_json)),
	CONSTRAINT "chk_job_attempts_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_job_attempts_id` ON `job_attempts` (`id`);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_job_attempts_job_number` ON `job_attempts` (`job_id`,`attempt_number`);;
--> statement-breakpoint
CREATE INDEX `idx_job_attempts_job_seq` ON `job_attempts` (`job_id`,`seq`);;
--> statement-breakpoint
CREATE INDEX `idx_job_attempts_status` ON `job_attempts` (`status`,`created_at`);;
--> statement-breakpoint
CREATE TABLE `job_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` text NOT NULL,
	`level` text NOT NULL,
	`message` text NOT NULL,
	`data_json` text,
	`attempt_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_job_logs_level" CHECK(level in ('debug', 'info', 'warn', 'error')),
	CONSTRAINT "chk_job_logs_data_json" CHECK(json_valid(data_json))
);;
--> statement-breakpoint
CREATE INDEX `idx_job_logs_job_created` ON `job_logs` (`job_id`,`id`);;
--> statement-breakpoint
CREATE TABLE `audit_logs` (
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
	CONSTRAINT "chk_audit_logs_entity_type" CHECK(entity_type in ('project', 'character', 'canonical_asset', 'canonical_asset_version', 'asset', 'episode', 'scene', 'job', 'settings', 'production_settings', 'output_profile', 'voice_model', 'deletion_operation')),
	CONSTRAINT "chk_audit_logs_details_json" CHECK(json_valid(details_json))
);;
--> statement-breakpoint
CREATE INDEX `idx_audit_project_created` ON `audit_logs` (`project_id`,`created_at`);;
--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_logs` (`entity_type`,`entity_id`,`created_at`);;
--> statement-breakpoint
CREATE INDEX `idx_audit_action_created` ON `audit_logs` (`action`,`created_at`);;
--> statement-breakpoint
CREATE TABLE `deletion_operations` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`scope` text NOT NULL,
	`root_path` text NOT NULL,
	`quarantine_root_path` text NOT NULL,
	`state` text NOT NULL,
	`manifest_entry_count` integer NOT NULL,
	`total_bytes` integer NOT NULL,
	`restore_payload_json` text,
	`error_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_deletion_operations_entity_type" CHECK(entity_type in ('asset', 'scene', 'episode')),
	CONSTRAINT "chk_deletion_operations_scope" CHECK(scope in ('file', 'tree')),
	CONSTRAINT "chk_deletion_operations_manifest_entry_count" CHECK(manifest_entry_count >= 1),
	CONSTRAINT "chk_deletion_operations_total_bytes" CHECK(total_bytes >= 0),
	CONSTRAINT "chk_deletion_operations_restore_payload_json" CHECK(json_valid(restore_payload_json)),
	CONSTRAINT "chk_deletion_operations_updated_at" CHECK(updated_at >= created_at)
);;
--> statement-breakpoint
CREATE INDEX `idx_deletion_operations_state` ON `deletion_operations` (`state`,`created_at`);;
--> statement-breakpoint
CREATE INDEX `idx_deletion_operations_entity` ON `deletion_operations` (`entity_type`,`entity_id`);;
--> statement-breakpoint
CREATE TABLE `deletion_manifest_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`operation_id` text NOT NULL,
	`relative_path` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum_sha256` text NOT NULL,
	`original_path` text NOT NULL,
	`quarantine_path` text NOT NULL,
	`move_state` text NOT NULL,
	`moved_at` integer,
	`verified_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`operation_id`) REFERENCES `deletion_operations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_deletion_manifest_entries_size_bytes" CHECK(size_bytes >= 0),
	CONSTRAINT "chk_deletion_manifest_entries_checksum_sha256" CHECK(length(checksum_sha256) = 64),
	CONSTRAINT "chk_deletion_manifest_entries_move_state" CHECK(move_state in ('pending', 'moved', 'verified', 'deleted', 'restored', 'missing', 'failed'))
);;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_deletion_manifest_operation_path` ON `deletion_manifest_entries` (`operation_id`,`relative_path`);;
--> statement-breakpoint
CREATE INDEX `idx_deletion_manifest_move_state` ON `deletion_manifest_entries` (`operation_id`,`move_state`);;
--> statement-breakpoint
CREATE INDEX `idx_deletion_manifest_checksum` ON `deletion_manifest_entries` (`checksum_sha256`);;
--> statement-breakpoint

-- >>> triggers appended by scripts/finalize-foundation-migration.mjs
-- Триггеры схемы M&G Studio.
--
-- Источник: `docs/DATABASE_SCHEMA.md` §4.5.1, §4.5.2, §4.5.3 и §4.6.
--
-- Этот файл — единственный источник DDL триггеров. Скрипт
-- `scripts/finalize-foundation-migration.mjs` переносит его в миграцию
-- `drizzle/0000_foundation.sql`, поэтому текст не дублируется вручную.
--
-- Триггеры 1–7 воспроизводят DDL документа дословно. Триггеры 8–9 следуют из
-- прозаического требования §4.6 («Для canonical projection создаются дополнительные
-- triggers: content-поля ... неизменяемы, удаление запрещено, а insert проверяет
-- совпадение projection с authoritative version»): имена для них в документе не
-- указаны, поэтому они даны по конвенции `trg_canonical_projection_*`.
--
-- Отличие от текста документа: у `trg_canonical_version_timestamps_required` список
-- колонок в `UPDATE OF` расширен на `submitted_at`, `approved_at`, `archived_at`.
-- Документ перечисляет только `status`, при этом TC-12-06 требует, чтобы очистка
-- `submitted_at` у pending-версии отклонялась базой. Расширение сохраняет все
-- переходы, описанные в §4.5.3, и делает документированный тест исполнимым.

CREATE TRIGGER trg_canonical_version_status_transition
BEFORE UPDATE OF status ON canonical_asset_versions
WHEN NOT (
  (OLD.status = 'draft'            AND NEW.status IN ('pending_approval', 'archived'))
  OR (OLD.status = 'pending_approval' AND NEW.status IN ('draft', 'approved', 'archived'))
  OR (OLD.status = 'approved'       AND NEW.status = 'archived')
  OR (OLD.status = 'archived'       AND NEW.status = 'approved')
)
BEGIN
  SELECT RAISE(ABORT, 'invalid canonical version status transition');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_approved_sets_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'approved'
BEGIN
  UPDATE canonical_assets SET status = 'approved' WHERE id = NEW.canonical_asset_id;
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_archived_recomputes_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'archived'
BEGIN
  UPDATE canonical_assets SET status = CASE
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v
                 WHERE v.canonical_asset_id = NEW.canonical_asset_id AND v.status = 'approved')
      THEN 'approved'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v2
                 WHERE v2.canonical_asset_id = NEW.canonical_asset_id AND v2.status = 'pending_approval')
      THEN 'pending_approval'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v3
                 WHERE v3.canonical_asset_id = NEW.canonical_asset_id AND v3.status = 'draft')
      THEN 'draft'
    ELSE 'archived' END
  WHERE id = NEW.canonical_asset_id;
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_content_immutable
BEFORE UPDATE OF stored_path, mime_type, size_bytes, checksum_sha256,
                  original_filename, version_number
ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset version content is immutable');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_delete_protected
BEFORE DELETE ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset versions cannot be deleted');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_delete_protected
BEFORE DELETE ON assets
WHEN OLD.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection cannot be deleted');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_timestamps_required
BEFORE UPDATE OF status, submitted_at, approved_at, archived_at ON canonical_asset_versions
WHEN (NEW.status = 'pending_approval' AND NEW.submitted_at IS NULL)
  OR (NEW.status = 'approved'       AND NEW.approved_at  IS NULL)
  OR (NEW.status = 'archived'       AND NEW.archived_at  IS NULL)
  OR (NEW.status = 'approved'       AND NEW.archived_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'canonical version status requires matching timestamp');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_content_immutable
BEFORE UPDATE OF canonical_version_id, stored_path, mime_type, size_bytes, checksum_sha256
ON assets
WHEN OLD.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection content is immutable');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_insert_consistent
BEFORE INSERT ON assets
WHEN NEW.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection does not match authoritative version')
  WHERE NOT EXISTS (
    SELECT 1 FROM canonical_asset_versions v
    WHERE v.id = NEW.canonical_version_id
      AND v.stored_path = NEW.stored_path
      AND v.mime_type = NEW.mime_type
      AND v.size_bytes = NEW.size_bytes
      AND v.checksum_sha256 = NEW.checksum_sha256
  );
END;
