CREATE TABLE `hit_item_edits` (
	`item` text PRIMARY KEY NOT NULL,
	`category` text,
	`store` text,
	`formal_name` text,
	`sku` text,
	`updated_at` integer NOT NULL
);
