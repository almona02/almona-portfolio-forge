-- AS-002B1-STG-FIX1: explicit RPC privilege remediation (forward-only).
--
-- Supabase's public-schema default function ACL grants anon EXECUTE; the
-- canonical intake migration's REVOKE ALL FROM PUBLIC is insufficient because
-- the default privileges granted anon separately. Explicitly revoke EXECUTE
-- from PUBLIC and anon, preserve authenticated EXECUTE, and leave the existing
-- service-role boundary and global default privileges untouched.
BEGIN;
SET LOCAL lock_timeout = '5s';

REVOKE ALL ON FUNCTION public.create_service_ticket(
  text, text, text, text, text, text, text, text, text, uuid, text, text, text, jsonb, uuid, uuid, uuid, text, uuid, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_service_ticket(
  text, text, text, text, text, text, text, text, text, uuid, text, text, text, jsonb, uuid, uuid, uuid, text, uuid, text
) TO authenticated;

COMMIT;
