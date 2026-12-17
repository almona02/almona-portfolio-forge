/**
 * FP-029 W2-B — Persistence I/O for SchedulingService.
 * Reads calendars / downtime / dependencies / readiness.
 * Writes advisory schedule_runs; reservations go through reserve_fabricator_material.
 * No invented defaults: absent rows are stated in `degradations`.
 */

import { supabase } from '@/lib/supabase';
import type { ScheduleInput, ScheduleOutput, SchedulableJob, WorkShift } from './SchedulingService';

export type SchedulingDegradation =
  | 'work_calendar_absent'
  | 'material_readiness_absent'
  | 'machine_downtime_none_loaded'
  | 'job_dependencies_none_loaded';

export type PersistedJobSeed = {
  id: string;
  durationMin: number;
  requiredCapability: string;
  priority: number;
  /** Optional profile for reserve_fabricator_material after schedule. */
  profileId?: string;
  metresRequired?: number;
};

export type PersistedResourceSeed = {
  id: string;
  name: string;
  capabilities: string[];
};

export type LoadPersistedScheduleParams = {
  calendarId: string | null;
  resources: PersistedResourceSeed[];
  jobs: PersistedJobSeed[];
  /** Schedule origin used to convert downtime timestamps → minute offsets. */
  originAt: Date;
  seed?: number;
};

export type PersistedScheduleBundle = {
  input: ScheduleInput;
  degradations: SchedulingDegradation[];
  calendarId: string | null;
  readinessByJob: Record<string, { ready: boolean; profileId: string | null; metresRequired: number | null }>;
};

function asShift(raw: unknown): WorkShift | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const startMin = Number(row.startMin ?? row.start_min);
  const endMin = Number(row.endMin ?? row.end_min);
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) return null;
  return { startMin, endMin };
}

function minutesFromOrigin(originMs: number, at: string): number {
  return Math.floor((new Date(at).getTime() - originMs) / 60_000);
}

/**
 * READ path: load persisted constraints and assemble ScheduleInput.
 * Absent calendar → empty shifts + degradation work_calendar_absent (emptyShiftsBlock).
 * Absent readiness row per job → materialReady false + material_readiness_absent.
 */
