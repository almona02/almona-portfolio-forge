-- AS-001R cutover assertions: quotes RLS, portal_quote_lookup, serial conflict.
CREATE OR REPLACE FUNCTION public.test_assert(test_name text, passed boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF passed IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', test_name; END IF;
  RAISE NOTICE 'PASS %', test_name;
END;
$$;

-- portal_quote_lookup versioned + authenticated-only execution.
RESET ROLE;
SELECT public.test_assert('portal_quote_lookup not executable by anon',
  NOT has_function_privilege('anon', 'public.portal_quote_lookup(text)', 'EXECUTE'));
SELECT public.test_assert('portal_quote_lookup executable by authenticated',
  has_function_privilege('authenticated', 'public.portal_quote_lookup(text)', 'EXECUTE'));

-- Quotes RLS owner isolation (after cutover enables RLS).
SET ROLE authenticated;
SET request.jwt.claims = '{}';
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('quotes RLS owner A sees own quote only',
  (SELECT count(*) = 1 AND min(quote_number) = 'QT-A' FROM public.quotes));

SET app.b1_uid = '22222222-2222-2222-2222-222222222222';
SELECT public.test_assert('quotes RLS owner B sees own quote only',
  (SELECT count(*) = 1 AND min(quote_number) = 'QT-B' FROM public.quotes));

-- portal_quote_lookup owner-scoped (SECURITY INVOKER).
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('portal_quote_lookup owner-scoped (A)',
  (SELECT count(*) = 1 AND min(quote_number) = 'QT-A' FROM public.portal_quote_lookup('QT')));

SET app.b1_uid = '22222222-2222-2222-2222-222222222222';
SELECT public.test_assert('portal_quote_lookup owner-scoped (B)',
  (SELECT count(*) = 1 AND min(quote_number) = 'QT-B' FROM public.portal_quote_lookup('QT')));

-- Serial conflict: confirm_warranty_sale rejects a different serial on a confirmed sale.
SET request.jwt.claims = '{}';
SET app.b1_uid = '77777777-7777-7777-7777-777777777777';
SELECT public.confirm_warranty_sale('00000000-0000-0000-0000-000000000001', 'AL-1');
DO $$
BEGIN
  BEGIN
    PERFORM public.confirm_warranty_sale('00000000-0000-0000-0000-000000000001', 'AL-DIFFERENT');
    RAISE EXCEPTION 'FAIL serial conflict not rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%separate correction%' THEN
      RAISE NOTICE 'PASS serial conflict rejected on different serial';
    ELSE
      RAISE;
    END IF;
  END;
END;
$$;
RESET ROLE;

-- FIX3: internal_notes column-level protection + role-validated staff access.
SELECT public.test_assert('authenticated cannot SELECT quotes.internal_notes',
  NOT has_column_privilege('authenticated', 'public.quotes', 'internal_notes', 'SELECT'));
SELECT public.test_assert('authenticated cannot INSERT quotes.internal_notes',
  NOT has_column_privilege('authenticated', 'public.quotes', 'internal_notes', 'INSERT'));
SELECT public.test_assert('authenticated cannot UPDATE quotes.internal_notes',
  NOT has_column_privilege('authenticated', 'public.quotes', 'internal_notes', 'UPDATE'));
SELECT public.test_assert('anon has no quotes table access',
  NOT has_table_privilege('anon', 'public.quotes', 'SELECT'));

SET ROLE authenticated;
SET request.jwt.claims = '{}';
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('customer get_quote_internal_notes returns NULL',
  public.get_quote_internal_notes('aaaaaaaa-0000-0000-0000-000000000001') IS NULL);

SET app.b1_uid = '55555555-5555-5555-5555-555555555555';
SELECT public.test_assert('support get_quote_internal_notes returns NULL',
  public.get_quote_internal_notes('aaaaaaaa-0000-0000-0000-000000000001') IS NULL);

SET app.b1_uid = '77777777-7777-7777-7777-777777777777';
SELECT public.test_assert('sales_rep get_quote_internal_notes returns internal note',
  public.get_quote_internal_notes('aaaaaaaa-0000-0000-0000-000000000001') = 'SYNTHETIC_INTERNAL_NOTE');
RESET ROLE;
