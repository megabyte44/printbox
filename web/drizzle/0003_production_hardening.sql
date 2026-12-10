ALTER TABLE "job" ADD COLUMN IF NOT EXISTS "ip_hash" text;--> statement-breakpoint
ALTER TABLE "job_file" ADD COLUMN IF NOT EXISTS "upload_url" text;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN IF NOT EXISTS "storage_status" text DEFAULT 'ok' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN IF NOT EXISTS "storage_status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN IF NOT EXISTS "storage_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_shop_client_created_idx" ON "job" USING btree ("shop_id","client_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_shop_ip_created_idx" ON "job" USING btree ("shop_id","ip_hash","created_at");