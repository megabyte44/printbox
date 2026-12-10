CREATE TABLE "activation_code" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"used_by_device_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activation_code_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"name" text NOT NULL,
	"api_key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "device_api_key_hash_unique" UNIQUE("api_key_hash")
);
--> statement-breakpoint
ALTER TABLE "shop" ALTER COLUMN "api_key_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN "google_sub" text;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN "google_email" text;--> statement-breakpoint
ALTER TABLE "shop" ADD COLUMN "setup_complete" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "activation_code" ADD CONSTRAINT "activation_code_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop" ADD CONSTRAINT "shop_google_sub_unique" UNIQUE("google_sub");--> statement-breakpoint
INSERT INTO "device" ("shop_id", "name", "api_key_hash", "last_seen_at") SELECT "id", 'Migrated', "api_key_hash", "last_seen_at" FROM "shop" WHERE "api_key_hash" IS NOT NULL ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "shop" SET "setup_complete" = true;
