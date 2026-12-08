CREATE TABLE `library_recipe_rotation` (
	`recipe_id` text PRIMARY KEY NOT NULL,
	`suggested_round` integer DEFAULT 0 NOT NULL,
	`acted_round` integer DEFAULT 0 NOT NULL
);
