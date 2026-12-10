CREATE TABLE "blocked_client" (
	"shop_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocked_client_shop_id_client_id_pk" PRIMARY KEY("shop_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"token" text,
	"status_key" text NOT NULL,
	"client_id" text NOT NULL,
	"student_name" text NOT NULL,
	"message" text,
	"copies" integer NOT NULL,
	"color" boolean NOT NULL,
	"duplex" boolean NOT NULL,
	"price_p" integer NOT NULL,
	"page_mismatch" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_status_key_unique" UNIQUE("status_key")
);
--> statement-breakpoint
CREATE TABLE "job_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"name" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"pages" integer NOT NULL,
	"page_range" text,
	"selected_pages" integer NOT NULL,
	"storage_file_id" text,
	"upload_expires_at" timestamp with time zone NOT NULL,
	"uploaded" boolean DEFAULT false NOT NULL,
	"actual_pages" integer,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"amount_p" integer NOT NULL,
	"status" text NOT NULL,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "payment_job_id_unique" UNIQUE("job_id")
);
--> statement-breakpoint
CREATE TABLE "shop" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"api_key_hash" text NOT NULL,
	"price_bw_single_p" integer DEFAULT 200 NOT NULL,
	"price_bw_double_p" integer DEFAULT 150 NOT NULL,
	"price_color_single_p" integer DEFAULT 1000 NOT NULL,
	"price_color_double_p" integer DEFAULT 800 NOT NULL,
	"prepay_required" boolean DEFAULT false NOT NULL,
	"upi_id" text,
	"status" text DEFAULT 'closed' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"google_refresh_token_enc" text,
	"drive_folder_id" text,
	"token_day" date,
	"token_counter" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "blocked_client" ADD CONSTRAINT "blocked_client_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_file" ADD CONSTRAINT "job_file_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;