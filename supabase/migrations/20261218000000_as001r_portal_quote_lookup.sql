-- AS-001R cutover: version the production-captured portal_quote_lookup definition
-- and tighten its execution grants to the authenticated owner-scoped contract.
--
-- Captured 2026-12-18 from the production catalog (metadata-only inspection).
-- Definition MD5 6e434722691227ca4e36afca4c6a911e. SECURITY INVOKER; predicate
-- q.user_id = auth.uid() restricts results to the caller's own quotes; the
-- endpoint /quotes/lookup projects rows to QuoteSummary (no contact columns).
BEGIN;

CREATE OR REPLACE FUNCTION public.portal_quote_lookup(_query text)
 RETURNS SETOF quotes
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT q.*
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

-- Owner-scoped, authenticated-only execution. The live catalog also granted
-- EXECUTE to PUBLIC, anon, and service_role; the /lookup endpoint now runs this
-- on a user-scoped client, so only `authenticated` is required.
REVOKE EXECUTE ON FUNCTION public.portal_quote_lookup(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.portal_quote_lookup(text) TO authenticated;

COMMIT;
