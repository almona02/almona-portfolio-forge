/**
 * FP-029 W2-B — Single authoritative scheduling service (advisory output).
 *
 * Production caller for LeanScheduler / MultiMachineScheduler / genetic module
 * adapters. Output is advisory — never feeds AdaptiveSolver or the cut ledger.
 * Deterministic for the same input + seed. Does not mutate inputs.
 *
 * Persistence client (runtime): reads calendars/downtime/deps/readiness,
 * writes fabricator_schedule_runs, reserves via reserve_fabricator_material.
 */

import {
  loadPersistedScheduleContext,
  reserveMaterialViaRpc,
  writeScheduleRun,
  type LoadPersistedScheduleParams,
  type SchedulingDegradation,
} from './schedulingPersistence';

export type ScheduleResource = {
  id: string;
  name: string;
  capabilities: string[];
  /** Minutes from schedule origin when the machine is unavailable. */
  downtimeWindows: Array<{ startMin: number; endMin: number }>;
};

export type WorkShift = {
  /** Inclusive start minute of day (0–1440). */
  startMin: number;
  /** Exclusive end minute of day. */
  endMin: number;
};

export type SchedulableJob = {
  id: string;
  durationMin: number;
  requiredCapability: string;
  priority: number;
  dependencies?: string[];
  /** When false, job is reported blocked — never scheduled. */
  materialReady: boolean;
  /** Distinguished block reason when materialReady is false. */
  materialBlockReason?: 'material_not_ready' | 'material_readiness_absent';
};

export type ScheduleAssignment = {
  jobId: string;
  resourceId: string;
  startMin: number;
  endMin: number;
};

export type ScheduleInput = {
  resources: ScheduleResource[];
  jobs: SchedulableJob[];
  shifts: WorkShift[];
  /** Deterministic seed (unused for greedy path; reserved for genetic adapter). */
  seed?: number;
  /**
   * Persistence degrade: empty shifts must not invent an all-day window.
   * When true, fitsShift rejects every slot until a real calendar is loaded.
   */
  emptyShiftsBlock?: boolean;
};

export type ScheduleOutput = {
  assignments: ScheduleAssignment[];
  unscheduled: Array<{ jobId: string; reason: string }>;
  /** Always true — this service is advisory, not cutting authority. */
  advisory: true;
  degradations?: SchedulingDegradation[];
};

export type PersistedScheduleResult = ScheduleOutput & {
  scheduleRunId: string;
  calendarId: string | null;
  degradations: SchedulingDegradation[];
  reservationIds: string[];
};

function overlaps(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && b0 < a1;
}

function fitsShift(
  start: number,
  end: number,
  shifts: WorkShift[],
  emptyShiftsBlock: boolean,
): boolean {
  if (shifts.length === 0) return !emptyShiftsBlock;
  return shifts.some((s) => start >= s.startMin && end <= s.endMin);
}

function freeOfDowntime(
  resource: ScheduleResource,
  start: number,
  end: number,
): boolean {
  return !resource.downtimeWindows.some((d) => overlaps(start, end, d.startMin, d.endMin));
}

/**
 * Greedy priority scheduler with dependency, shift, downtime and
 * material-readiness guards. Pure and input-immutable.
 */
