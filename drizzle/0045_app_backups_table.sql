CREATE TABLE `app_backups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`kind` text NOT NULL DEFAULT 'manual',
	`created_at` integer NOT NULL,
	`payload` text NOT NULL,
	`summary` text NOT NULL DEFAULT '{}',
	`byte_size` integer NOT NULL DEFAULT 0
);
