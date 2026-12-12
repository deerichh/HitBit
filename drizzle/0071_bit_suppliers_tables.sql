CREATE TABLE `bit_suppliers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`name` text NOT NULL,
	`contact_name` text,
	`email` text,
	`phone` text,
	`website` text,
	`notes` text,
	`lead_time_days` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bit_suppliers_business_name_unique` ON `bit_suppliers` (`business_id`,`name`);
--> statement-breakpoint
CREATE TABLE `bit_supplier_orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`supplier_id` integer,
	`supplier_name` text NOT NULL,
	`order_date` text NOT NULL,
	`expected_date` text,
	`delivered_date` text,
	`status` text DEFAULT 'ordered' NOT NULL,
	`total` real,
	`notes` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_supplier_prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`supplier_id` integer,
	`supplier_name` text NOT NULL,
	`item_name` text NOT NULL,
	`price` real NOT NULL,
	`unit` text DEFAULT 'units' NOT NULL,
	`recorded_date` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bit_supplier_sale_scans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer DEFAULT 1 NOT NULL,
	`supplier_id` integer,
	`supplier_name` text NOT NULL,
	`item_name` text,
	`title` text NOT NULL,
	`sale_price` real,
	`regular_price` real,
	`valid_from` text,
	`valid_to` text,
	`note` text,
	`created_at` integer NOT NULL
);