export async function loadPersistedScheduleContext(
  params: LoadPersistedScheduleParams,
): Promise<PersistedScheduleBundle> {
  const db = supabase as any;
  const degradations: SchedulingDegradation[] = [];
  const originMs = params.originAt.getTime();

  let shifts: WorkShift[] = [];
  let resolvedCalendarId: string | null = params.calendarId;

  if (!params.calendarId) {
    degradations.push('work_calendar_absent');
  } else {
    const { data: calendar, error } = await db
      .from('fabricator_work_calendars')
      .select('id, shifts')
      .eq('id', params.calendarId)
      .maybeSingle();
    if (error) throw new Error(`fabricator_work_calendars read failed: ${error.message}`);
    if (!calendar?.id) {
      degradations.push('work_calendar_absent');
      resolvedCalendarId = null;
    } else {
      const parsed = Array.isArray(calendar.shifts)
        ? (calendar.shifts as unknown[]).map(asShift).filter((s): s is WorkShift => s !== null)
        : [];
      if (parsed.length === 0) {
        // Row exists but no usable shifts — still not inventing a default window.
        degradations.push('work_calendar_absent');
        shifts = [];
      } else {
        shifts = parsed;
      }
    }
  }

  const resourceIds = params.resources.map((r) => r.id);
  const { data: downtimeRows, error: downtimeError } = await db
    .from('fabricator_machine_downtime')
    .select('resource_id, start_at, end_at')
    .in('resource_id', resourceIds.length > 0 ? resourceIds : ['__none__']);
  if (downtimeError) throw new Error(`fabricator_machine_downtime read failed: ${downtimeError.message}`);
  if (!downtimeRows || downtimeRows.length === 0) {
    degradations.push('machine_downtime_none_loaded');
  }

  const downtimeByResource = new Map<string, Array<{ startMin: number; endMin: number }>>();
  for (const id of resourceIds) downtimeByResource.set(id, []);
  for (const row of downtimeRows ?? []) {
    const rid = String(row.resource_id);
    const startMin = minutesFromOrigin(originMs, String(row.start_at));
    const endMin = minutesFromOrigin(originMs, String(row.end_at));
    if (!(endMin > startMin)) continue;
    const list = downtimeByResource.get(rid) ?? [];
    list.push({ startMin, endMin });
    downtimeByResource.set(rid, list);
  }

  const jobIds = params.jobs.map((j) => j.id);
  const { data: depRows, error: depError } = await db
    .from('fabricator_job_dependencies')
    .select('job_id, depends_on_job_id')
    .in('job_id', jobIds.length > 0 ? jobIds : ['__none__']);
  if (depError) throw new Error(`fabricator_job_dependencies read failed: ${depError.message}`);
  if (!depRows || depRows.length === 0) {
    degradations.push('job_dependencies_none_loaded');
  }
  const depsByJob = new Map<string, string[]>();
  for (const id of jobIds) depsByJob.set(id, []);
  for (const row of depRows ?? []) {
    const jid = String(row.job_id);
    const list = depsByJob.get(jid) ?? [];
    list.push(String(row.depends_on_job_id));
    depsByJob.set(jid, list);
  }

  const { data: readyRows, error: readyError } = await db
    .from('fabricator_material_readiness')
    .select('job_id, profile_id, ready, metres_required')
    .in('job_id', jobIds.length > 0 ? jobIds : ['__none__']);
  if (readyError) throw new Error(`fabricator_material_readiness read failed: ${readyError.message}`);

  const readyByJob = new Map<
    string,
    { ready: boolean; profileId: string | null; metresRequired: number | null }
  >();
  for (const row of readyRows ?? []) {
    readyByJob.set(String(row.job_id), {
      ready: Boolean(row.ready),
      profileId: row.profile_id != null ? String(row.profile_id) : null,
      metresRequired: row.metres_required != null ? Number(row.metres_required) : null,
    });
  }

  let readinessAbsent = false;
  const jobs: SchedulableJob[] = params.jobs.map((seed) => {
    const ready = readyByJob.get(seed.id);
    if (!ready) {
      readinessAbsent = true;
      return {
        id: seed.id,
        durationMin: seed.durationMin,
        requiredCapability: seed.requiredCapability,
        priority: seed.priority,
        dependencies: depsByJob.get(seed.id) ?? [],
        materialReady: false,
        materialBlockReason: 'material_readiness_absent' as const,
      };
    }
    return {
      id: seed.id,
      durationMin: seed.durationMin,
      requiredCapability: seed.requiredCapability,
      priority: seed.priority,
      dependencies: depsByJob.get(seed.id) ?? [],
      materialReady: ready.ready,
      materialBlockReason: ready.ready ? undefined : ('material_not_ready' as const),
    };
  });
  if (readinessAbsent) degradations.push('material_readiness_absent');

  const readinessByJob: PersistedScheduleBundle['readinessByJob'] = {};
  for (const seed of params.jobs) {
    const row = readyByJob.get(seed.id);
    readinessByJob[seed.id] = row ?? {
      ready: false,
      profileId: seed.profileId ?? null,
      metresRequired: seed.metresRequired ?? null,
    };
  }

  const resources = params.resources.map((r) => ({
    id: r.id,
    name: r.name,
    capabilities: [...r.capabilities],
    downtimeWindows: [...(downtimeByResource.get(r.id) ?? [])],
  }));

  return {
    calendarId: resolvedCalendarId,
    degradations: [...new Set(degradations)],
    readinessByJob,
    input: {
      resources,
      jobs,
      shifts,
      seed: params.seed,
      emptyShiftsBlock: true,
    },
  };
}

/**
 * WRITE path: persist an advisory schedule run. Always advisory=true.
 */
export async function writeScheduleRun(params: {
  calendarId: string | null;
  seed?: number;
  input: ScheduleInput;
  result: ScheduleOutput;
  degradations: SchedulingDegradation[];
  ownerUserId: string;
}): Promise<string> {
  const db = supabase as any;
  const { data, error } = await db
    .from('fabricator_schedule_runs')
    .insert({
      owner_user_id: params.ownerUserId,
      calendar_id: params.calendarId,
      seed: params.seed ?? null,
      advisory: true,
      input_payload: {
        ...params.input,
        degradations: params.degradations,
      },
      result_payload: {
        ...params.result,
        degradations: params.degradations,
        advisory: true,
      },
    })
    .select('id')
    .single();
  if (error) throw new Error(`fabricator_schedule_runs write failed: ${error.message}`);
  if (!data?.id) throw new Error('fabricator_schedule_runs write returned no id');
  return String(data.id);
}

/**
 * WRITE path: reserve material via server RPC (no client availability).
 */
export async function reserveMaterialViaRpc(params: {
  profileId: string;
  metres: number;
  idempotencyKey: string;
  jobId?: string | null;
}): Promise<string> {
  const { data, error } = await (supabase as any).rpc('reserve_fabricator_material', {
    p_profile_id: params.profileId,
    p_metres: params.metres,
    p_idempotency_key: params.idempotencyKey,
    p_job_id: params.jobId ?? null,
  });
  if (error) throw new Error(error.message ?? 'reserve_fabricator_material failed');
  if (typeof data !== 'string' || !data) {
    throw new Error('reserve_fabricator_material returned no reservation id');
  }
  return data;
}
