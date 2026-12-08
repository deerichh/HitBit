CREATE TABLE `low_stock_upgrades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item` text NOT NULL,
	`upgraded_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `low_stock_upgrades_item_unique` ON `low_stock_upgrades` (`item`);
