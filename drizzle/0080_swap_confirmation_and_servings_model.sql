ALTER TABLE `bit_coverage_requests` ADD COLUMN `confirmed_at` integer;
--> statement-breakpoint
CREATE TABLE `bit_shift_confirmations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`coverage_id` integer,
	`employee_id` integer NOT NULL,
	`employee_name` text NOT NULL,
	`location_business_id` integer NOT NULL,
	`location_business_name` text NOT NULL,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`confirmed_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `waffle_scoops_per_serving` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `serving_single_price` real;
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `serving_double_price` real;
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `serving_waffle_price` real;
--> statement-breakpoint
CREATE TABLE `bit_analytics_servings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`serving_type` text NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`price` real DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bit_analytics_servings_business_type_unique` ON `bit_analytics_servings` (`business_id`,`serving_type`);
--> statement-breakpoint
CREATE TABLE `bit_employee_conversations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`employee_low_id` integer NOT NULL,
	`employee_high_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bit_emp_conv_pair_unique` ON `bit_employee_conversations` (`business_id`,`employee_low_id`,`employee_high_id`);
--> statement-breakpoint
CREATE TABLE `bit_employee_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`conversation_id` integer NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`sender_employee_id` integer NOT NULL,
	`sender_name` text NOT NULL,
	`body` text NOT NULL,
	`kind` text DEFAULT 'text' NOT NULL,
	`proposal_id` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_swap_proposals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`conversation_id` integer NOT NULL,
	`proposer_employee_id` integer NOT NULL,
	`proposer_name` text NOT NULL,
	`recipient_employee_id` integer NOT NULL,
	`recipient_name` text NOT NULL,
	`shift_id` integer,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`confirmed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
