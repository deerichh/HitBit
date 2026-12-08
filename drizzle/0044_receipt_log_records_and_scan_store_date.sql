ALTER TABLE `receipt_scans` ADD COLUMN `store` text;
--> statement-breakpoint
ALTER TABLE `receipt_scans` ADD COLUMN `receipt_date` text;
--> statement-breakpoint
CREATE TABLE `receipt_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`receipt_scan_id` integer NOT NULL,
	`receipt_date` text NOT NULL,
	`store` text,
	`total` real,
	`lines_json` text NOT NULL,
	`image_blob_key` text,
	`recorded_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipt_records_scan_idx` ON `receipt_records` (`receipt_scan_id`);
