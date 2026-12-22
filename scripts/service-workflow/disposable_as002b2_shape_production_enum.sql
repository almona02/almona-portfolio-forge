-- AS-002B2 disposable production-shaped fixture conversion. TEST-ONLY.
-- Converts the text-typed profiles.role stub to the production user_role enum,
-- matching the real empty_db_prerequisites + admin_control_security migrations.
-- Applied after the base and before the real AS-002B2 migration.
CREATE TYPE public.user_role AS ENUM (
  'customer', 'admin', 'sales_rep', 'technician', 'support', 'fabricator_admin'
);

ALTER TABLE public.profiles
  ALTER COLUMN role TYPE public.user_role USING role::public.user_role;
