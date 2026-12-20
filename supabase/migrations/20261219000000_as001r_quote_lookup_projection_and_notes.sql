-- AS-001R-FIX3 (forward-only): customer-safe quote lookup projection and
-- database-level protection of quotes.internal_notes.
--
-- Fixes rehearsal findings:
--   * portal_quote_lookup returned SETOF quotes (full row) exposing internal_notes
--     and contact fields. Replace with an explicit projection compatible with
--     QuoteSummary (id, quote_number, status, digital_twin_code, portal_reference,
--     total_amount, related_service_ticket_id, created_at).
--   * quotes.internal_notes was reachable by authenticated customers via the
--     table-level SELECT/INSERT/UPDATE grants. Revoke it at the column level
--     while preserving all other quote columns (legitimate workflows).
--   * Staff internal-note access is preserved through a role-validated
--     SECURITY DEFINER accessor (admin / sales_rep / support).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1) Customer-safe projection (compatible with QuoteSummary).
-- The prior version returned SETOF quotes; changing the return type requires
-- DROP then CREATE, then re-apply the authenticated-only execution grants.
DROP FUNCTION IF EXISTS public.portal_quote_lookup(text);
CREATE OR REPLACE FUNCTION public.portal_quote_lookup(_query text)
 RETURNS TABLE (
   id uuid,
   quote_number text,
   status quote_status,
   digital_twin_code text,
   portal_reference text,
   total_amount numeric,
   related_service_ticket_id uuid,
   created_at timestamptz
 )
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT q.id,
         q.quote_number,
         q.status,
         q.digital_twin_code,
         q.portal_reference,
         q.total_amount,
         q.related_service_ticket_id,
         q.created_at
  FROM public.quotes q
  WHERE q.user_id = auth.uid()
    AND (
      q.quote_number ILIKE '%'||_query||'%' OR
      (q.digital_twin_code IS NOT NULL AND q.digital_twin_code ILIKE '%'||_query||'%') OR
      (q.portal_reference IS NOT NULL AND q.portal_reference ILIKE '%'||_query||'%')
    )
  ORDER BY q.created_at DESC
  LIMIT 50;
$function$;
REVOKE EXECUTE ON FUNCTION public.portal_quote_lookup(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.portal_quote_lookup(text) TO authenticated;

-- 2) Column-level protection of internal_notes. A table-level grant covers every
--    column, so drop the table-level grants and re-grant all columns EXCEPT
--    internal_notes to authenticated (anon gets nothing).
REVOKE SELECT, INSERT, UPDATE ON public.quotes FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ') INTO cols
  FROM pg_attribute
  WHERE attrelid = 'public.quotes'::regclass
    AND attnum > 0 AND NOT attisdropped
    AND attname <> 'internal_notes';
  EXECUTE format('GRANT SELECT (%s) ON public.quotes TO authenticated', cols);
  EXECUTE format('GRANT INSERT (%s) ON public.quotes TO authenticated', cols);
  EXECUTE format('GRANT UPDATE (%s) ON public.quotes TO authenticated', cols);
END;
$$;

-- 3) Role-validated staff access to internal_notes (SECURITY DEFINER; the
--    caller's profile role is resolved via admin_private.has_any_role).
CREATE OR REPLACE FUNCTION public.get_quote_internal_notes(p_quote_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT q.internal_notes
  FROM public.quotes q
  WHERE q.id = p_quote_id
    AND admin_private.has_any_role(VARIADIC ARRAY['admin', 'sales_rep', 'support']);
$$;
REVOKE ALL ON FUNCTION public.get_quote_internal_notes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_quote_internal_notes(uuid) TO authenticated;

COMMIT;
