CREATE TABLE `client_ops` (
	`op_id` text PRIMARY KEY NOT NULL,
	`action` text NOT NULL,
	`response_json` text NOT NULL,
	`created_at` integer NOT NULL
);
