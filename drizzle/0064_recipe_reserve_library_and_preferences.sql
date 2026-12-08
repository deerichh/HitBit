ALTER TABLE `meals` ADD COLUMN `library_recipe_id` text;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `food_restriction` text DEFAULT 'none' NOT NULL;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `allergies` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `library_recipe_reserve` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`meal_type` text NOT NULL,
	`protein_key` text NOT NULL,
	`protein_name` text NOT NULL,
	`term` text NOT NULL,
	`recipe_id` text NOT NULL,
	`recipe_name` text NOT NULL,
	`thumb` text,
	`denies` integer DEFAULT 0 NOT NULL,
	`last_served_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `library_recipe_reserve_pool_idx` ON `library_recipe_reserve` (`meal_type`, `protein_key`, `recipe_id`);
--> statement-breakpoint
CREATE TABLE `library_recipe_exclusions` (
	`recipe_id` text PRIMARY KEY NOT NULL,
	`recipe_name` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL
);
