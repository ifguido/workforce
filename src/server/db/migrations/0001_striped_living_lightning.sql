CREATE TABLE `company` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_json` text NOT NULL,
	`departments_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`subject_type` text NOT NULL,
	`subject_id` text NOT NULL,
	`decision` text NOT NULL,
	`actor` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliverables` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`goal_id` text,
	`employee_id` text NOT NULL,
	`title` text NOT NULL,
	`content_md` text NOT NULL,
	`structured` integer NOT NULL,
	`run_id` text,
	`session_key` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`type` text NOT NULL,
	`subject_type` text,
	`subject_id` text,
	`employee_id` text,
	`message` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`detail` text NOT NULL,
	`origin` text NOT NULL,
	`proposal_id` text,
	`coordinator_id` text NOT NULL,
	`status` text NOT NULL,
	`summary` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`completed_at` text
);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`source_key` text NOT NULL,
	`author_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body_json` text NOT NULL,
	`target_employee_id` text,
	`status` text NOT NULL,
	`priority` text,
	`triage_json` text,
	`goal_id` text,
	`source_session_key` text,
	`source_run_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `proposals_source_key_unique` ON `proposals` (`source_key`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text,
	`proposal_id` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`detail` text NOT NULL,
	`assignee_id` text NOT NULL,
	`requester_id` text,
	`status` text NOT NULL,
	`depends_on_json` text DEFAULT '[]' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`session_key` text,
	`run_id` text,
	`result_summary` text,
	`blocked_reason` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cost_usd` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`started_at` text,
	`finished_at` text
);
--> statement-breakpoint
ALTER TABLE `employees` ADD `org_key` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `role_key` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `department` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `profile_json` text;