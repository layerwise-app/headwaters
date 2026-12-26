CREATE TABLE `answer` (
	`id` text PRIMARY KEY,
	`family_id` text NOT NULL,
	`ask_id` text NOT NULL,
	`question_id` text DEFAULT '' NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_answer_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_answer_ask_id_ask_id_fk` FOREIGN KEY (`ask_id`) REFERENCES `ask`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `ask` (
	`id` text PRIMARY KEY,
	`family_id` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`greeting` text DEFAULT '' NOT NULL,
	`questions` text NOT NULL,
	`created_by` text NOT NULL,
	`from_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	CONSTRAINT `fk_ask_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_ask_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `change` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`number` integer NOT NULL,
	`user_id` text,
	`by_name` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`ops` text NOT NULL,
	`undoes` text DEFAULT '' NOT NULL,
	`undone` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `change_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_change_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_change_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `email_log` (
	`id` text PRIMARY KEY,
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`to_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `event` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`person_id` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`date` text DEFAULT '' NOT NULL,
	`place_id` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`source_id` text DEFAULT '' NOT NULL,
	CONSTRAINT `event_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_event_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `family` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`reader_token` text UNIQUE,
	`reader_since` integer,
	CONSTRAINT `fk_family_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY,
	`family_id` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`role` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`used_by` text,
	`cancelled_at` integer,
	CONSTRAINT `fk_invitation_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_invitation_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_invitation_used_by_user_id_fk` FOREIGN KEY (`used_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `photo_mark` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`photo_id` text DEFAULT '' NOT NULL,
	`person_id` text DEFAULT '' NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	CONSTRAINT `photo_mark_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_photo_mark_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `member` (
	`family_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`person_id` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `member_pk` PRIMARY KEY(`family_id`, `user_id`),
	CONSTRAINT `fk_member_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_member_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `parent_link` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text DEFAULT '' NOT NULL,
	`parent_id` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`source_id` text DEFAULT '' NOT NULL,
	CONSTRAINT `parent_link_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_parent_link_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `person` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`given` text DEFAULT '' NOT NULL,
	`surname` text DEFAULT '' NOT NULL,
	`birth_surname` text DEFAULT '' NOT NULL,
	`nickname` text DEFAULT '' NOT NULL,
	`native_name` text DEFAULT '' NOT NULL,
	`sex` text DEFAULT '' NOT NULL,
	`shown` integer DEFAULT false NOT NULL,
	`not_same_as` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	CONSTRAINT `person_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_person_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `photo` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`file` text DEFAULT '' NOT NULL,
	`width` integer DEFAULT 0 NOT NULL,
	`height` integer DEFAULT 0 NOT NULL,
	`date` text DEFAULT '' NOT NULL,
	`place_id` text DEFAULT '' NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	CONSTRAINT `photo_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_photo_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `place` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`region` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	CONSTRAINT `place_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_place_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `source` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	CONSTRAINT `source_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_source_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `story` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`teller` text DEFAULT '' NOT NULL,
	`date` text DEFAULT '' NOT NULL,
	`people` text DEFAULT '' NOT NULL,
	`source_id` text DEFAULT '' NOT NULL,
	CONSTRAINT `story_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_story_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `partnership` (
	`id` text NOT NULL,
	`family_id` text NOT NULL,
	`a` text DEFAULT '' NOT NULL,
	`b` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`start` text DEFAULT '' NOT NULL,
	`end` text DEFAULT '' NOT NULL,
	`place_id` text DEFAULT '' NOT NULL,
	`source_id` text DEFAULT '' NOT NULL,
	CONSTRAINT `partnership_pk` PRIMARY KEY(`family_id`, `id`),
	CONSTRAINT `fk_partnership_family_id_family_id_fk` FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `answer_family_idx` ON `answer` (`family_id`);--> statement-breakpoint
CREATE INDEX `answer_ask_idx` ON `answer` (`ask_id`);--> statement-breakpoint
CREATE INDEX `ask_family_idx` ON `ask` (`family_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `change_number_idx` ON `change` (`family_id`,`number`);--> statement-breakpoint
CREATE INDEX `email_log_day_idx` ON `email_log` (`day`);--> statement-breakpoint
CREATE INDEX `invitation_family_idx` ON `invitation` (`family_id`);--> statement-breakpoint
CREATE INDEX `member_user_idx` ON `member` (`user_id`);