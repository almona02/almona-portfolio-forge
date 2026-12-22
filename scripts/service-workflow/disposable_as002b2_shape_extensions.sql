-- AS-002B2 disposable extensions-schema fixture. TEST-ONLY.
-- Installs pgcrypto into the hosted Supabase `extensions` schema (instead of
-- public) so the migration's dynamic pgcrypto-schema resolution is exercised.
-- Applied before the real AS-002B2 migration.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
