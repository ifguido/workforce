CREATE TABLE `rewrites` (
	`hash` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`context` text NOT NULL,
	`status` text NOT NULL,
	`output_json` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`session_key` text,
	`run_id` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
