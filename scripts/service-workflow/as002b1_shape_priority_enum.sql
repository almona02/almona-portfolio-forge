-- AS-002B1-R1 priority-only enum isolation: only priority is enum-typed; the
-- remaining ticket columns stay text. Exercises the mixed catalog-cast path.
CREATE TYPE public.ticket_priority AS ENUM ('low','medium','high','critical','urgent');

ALTER TABLE public.service_tickets
  ALTER COLUMN priority DROP DEFAULT,
  ALTER COLUMN priority TYPE public.ticket_priority USING priority::text::public.ticket_priority,
  ALTER COLUMN priority SET DEFAULT 'medium';
