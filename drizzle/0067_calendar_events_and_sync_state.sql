CREATE TABLE `calendar_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`external_id` text NOT NULL,
	`calendar_name` text NOT NULL DEFAULT '',
	`title` text NOT NULL,
	`date` text NOT NULL,
	`end_date` text NOT NULL,
	`all_day` integer NOT NULL DEFAULT 0,
	`start_time` text,
	`end_time` text,
	`location` text,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_events_external_id_unique` ON `calendar_events` (`external_id`);
--> statement-breakpoint
CREATE TABLE `calendar_sync_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`status` text NOT NULL DEFAULT 'never',
	`account_label` text,
	`note` text,
	`connect_url` text,
	`window_from` text,
	`window_to` text,
	`last_synced_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gmail_connection_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`status` text NOT NULL DEFAULT 'never',
	`account_label` text,
	`note` text,
	`connect_url` text,
	`last_checked_at` integer,
	`updated_at` integer NOT NULL
);
