CREATE TABLE `animation_clips` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`status` text NOT NULL,
	`document_json` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`loop` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`submitted_at` integer,
	`approved_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_animation_clips_category" CHECK(category in ('idle', 'walk', 'run', 'talk', 'gesture', 'emotion', 'custom')),
	CONSTRAINT "chk_animation_clips_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_animation_clips_duration_ms" CHECK(duration_ms > 0),
	CONSTRAINT "chk_animation_clips_loop" CHECK(loop in (0, 1)),
	CONSTRAINT "chk_animation_clips_document_json" CHECK(json_valid(document_json)),
	CONSTRAINT "chk_animation_clips_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_animation_clip_active_name` ON `animation_clips` (`project_id`,`name`) WHERE "animation_clips"."status" in ('draft', 'pending_approval');--> statement-breakpoint
CREATE UNIQUE INDEX `uq_animation_clip_one_approved` ON `animation_clips` (`project_id`,`name`) WHERE "animation_clips"."status" = 'approved';--> statement-breakpoint
CREATE INDEX `idx_animation_clips_project_status` ON `animation_clips` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_animation_clips_project_category` ON `animation_clips` (`project_id`,`category`);--> statement-breakpoint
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
	CONSTRAINT "chk_audit_logs_entity_type" CHECK(entity_type in ('project', 'character', 'canonical_asset', 'canonical_asset_version', 'asset', 'episode', 'scene', 'job', 'settings', 'production_settings', 'output_profile', 'voice_model', 'animation_clip', 'deletion_operation')),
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