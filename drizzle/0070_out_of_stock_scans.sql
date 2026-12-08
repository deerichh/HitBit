CREATE TABLE `out_of_stock_scans` (
	`item` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`membership_store` text,
	`started_at` integer,
	`finished_at` integer,
	`error` text
);
