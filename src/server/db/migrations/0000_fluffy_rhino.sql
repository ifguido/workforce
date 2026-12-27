CREATE TABLE `auth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `collaborations` (
	`from_employee_id` text NOT NULL,
	`to_employee_id` text NOT NULL,
	PRIMARY KEY(`from_employee_id`, `to_employee_id`)
);
--> statement-breakpoint
CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`runtime_agent_id` text NOT NULL,
	`name` text NOT NULL,
	`title` text NOT NULL,
	`mission` text NOT NULL,
	`manager_id` text,
	`status` text NOT NULL,
	`status_detail` text,
	`instructions_hash` text,
	`main_session_key` text,
	`workspace` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_runtime_agent_id_unique` ON `employees` (`runtime_agent_id`);--> statement-breakpoint
CREATE TABLE `job_links` (
	`runtime_job_id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`timezone` text,
	`origin` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `operations` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`entity_id` text,
	`state` text NOT NULL,
	`runtime_id` text,
	`safe_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `receipts` (
	`request_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`employee_id` text,
	`runtime_run_id` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL
);
