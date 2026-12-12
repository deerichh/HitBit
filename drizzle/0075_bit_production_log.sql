CREATE TABLE `bit_production_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`item_id` integer,
	`item_name` text NOT NULL,
	`unit` text DEFAULT 'units' NOT NULL,
	`yield_qty` real NOT NULL,
	`batch_size` text,
	`ingredients` text,
	`notes` text,
	`made_on` text NOT NULL,
	`stock_added` real,
	`undone` integer DEFAULT 0 NOT NULL,
	`actor` text,
	`created_at` integer NOT NULL
);
