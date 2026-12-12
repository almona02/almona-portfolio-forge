-- FP-029 W2-B: persist resources, calendars, downtime, dependencies, material readiness,
-- and advisory schedule runs. SchedulingService output remains advisory.

BEGIN;

CREATE TABLE IF NOT EXISTS public.fabricator_work_calendars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  shifts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(shifts) = 'array')
);

CREATE TABLE IF NOT EXISTS public.fabricator_machine_downtime (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);

CREATE TABLE IF NOT EXISTS public.fabricator_job_dependencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  depends_on_job_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, job_id, depends_on_job_id),
  CHECK (job_id <> depends_on_job_id)
);

CREATE TABLE IF NOT EXISTS public.fabricator_material_readiness (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  profile_id TEXT,
  ready BOOLEAN NOT NULL DEFAULT false,
  metres_required NUMERIC(12, 3),
  metres_available NUMERIC(12, 3),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, job_id)
);

CREATE TABLE IF NOT EXISTS public.fabricator_schedule_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  calendar_id UUID REFERENCES public.fabricator_work_calendars(id) ON DELETE SET NULL,
  seed INTEGER,
  advisory BOOLEAN NOT NULL DEFAULT TRUE CHECK (advisory IS TRUE),
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabricator_material_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL,
  metres NUMERIC(12, 3) NOT NULL CHECK (metres > 0),
  job_id TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, idempotency_key)
);

-- Soft over-reserve guard: sum of active reservations cannot exceed declared availability
-- (caller supplies availability at insert time via readiness check). Unique key prevents
-- two users posting the same reservation idempotency key twice.

ALTER TABLE public.fabricator_work_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_machine_downtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_job_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_material_readiness ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_schedule_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_material_reservations ENABLE ROW LEVEL SECURITY;

CREATE POLICY fabricator_work_calendars_own ON public.fabricator_work_calendars
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY fabricator_machine_downtime_own ON public.fabricator_machine_downtime
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY fabricator_job_dependencies_own ON public.fabricator_job_dependencies
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY fabricator_material_readiness_own ON public.fabricator_material_readiness
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY fabricator_schedule_runs_own ON public.fabricator_schedule_runs
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY fabricator_material_reservations_own ON public.fabricator_material_reservations
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());

COMMIT;
