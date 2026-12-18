-- AS-001R cutover: enable RLS on public.quotes and install owner-scoped policies.
--
-- Staging had RLS DISABLED with a single unenforced admin policy (OP-02);
-- production already enforces six owner-scoped policies. Idempotent for both
-- environments: ENABLE ROW LEVEL SECURITY is a no-op when already enabled, and
-- each policy is dropped then re-created to the reviewed definition.
BEGIN;

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;

-- Owner-scoped SELECT / INSERT / UPDATE (mirrors the production catalog).
DROP POLICY IF EXISTS "Users can view own quotes" ON public.quotes;
CREATE POLICY "Users can view own quotes"
  ON public.quotes FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can create their own quotes" ON public.quotes;
CREATE POLICY "Users can create their own quotes"
  ON public.quotes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own quotes" ON public.quotes;
CREATE POLICY "Users can update own quotes"
  ON public.quotes FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update their own draft quotes" ON public.quotes;
CREATE POLICY "Users can update their own draft quotes"
  ON public.quotes FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status = 'draft'::quote_status);

-- Staff (admin / sales_rep) full access, resolved from the profile role.
DROP POLICY IF EXISTS "admins_manage_quotes" ON public.quotes;
CREATE POLICY "admins_manage_quotes"
  ON public.quotes FOR ALL TO authenticated
  USING (admin_private.has_any_role(VARIADIC ARRAY['admin'::text, 'sales_rep'::text]))
  WITH CHECK (admin_private.has_any_role(VARIADIC ARRAY['admin'::text, 'sales_rep'::text]));

COMMIT;
