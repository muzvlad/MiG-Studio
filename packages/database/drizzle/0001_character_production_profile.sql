CREATE TABLE `character_production_profile_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`document_json` text NOT NULL,
	`status` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`submitted_at` integer,
	`approved_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`profile_id`) REFERENCES `character_production_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_character_profile_versions_version_number" CHECK(version_number > 0),
	CONSTRAINT "chk_character_profile_versions_status" CHECK(status in ('draft', 'pending_approval', 'approved', 'archived')),
	CONSTRAINT "chk_character_profile_versions_document_json" CHECK(json_valid(document_json))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_character_profile_versions_number` ON `character_production_profile_versions` (`profile_id`,`version_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_character_profile_versions_profile_id` ON `character_production_profile_versions` (`profile_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_character_profile_versions_status` ON `character_production_profile_versions` (`profile_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_character_profile_one_approved` ON `character_production_profile_versions` (`profile_id`) WHERE "character_production_profile_versions"."status" = 'approved';--> statement-breakpoint
CREATE TABLE `character_production_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`character_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_character_production_profiles_updated_at" CHECK(updated_at >= created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_character_production_profiles_character` ON `character_production_profiles` (`project_id`,`character_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_character_production_profiles_project_id` ON `character_production_profiles` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_character_production_profiles_character` ON `character_production_profiles` (`character_id`);--> statement-breakpoint
CREATE TABLE `scene_character_profile_references` (
	`project_id` text NOT NULL,
	`scene_id` text NOT NULL,
	`character_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`version_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`scene_id`, `character_id`),
	FOREIGN KEY (`project_id`,`scene_id`,`character_id`) REFERENCES `scene_characters`(`project_id`,`scene_id`,`character_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`character_id`) REFERENCES `characters`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`project_id`,`profile_id`) REFERENCES `character_production_profiles`(`project_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`profile_id`,`version_id`) REFERENCES `character_production_profile_versions`(`profile_id`,`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_scene_character_profile_references_version` ON `scene_character_profile_references` (`scene_id`,`version_id`);