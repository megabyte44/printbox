-- A request whose connection dies mid-transaction must block others for seconds, not minutes.
-- Role-level defaults apply to new sessions of the app's role. Skipped where the role is absent
-- (PGlite/local) or the migrating user may not alter it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'ALTER ROLE postgres SET idle_in_transaction_session_timeout = ''15s''';
    EXECUTE 'ALTER ROLE postgres SET lock_timeout = ''5s''';
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
