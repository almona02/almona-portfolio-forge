import { supabase } from '@/lib/supabase'

export type CoverageSchedulerSettings = {
  enabled: boolean
  execution_actor_id: string | null
  batch_limit: number
  max_slices_per_wake: number
  schedule_local_time: string
  schedule_timezone: string
  updated_at: string
  updated_by: string | null
}

export type CoverageGenerationRun = {
  id: string
  as_of: string
  trigger: 'scheduled' | 'manual_resume' | 'manual_full' | string
  status:
    | 'running'
    | 'complete'
    | 'incomplete'
    | 'failed'
    | 'disabled_skipped'
    | 'overlap_skipped'
    | string
  started_at: string
  finished_at: string | null
  actor_id: string | null
  created: number
  skipped: number
  failed: number
  processed: number
  slice_count: number
  continuation_coverage_id: string | null
  continuation_next_sequence: number | null
  error_summary: string | null
  recovery_reason: string | null
  details: Record<string, unknown>
}

export type CoverageWakeResult = {
  run_id: string
  status: string
  as_of: string
  trigger: string
  created?: number
  skipped?: number
  failed?: number
  processed?: number
  slice_count?: number
  continuation?: { coverage_id: string; next_sequence: number } | null
  cursor_discarded?: boolean
  disabled_mid_run?: boolean
}

type RpcError = Error & {
  code?: string
  details?: string | null
  detailCode?: string | null
  status?: number
}

function mapError(error: { message: string; code?: string; details?: string | null }): RpcError {
  const err = new Error(error.message) as RpcError
  err.code = error.code
  err.details = error.details ?? null
  const detail = (error.details ?? '').trim()
  if (detail) err.detailCode = detail
  if (error.code === '42501' || detail === 'coverage_scheduler_authz_denied') {
    err.status = 403
  }
  return err
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    throw mapError({
      message: error.message,
      code: error.code,
      details: (error as { details?: string | null }).details ?? null,
    })
  }
  return data as T
}

export async function getCoverageSchedulerSettings(): Promise<CoverageSchedulerSettings> {
  return rpc('get_coverage_scheduler_settings')
}

export async function setCoverageSchedulerEnabled(enabled: boolean): Promise<CoverageSchedulerSettings> {
  return rpc('set_coverage_scheduler_enabled', {
    p_enabled: enabled,
    p_actor_id: null,
  })
}

export async function listCoverageGenerationRuns(limit = 50): Promise<CoverageGenerationRun[]> {
  const rows = await rpc<CoverageGenerationRun[]>('list_coverage_generation_runs', {
    p_limit: limit,
  })
  return rows ?? []
}

/** Manual recovery / staff-triggered wake through the same runner lock+ledger path. */
export async function invokeCoverageGenerationWake(input?: {
  trigger?: 'scheduled' | 'manual_resume' | 'manual_full'
  maxSlices?: number | null
  batchLimit?: number | null
  asOf?: string | null
}): Promise<CoverageWakeResult> {
  return rpc('invoke_coverage_generation_wake', {
    p_trigger: input?.trigger ?? 'manual_resume',
    p_max_slices: input?.maxSlices ?? null,
    p_batch_limit: input?.batchLimit ?? null,
    p_as_of: input?.asOf ?? null,
  })
}
