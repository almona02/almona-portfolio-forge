-- AS-002B2 disposable rehearsal base. TEST-ONLY. Never staging/production.
-- Stubs hosted Supabase auth + the minimal profiles shape required by the
-- AS-002B2 migration, then seeds fixed-UUID actors. The REAL AS-002B2 migration
-- is applied on top of this by the runner.
--
-- Reproduces hosted Supabase default ACL shape: public schema USAGE is granted
-- to anon/authenticated/service_role, and function EXECUTE defaults to PUBLIC
-- (Postgres default) so the migration's explicit revokes are actually exercised.
-- pgcrypto is intentionally NOT installed here; each shape installs it (public
-- vs extensions schema) before the migration.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'as002b2_auth') THEN CREATE ROLE as002b2_auth LOGIN; END IF;
END $$;
GRANT authenticated TO as002b2_auth;

-- Hosted Supabase default: anon/authenticated/service_role may use the public
-- schema, and every role inherits PUBLIC. Hosted Supabase ALSO installs explicit
-- default ACL grants for these three roles; reproduce them so the migration's
-- explicit revokes (F1) are exercised against both inherited and default grants.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

-- TEST-ONLY auth stubs (hosted Supabase provides these).
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.as002b2_uid', true), '')::uuid;
$$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT COALESCE(NULLIF(current_setting('app.as002b2_jwt', true), '')::jsonb, '{}'::jsonb);
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL
);

-- Fixture actors (fixed UUIDs for deterministic checks).
INSERT INTO auth.users (id) VALUES
  ('5a1e0000-0000-0000-0000-000000000001'),  -- sales1  (sales_rep, center1)
  ('5a1e0000-0000-0000-0000-000000000002'),  -- sales2  (sales_rep, center2)
  ('5a1e0000-0000-0000-0000-000000000003'),  -- support1 (support, center1)
  ('5a1e0000-0000-0000-0000-000000000004'),  -- admin1  (admin, center1)
  ('5a1e0000-0000-0000-0000-000000000005'),  -- tech1   (technician)
  ('5a1e0000-0000-0000-0000-000000000006'),  -- cust1   (customer)
  ('5a1e0000-0000-0000-0000-000000000007'),  -- nomem   (sales_rep, NO membership)
  ('5a1e0000-0000-0000-0000-000000000008'),  -- revoked (sales_rep, revoked membership)
  ('5a1e0000-0000-0000-0000-000000000009'),  -- support2 (support, center2)
  ('5a1e0000-0000-0000-0000-000000000010')   -- rolechg (sales_rep, center1; role changed in F4 test)
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, role) VALUES
  ('5a1e0000-0000-0000-0000-000000000001', 'sales_rep'),
  ('5a1e0000-0000-0000-0000-000000000002', 'sales_rep'),
  ('5a1e0000-0000-0000-0000-000000000003', 'support'),
  ('5a1e0000-0000-0000-0000-000000000004', 'admin'),
  ('5a1e0000-0000-0000-0000-000000000005', 'technician'),
  ('5a1e0000-0000-0000-0000-000000000006', 'customer'),
  ('5a1e0000-0000-0000-0000-000000000007', 'sales_rep'),
  ('5a1e0000-0000-0000-0000-000000000008', 'sales_rep'),
  ('5a1e0000-0000-0000-0000-000000000009', 'support'),
  ('5a1e0000-0000-0000-0000-000000000010', 'sales_rep')
ON CONFLICT DO NOTHING;
