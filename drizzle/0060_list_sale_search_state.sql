CREATE TABLE `list_sale_search` (
	`id` integer PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'idle' NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`error` text,
	`searched_count` integer,
	`updated_count` integer
);
