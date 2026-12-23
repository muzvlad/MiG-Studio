-- Миграция 0007_video_generation: реестр видеомоделей и варианты видео.
--
-- Добавляет две таблицы:
--
-- * `video_models` — наборы файлов локального видеодвижка (модель диффузии,
--   текстовый энкодер, VAE). У каждого компонента зафиксированы размер и
--   SHA-256: недокачанный файл ComfyUI принимает в очередь и падает уже на
--   середине генерации, поэтому готовность модели считается собственной
--   проверкой файла.
-- * `video_variants` — клипы, полученные одной попыткой генерации, с решением
--   пользователя (`accepted`/`rejected`).
--
-- Пересборка `audit_logs` вызвана расширением CHECK-constraint списка типов
-- сущностей журнала значениями `video_model` и `video_variant`.
--
-- Таблица `assets` не пересобирается: категория результата генерации —
-- существующая `animations` (SPEC-012, §11), а пересборка `assets` переносила
-- таблицу в конец схемы и меняла порядок каскадного удаления: `assets`
-- удалялся раньше `scene_assets`, и ограничение `RESTRICT` на связи сцены с
-- материалом отменяло удаление проекта.
--
-- Правки в этот файл после первого применения запрещены: destructive change
-- проходит через expand/migrate/contract (§9.3, правило 8).
CREATE TABLE `video_models` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`version` text NOT NULL,
	`diffusion_model_file_name` text NOT NULL,
	`diffusion_model_size_bytes` integer NOT NULL,
	`diffusion_model_sha256` text NOT NULL,
	`text_encoder_file_name` text NOT NULL,
	`text_encoder_size_bytes` integer NOT NULL,
	`text_encoder_sha256` text NOT NULL,
	`vae_file_name` text NOT NULL,
	`vae_size_bytes` integer NOT NULL,
	`vae_sha256` text NOT NULL,
	`license_id` text NOT NULL,
	`license_summary` text NOT NULL,
	`source_url` text NOT NULL,
	`commercial_use_status` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `chk_video_models_provider` CHECK(provider in ('comfyui')),
	CONSTRAINT `chk_video_models_commercial_use_status` CHECK(commercial_use_status in ('approved', 'review_required', 'not_allowed')),
	CONSTRAINT `chk_video_models_status` CHECK(status in ('draft', 'approved', 'archived')),
	CONSTRAINT `chk_video_models_diffusion_model_size` CHECK(diffusion_model_size_bytes > 0),
	CONSTRAINT `chk_video_models_text_encoder_size` CHECK(text_encoder_size_bytes > 0),
	CONSTRAINT `chk_video_models_vae_size` CHECK(vae_size_bytes > 0),
	CONSTRAINT `chk_video_models_diffusion_model_sha256` CHECK(length(diffusion_model_sha256) = 64),
	CONSTRAINT `chk_video_models_text_encoder_sha256` CHECK(length(text_encoder_sha256) = 64),
	CONSTRAINT `chk_video_models_vae_sha256` CHECK(length(vae_sha256) = 64),
	CONSTRAINT `chk_video_models_updated_at` CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_video_models_global_identity` ON `video_models` (`provider`,`name`,`version`) WHERE "video_models"."project_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_video_models_project_identity` ON `video_models` (`project_id`,`name`,`version`) WHERE "video_models"."project_id" is not null;--> statement-breakpoint
CREATE INDEX `idx_video_models_status` ON `video_models` (`status`);--> statement-breakpoint
CREATE INDEX `idx_video_models_commercial_use` ON `video_models` (`commercial_use_status`);--> statement-breakpoint
CREATE TABLE `video_variants` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`job_id` text NOT NULL,
	`model_id` text NOT NULL,
	`mode` text NOT NULL,
	`profile` text NOT NULL,
	`prompt` text NOT NULL,
	`negative_prompt` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`length` integer NOT NULL,
	`fps` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`seed` integer NOT NULL,
	`steps` integer NOT NULL,
	`cfg` real NOT NULL,
	`decision` text NOT NULL,
	`asset_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`scene_id`) REFERENCES `scenes`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`model_id`) REFERENCES `video_models`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `chk_video_variants_mode` CHECK(mode in ('i2v', 't2v')),
	CONSTRAINT `chk_video_variants_profile` CHECK(profile in ('draft', 'production', 'custom')),
	CONSTRAINT `chk_video_variants_decision` CHECK(decision in ('pending', 'accepted', 'rejected')),
	CONSTRAINT `chk_video_variants_width` CHECK(width > 0),
	CONSTRAINT `chk_video_variants_height` CHECK(height > 0),
	CONSTRAINT `chk_video_variants_length` CHECK(length > 0),
	CONSTRAINT `chk_video_variants_fps` CHECK(fps > 0),
	CONSTRAINT `chk_video_variants_duration_ms` CHECK(duration_ms > 0),
	CONSTRAINT `chk_video_variants_seed` CHECK(seed >= 0),
	CONSTRAINT `chk_video_variants_steps` CHECK(steps > 0),
	CONSTRAINT `chk_video_variants_cfg` CHECK(cfg between 0 and 30),
	CONSTRAINT `chk_video_variants_updated_at` CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_video_variants_job` ON `video_variants` (`job_id`);--> statement-breakpoint
CREATE INDEX `idx_video_variants_scene_created` ON `video_variants` (`scene_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_video_variants_decision` ON `video_variants` (`decision`);--> statement-breakpoint
CREATE INDEX `idx_video_variants_model` ON `video_variants` (`model_id`);--> statement-breakpoint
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
	CONSTRAINT `chk_audit_logs_entity_type` CHECK(entity_type in ('project', 'character', 'canonical_asset', 'canonical_asset_version', 'asset', 'episode', 'scene', 'job', 'settings', 'production_settings', 'output_profile', 'voice_model', 'generation_model', 'video_model', 'video_variant', 'animation_clip', 'location', 'episode_script', 'deletion_operation')),
	CONSTRAINT `chk_audit_logs_details_json` CHECK(json_valid(details_json))
);
--> statement-breakpoint
INSERT INTO `__new_audit_logs`("id", "project_id", "actor", "action", "entity_type", "entity_id", "summary", "details_json", "created_at") SELECT "id", "project_id", "actor", "action", "entity_type", "entity_id", "summary", "details_json", "created_at" FROM `audit_logs`;--> statement-breakpoint
DROP TABLE `audit_logs`;--> statement-breakpoint
ALTER TABLE `__new_audit_logs` RENAME TO `audit_logs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_audit_project_created` ON `audit_logs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_logs` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_action_created` ON `audit_logs` (`action`,`created_at`);
