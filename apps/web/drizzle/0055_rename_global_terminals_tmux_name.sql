ALTER TABLE "global_terminals" RENAME COLUMN "tmux_name" TO "process_name";--> statement-breakpoint
ALTER TABLE "global_terminals" RENAME CONSTRAINT "global_terminals_tmux_name_unique" TO "global_terminals_process_name_unique";
