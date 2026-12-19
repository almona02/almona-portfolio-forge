-- AS-001R-FIX3 addendum: quote internal notes follow commercial staff boundaries.
-- The accessor previously included `support`; quote internal notes are a
-- commercial (sales) record, so access is restricted to admin + sales_rep,
-- matching the AS-001 staff authorization design (support is service-desk).
BEGIN;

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
    AND admin_private.has_any_role(VARIADIC ARRAY['admin', 'sales_rep']);
$$;
REVOKE ALL ON FUNCTION public.get_quote_internal_notes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_quote_internal_notes(uuid) TO authenticated;

COMMIT;
