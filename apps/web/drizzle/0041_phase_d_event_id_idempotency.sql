ALTER TABLE "session_agent_events" ADD COLUMN "event_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "session_agent_events_event_id_unique" ON "session_agent_events" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "session_agent_events_session_seq_unique" ON "session_agent_events" USING btree ("session_id","seq");