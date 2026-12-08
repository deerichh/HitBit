CREATE TABLE `sale_search_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`home_address` text,
	`radius_km` integer
);
--> statement-breakpoint
CREATE TABLE `store_flyer_status` (
	`store` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'not_found' NOT NULL,
	`flyer_source` text,
	`flyer_url` text,
	`miss_count` integer DEFAULT 0 NOT NULL,
	`last_checked_at` integer,
	`updated_at` integer NOT NULL
);
