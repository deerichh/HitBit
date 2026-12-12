ALTER TABLE `bit_employees` ADD COLUMN `max_weekly_hours` real;
--> statement-breakpoint
ALTER TABLE `bit_employees` ADD COLUMN `max_shifts_per_week` integer;
--> statement-breakpoint
ALTER TABLE `bit_employees` ADD COLUMN `max_consecutive_days` integer;
--> statement-breakpoint
ALTER TABLE `bit_shifts` ADD COLUMN `called_in` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `bit_shifts` ADD COLUMN `called_in_note` text;
--> statement-breakpoint
ALTER TABLE `bit_shifts` ADD COLUMN `backup_employee_id` integer;
--> statement-breakpoint
ALTER TABLE `bit_shifts` ADD COLUMN `backup_employee_name` text;
