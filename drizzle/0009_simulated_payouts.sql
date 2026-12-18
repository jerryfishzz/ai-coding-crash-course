CREATE TABLE `simulated_payouts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`instructor_id` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`paid_at` text NOT NULL,
	FOREIGN KEY (`instructor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `simulated_payouts_instructor_idx` ON `simulated_payouts` (`instructor_id`);