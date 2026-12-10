-- Lock down Supabase's public Data API (PostgREST). The anon key is public, and by default the
-- `anon` and `authenticated` roles hold full privileges on everything in schema public, so with RLS
-- off anyone could read/write every table over REST. The app connects as `postgres` (table owner,
-- BYPASSRLS), so enabling RLS with no policies denies the Data API without affecting the app, and
-- revoking the grants (and default privileges for future objects) is defense in depth.
-- Tests fail if a future table in public lacks RLS (see src/test/rls.test.ts).
ALTER TABLE "shop" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activation_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job_file" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "blocked_client" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Skipped where the Supabase roles are absent (PGlite/local) or the migrating user may not change them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
