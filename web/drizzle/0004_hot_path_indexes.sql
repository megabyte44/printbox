CREATE INDEX IF NOT EXISTS "job_shop_status_idx" ON "job" USING btree ("shop_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_file_job_idx" ON "job_file" USING btree ("job_id");