-- AS-001R: retain minimum six-digit formatting without truncating a sequence
-- greater than 999999. P4 already advances the sequence beyond legacy numbers.
-- This forward-only replacement preserves the existing trigger, owner, ACL,
-- SECURITY DEFINER/search_path contract and explicitly supplied ticket numbers.
BEGIN;

CREATE OR REPLACE FUNCTION public.service_tickets_assign_ticket_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_year text := to_char((timezone('utc', now())), 'YYYY');
  v_n bigint;
  v_candidate text;
BEGIN
  IF NEW.ticket_number IS NOT NULL AND btrim(NEW.ticket_number) <> '' THEN
    RETURN NEW;
  END IF;

  LOOP
    v_n := nextval('public.service_ticket_number_seq');
    v_candidate := 'TKT-' || v_year || '-' || lpad(v_n::text, GREATEST(6, length(v_n::text)), '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.service_tickets st WHERE st.ticket_number = v_candidate
    );
  END LOOP;

  NEW.ticket_number := v_candidate;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.service_tickets_assign_ticket_number() FROM PUBLIC;

COMMIT;
