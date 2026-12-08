CREATE TABLE `hit_analytics_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`payload_json` text NOT NULL,
	`generated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hit_analytics_reports_month_unique` ON `hit_analytics_reports` (`month`);
--> statement-breakpoint
CREATE TABLE `hit_budget_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`monthly_budget_cents` integer,
	`payday_day` integer
);
