-- Миграция 0005_generation_models: реестр моделей генерации изображений.
--
-- Файл сгенерирован `drizzle-kit generate` из `src/schema/index.ts`.
--
-- Таблица `generation_models` хранит лицензионную цепочку модели, которой
-- студия рисует: без неё сгенерированный материал нельзя было бы проверить
-- по вопросу «можно ли это использовать». Модель — не файл в папке ComfyUI,
-- а запись, которую пользователь подтвердил и которой разрешил пользоваться.
--
-- Пересборка `audit_logs` вызвана расширением CHECK-constraint списка типов
-- сущностей журнала значением `generation_model`.
--
-- Правки в этот файл после первого применения запрещены: destructive change
-- проходит через expand/migrate/contract (§9.3, правило 8).
CREATE TABLE `generation_models` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`version` text NOT NULL,
	`model_file_name` text NOT NULL,
	`license_id` text NOT NULL,
	`license_summary` text NOT NULL,
	`source_url` text NOT NULL,
	`commercial_use_status` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_generation_models_provider" CHECK(provider in ('comfyui')),
	CONSTRAINT "chk_generation_models_commercial_use_status" CHECK(commercial_use_status in ('approved', 'review_required', 'not_allowed')),
	CONSTRAINT "chk_generation_models_status" CHECK(status in ('draft', 'approved', 'archived')),
	CONSTRAINT "chk_generation_models_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_generation_models_global_identity` ON `generation_models` (`provider`,`name`,`version`) WHERE "generation_models"."project_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_generation_models_project_identity` ON `generation_models` (`project_id`,`name`,`version`) WHERE "generation_models"."project_id" is not null;--> statement-breakpoint
CREATE INDEX `idx_generation_models_status` ON `generation_models` (`status`);--> statement-breakpoint
CREATE INDEX `idx_generation_models_commercial_use` ON `generation_models` (`commercial_use_status`);--> statement-breakpoint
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
	CONSTRAINT "chk_audit_logs_entity_type" CHECK(entity_type in ('project', 'character', 'canonical_asset', 'canonical_asset_version', 'asset', 'episode', 'scene', 'job', 'settings', 'production_settings', 'output_profile', 'voice_model', 'generation_model', 'animation_clip', 'location', 'episode_script', 'deletion_operation')),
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