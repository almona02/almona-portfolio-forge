-- AS-001R staging compatibility: restore the quote twin-linkage schema that
-- staging lacks (digital_twin_code, portal_reference, related_service_ticket_id,
-- machine_id, indexes, format constraint, twin-code trigger).
--
-- Reconciles the historical add_quote_twin_linkage.sql (retired from tree) with
-- the production catalog capture. Idempotent (IF NOT EXISTS / EXCEPTION duplicate).
-- The portal_quote_lookup function itself is versioned separately in
-- 20261218000000; this migration provides its column dependencies.
BEGIN;

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS digital_twin_code TEXT;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS related_service_ticket_id UUID REFERENCES public.service_tickets(id) ON DELETE SET NULL;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS machine_id UUID REFERENCES public.machines(id) ON DELETE SET NULL;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS portal_reference TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_quotes_digital_twin_code
  ON public.quotes(digital_twin_code) WHERE digital_twin_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_quotes_related_service_ticket ON public.quotes(related_service_ticket_id);
CREATE INDEX IF NOT EXISTS idx_quotes_machine_id ON public.quotes(machine_id);
CREATE INDEX IF NOT EXISTS idx_quotes_portal_reference ON public.quotes(portal_reference);

DO $$ BEGIN
  ALTER TABLE public.quotes
    ADD CONSTRAINT quotes_dtc_format CHECK (
      digital_twin_code IS NULL OR digital_twin_code ~ '^DTC-[0-9]{4}-[A-Z0-9]{8}$'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.set_quote_digital_twin_code()
RETURNS TRIGGER AS $$
DECLARE v_serial TEXT; v_st_code TEXT; BEGIN
  IF NEW.digital_twin_code IS NOT NULL AND NEW.digital_twin_code <> '' THEN
    RETURN NEW;
  END IF;
  IF NEW.related_service_ticket_id IS NOT NULL THEN
     SELECT digital_twin_code INTO v_st_code FROM public.service_tickets WHERE id = NEW.related_service_ticket_id;
     IF v_st_code IS NOT NULL THEN
        NEW.digital_twin_code := v_st_code;
        RETURN NEW;
     END IF;
  END IF;
  IF NEW.machine_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM pg_proc WHERE proname = 'generate_digital_twin_code'
  ) THEN
     SELECT serial_number INTO v_serial FROM public.machines WHERE id = NEW.machine_id;
     NEW.digital_twin_code := public.generate_digital_twin_code(NEW.machine_id, v_serial);
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_set_quote_digital_twin_code ON public.quotes;
CREATE TRIGGER trg_set_quote_digital_twin_code
  BEFORE INSERT ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.set_quote_digital_twin_code();

COMMIT;
