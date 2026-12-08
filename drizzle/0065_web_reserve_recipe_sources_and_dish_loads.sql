ALTER TABLE `library_recipe_reserve` ADD COLUMN `source_url` text;
--> statement-breakpoint
ALTER TABLE `library_recipe_reserve` ADD COLUMN `source_site` text;
--> statement-breakpoint
ALTER TABLE `web_recipe_loads` ADD COLUMN `dish_name` text;
--> statement-breakpoint
DROP INDEX `web_recipe_loads_url_unique`;
--> statement-breakpoint
CREATE UNIQUE INDEX `web_recipe_loads_url_dish_unique` ON `web_recipe_loads` (`url`, `dish_name`);
