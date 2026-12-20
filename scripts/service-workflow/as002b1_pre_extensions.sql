-- AS-002B1-R1.1: install pgcrypto in the Supabase `extensions` schema so the
-- rehearsal proves the sha-256 digest() call resolves via schema qualification
-- (not a loosened search_path). Applied BEFORE the base + migration.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
