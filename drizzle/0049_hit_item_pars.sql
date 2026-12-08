CREATE TABLE `hit_par_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE `hit_item_pars` (
	`item` text PRIMARY KEY NOT NULL,
	`par` integer NOT NULL DEFAULT 0,
	`updated_at` integer NOT NULL
);