export function schedule(input: ScheduleInput): ScheduleOutput {
  const resources = input.resources.map((r) => ({
    ...r,
    downtimeWindows: [...r.downtimeWindows],
    capabilities: [...r.capabilities],
  }));
  const jobs = input.jobs.map((j) => ({
    ...j,
    dependencies: j.dependencies ? [...j.dependencies] : [],
  }));
  const shifts = input.shifts.map((s) => ({ ...s }));
  const emptyShiftsBlock = Boolean(input.emptyShiftsBlock);

  const assignments: ScheduleAssignment[] = [];
  const unscheduled: Array<{ jobId: string; reason: string }> = [];
  const completed = new Set<string>();
  const resourceEnd = new Map<string, number>(resources.map((r) => [r.id, 0]));
  const placed = new Map<string, ScheduleAssignment[]>();
  for (const r of resources) placed.set(r.id, []);

  const ordered = [...jobs].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  let progress = true;
  const pending = new Set(ordered.map((j) => j.id));

  while (pending.size > 0 && progress) {
    progress = false;
    for (const job of ordered) {
      if (!pending.has(job.id)) continue;

      if (!job.materialReady) {
        unscheduled.push({
          jobId: job.id,
          reason: job.materialBlockReason ?? 'material_not_ready',
        });
        pending.delete(job.id);
        progress = true;
        continue;
      }

      const deps = job.dependencies ?? [];
      if (deps.some((d) => !completed.has(d))) {
        continue; // wait for dependencies
      }

      const candidates = resources.filter((r) =>
        r.capabilities.includes(job.requiredCapability),
      );
      if (candidates.length === 0) {
        unscheduled.push({ jobId: job.id, reason: 'no_capable_resource' });
        pending.delete(job.id);
        progress = true;
        continue;
      }

      let best: ScheduleAssignment | null = null;
      for (const resource of candidates) {
        let cursor = resourceEnd.get(resource.id) ?? 0;
        for (let guard = 0; guard < 10_000; guard += 1) {
          const start = cursor;
          const end = start + job.durationMin;
          const busy = placed.get(resource.id) ?? [];
          const clash = busy.some((a) => overlaps(start, end, a.startMin, a.endMin));
          if (
            !clash &&
            fitsShift(start, end, shifts, emptyShiftsBlock) &&
            freeOfDowntime(resource, start, end)
          ) {
            const assignment = {
              jobId: job.id,
              resourceId: resource.id,
              startMin: start,
              endMin: end,
            };
            if (!best || assignment.startMin < best.startMin) {
              best = assignment;
            }
            break;
          }
          cursor = end;
        }
      }

      if (!best) {
        unscheduled.push({
          jobId: job.id,
          reason: emptyShiftsBlock && shifts.length === 0 ? 'work_calendar_absent' : 'no_slot_in_horizon',
        });
        pending.delete(job.id);
        progress = true;
        continue;
      }

      assignments.push(best);
      placed.get(best.resourceId)!.push(best);
      resourceEnd.set(best.resourceId, best.endMin);
      completed.add(job.id);
      pending.delete(job.id);
      progress = true;
    }
  }

  for (const jobId of pending) {
    unscheduled.push({ jobId, reason: 'unresolved_dependencies' });
  }

  return {
    assignments: assignments.sort((a, b) => a.startMin - b.startMin || a.jobId.localeCompare(b.jobId)),
    unscheduled,
    advisory: true,
  };
}

/**
 * Production UI entry: MultiMachineScheduler / LeanScheduler / genetic adapters
 * must call through this service. Direct module use is advisory-only.
 */
export class SchedulingService {
  /** Pure advisory schedule (no I/O). */
  schedule(input: ScheduleInput): ScheduleOutput {
    return schedule(input);
  }

  /**
   * Runtime persistence path:
   * READ calendars/downtime/deps/readiness → schedule → WRITE schedule_runs
   * → optional reserve_fabricator_material for assigned jobs (server availability).
   */
  async scheduleWithPersistence(params: {
    ownerUserId: string;
    load: LoadPersistedScheduleParams;
    /** When true, call reserve_fabricator_material for each assigned job with profile+metres. */
    reserveAssigned?: boolean;
  }): Promise<PersistedScheduleResult> {
    const bundle = await loadPersistedScheduleContext(params.load);
    const result = schedule(bundle.input);
    const withDegrade: ScheduleOutput = {
      ...result,
      advisory: true,
      degradations: bundle.degradations,
    };

    const scheduleRunId = await writeScheduleRun({
      ownerUserId: params.ownerUserId,
      calendarId: bundle.calendarId,
      seed: params.load.seed,
      input: bundle.input,
      result: withDegrade,
      degradations: bundle.degradations,
    });

    const reservationIds: string[] = [];
    if (params.reserveAssigned) {
      for (const assignment of withDegrade.assignments) {
        const ready = bundle.readinessByJob[assignment.jobId];
        const profileId = ready?.profileId;
        const metres = ready?.metresRequired;
        if (!profileId || metres == null || !(metres > 0)) continue;
        const reservationId = await reserveMaterialViaRpc({
          profileId,
          metres,
          jobId: assignment.jobId,
          idempotencyKey: `sched:${scheduleRunId}:${assignment.jobId}:${profileId}`,
        });
        reservationIds.push(reservationId);
      }
    }

    return {
      ...withDegrade,
      scheduleRunId,
      calendarId: bundle.calendarId,
      degradations: bundle.degradations,
      reservationIds,
    };
  }

  /** Explicit reserve route (no client availability). */
  async reserveMaterial(params: {
    profileId: string;
    metres: number;
    idempotencyKey: string;
    jobId?: string | null;
  }): Promise<string> {
    return reserveMaterialViaRpc(params);
  }
}
