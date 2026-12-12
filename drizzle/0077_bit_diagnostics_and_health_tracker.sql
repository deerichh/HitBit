CREATE TABLE `bit_diagnostic_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer,
	`level` text DEFAULT 'info' NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`detail_json` text,
	`actor` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_health_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer NOT NULL,
	`pass_count` integer DEFAULT 0 NOT NULL,
	`warn_count` integer DEFAULT 0 NOT NULL,
	`fail_count` integer DEFAULT 0 NOT NULL,
	`results_json` text DEFAULT '[]' NOT NULL,
	`actor` text,
	`created_at` integer NOT NULL
);
