CREATE TABLE `bit_employees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`name` text NOT NULL,
	`roles_json` text DEFAULT '[]' NOT NULL,
	`phone` text,
	`email` text,
	`emergency_contact_name` text,
	`emergency_contact_phone` text,
	`status` text DEFAULT 'active' NOT NULL,
	`hire_date` text,
	`hourly_wage` real,
	`notes` text,
	`availability_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_employee_certifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`employee_id` integer NOT NULL,
	`employee_name` text NOT NULL,
	`name` text NOT NULL,
	`issued_date` text,
	`expiry_date` text,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_employee_time_off` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`employee_id` integer NOT NULL,
	`employee_name` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`reason` text,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_shifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`employee_id` integer,
	`employee_name` text,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`area` text,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
