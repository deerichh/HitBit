CREATE TABLE `bit_help_conversations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer NOT NULL,
	`actor` text,
	`resolved` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_help_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`conversation_id` integer NOT NULL,
	`business_id` integer NOT NULL,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`matched_topic_id` text,
	`created_at` integer NOT NULL
);
