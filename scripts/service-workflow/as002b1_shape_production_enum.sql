-- AS-002B1-R1 production-shaped enum isolation: convert service_tickets
-- type/priority/category/status to production enums (P3 contract). Test-only.
CREATE TYPE public.ticket_status AS ENUM
  ('open','assigned','in_progress','awaiting_parts','awaiting_customer','pending_approval','resolved','closed','cancelled');
CREATE TYPE public.ticket_priority AS ENUM ('low','medium','high','critical','urgent');
CREATE TYPE public.ticket_type AS ENUM
  ('general','technical','billing','sales','spare_parts','warranty','complaint','installation','maintenance','other');
CREATE TYPE public.ticket_category AS ENUM
  ('support','emergency','maintenance','parts','general','preventive_maintenance','scheduled_maintenance','product_quote','add_to_quote');

ALTER TABLE public.service_tickets
  ALTER COLUMN status DROP DEFAULT,
  ALTER COLUMN priority DROP DEFAULT,
  ALTER COLUMN type DROP DEFAULT,
  ALTER COLUMN status TYPE public.ticket_status USING status::text::public.ticket_status,
  ALTER COLUMN priority TYPE public.ticket_priority USING priority::text::public.ticket_priority,
  ALTER COLUMN type TYPE public.ticket_type USING type::text::public.ticket_type,
  ALTER COLUMN category TYPE public.ticket_category USING category::public.ticket_category,
  ALTER COLUMN status SET DEFAULT 'open',
  ALTER COLUMN priority SET DEFAULT 'medium',
  ALTER COLUMN type SET DEFAULT 'general';
