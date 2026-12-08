ALTER TABLE `account_settings` ADD COLUMN `swipe_include_saved` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `swipe_custom_proteins` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE `swipe_web_searches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`proteins_json` text NOT NULL,
	`prefs_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE TABLE `swipe_web_recipes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`search_id` integer NOT NULL,
	`name` text NOT NULL,
	`source_url` text NOT NULL,
	`source_site` text NOT NULL,
	`image_blob_key` text,
	`ingredients_json` text DEFAULT '[]' NOT NULL,
	`steps_json` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL
);
