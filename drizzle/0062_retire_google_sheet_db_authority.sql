ALTER TABLE `hit_items` ADD COLUMN `formal_name` text;
--> statement-breakpoint
ALTER TABLE `hit_items` ADD COLUMN `sku` text;
--> statement-breakpoint
CREATE TABLE `sheet_retirement` (
	`id` integer PRIMARY KEY NOT NULL,
	`retired_at` integer NOT NULL,
	`folded_adjustments` integer NOT NULL DEFAULT 0,
	`items_updated` integer NOT NULL DEFAULT 0,
	`removed_items` integer NOT NULL DEFAULT 0,
	`edits_applied` integer NOT NULL DEFAULT 0
);
