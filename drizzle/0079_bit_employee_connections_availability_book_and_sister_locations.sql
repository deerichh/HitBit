ALTER TABLE `bit_employees` ADD COLUMN `connection_status` text DEFAULT 'none' NOT NULL;
--> statement-breakpoint
ALTER TABLE `bit_employees` ADD COLUMN `invite_code` text;
--> statement-breakpoint
ALTER TABLE `bit_employees` ADD COLUMN `person_token` text;
--> statement-breakpoint
ALTER TABLE `bit_employee_time_off` ADD COLUMN `status` text DEFAULT 'approved' NOT NULL;
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `join_code` text;
--> statement-breakpoint
ALTER TABLE `bit_business` ADD COLUMN `link_code` text;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `bit_employee_id` integer;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `bit_business_id` integer;
--> statement-breakpoint
ALTER TABLE `account_settings` ADD COLUMN `bit_person_token` text;
--> statement-breakpoint
CREATE TABLE `bit_employee_availability_weeks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`employee_id` integer NOT NULL,
	`week_start` text NOT NULL,
	`days_json` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bit_emp_avail_week_unique` ON `bit_employee_availability_weeks` (`employee_id`,`week_start`);
--> statement-breakpoint
CREATE TABLE `bit_location_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`from_business_id` integer NOT NULL,
	`to_business_id` integer NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_coverage_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`from_business_id` integer NOT NULL,
	`to_business_id` integer NOT NULL,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`offered_employee_id` integer,
	`offered_employee_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
