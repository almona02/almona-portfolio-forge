import { beforeEach, describe, expect, it, vi } from 'vitest';

const fromMock = vi.fn();
const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

import { schedule, SchedulingService } from './SchedulingService';

describe('SchedulingService (FP-029 W2-B)', () => {
  const resources = [
    {
      id: 'saw-1',
      name: 'DC Saw',
      capabilities: ['cut'],
      downtimeWindows: [{ startMin: 120, endMin: 180 }],
    },
    {
      id: 'cnc-1',
      name: 'CNC',
      capabilities: ['machine'],
      downtimeWindows: [],
    },
  ];
  const shifts = [{ startMin: 0, endMin: 480 }];

  it('is deterministic and does not mutate inputs', () => {
    const jobs = [
      { id: 'j1', durationMin: 30, requiredCapability: 'cut', priority: 1, materialReady: true },
      { id: 'j2', durationMin: 20, requiredCapability: 'cut', priority: 2, materialReady: true },
    ];
    const snapshot = JSON.stringify({ resources, jobs, shifts });
    const a = schedule({ resources, jobs, shifts, seed: 1 });
    const b = schedule({ resources, jobs, shifts, seed: 1 });
    expect(a).toEqual(b);
    expect(JSON.stringify({ resources, jobs, shifts })).toBe(snapshot);
    expect(a.advisory).toBe(true);
  });

  it('dependency order: child starts at/after parent end', () => {
    const result = schedule({
      resources,
      shifts,
      jobs: [
        { id: 'parent', durationMin: 30, requiredCapability: 'cut', priority: 1, materialReady: true },
        {
          id: 'child',
          durationMin: 20,
          requiredCapability: 'cut',
          priority: 10,
          materialReady: true,
          dependencies: ['parent'],
        },
      ],
    });
    const parent = result.assignments.find((a) => a.jobId === 'parent')!;
    const child = result.assignments.find((a) => a.jobId === 'child')!;
    expect(child.startMin).toBeGreaterThanOrEqual(parent.endMin);
  });

  it('maintenance window skipped: assignment does not overlap downtime', () => {
    const result = schedule({
      resources,
      shifts,
      jobs: [
        { id: 'long', durationMin: 60, requiredCapability: 'cut', priority: 1, materialReady: true },
      ],
    });
    const a = result.assignments[0];
    expect(a).toBeDefined();
    expect(!(a.startMin < 180 && 120 < a.endMin)).toBe(true);
    expect(a.endMin).toBeLessThanOrEqual(480);
  });

  it('material-not-ready blocked', () => {
    const result = schedule({
      resources,
      shifts,
      jobs: [
        { id: 'blocked', durationMin: 10, requiredCapability: 'cut', priority: 1, materialReady: false },
      ],
    });
    expect(result.assignments).toHaveLength(0);
    expect(result.unscheduled[0]).toEqual({
      jobId: 'blocked',
      reason: 'material_not_ready',
    });
  });

  it('reports unschedulable capability gaps instead of dropping silently', () => {
    const result = new SchedulingService().schedule({
      resources,
      shifts,
      jobs: [
        { id: 'weld', durationMin: 15, requiredCapability: 'weld', priority: 1, materialReady: true },
      ],
    });
    expect(result.unscheduled[0].reason).toBe('no_capable_resource');
  });

  it('prevents overlapping assignments on one machine', () => {
    const result = schedule({
      resources,
      shifts,
      jobs: [
        { id: 'a', durationMin: 40, requiredCapability: 'cut', priority: 2, materialReady: true },
        { id: 'b', durationMin: 40, requiredCapability: 'cut', priority: 1, materialReady: true },
      ],
    });
    const onSaw = result.assignments.filter((x) => x.resourceId === 'saw-1');
    expect(onSaw.length).toBe(2);
    const [first, second] = onSaw.sort((x, y) => x.startMin - y.startMin);
    expect(second.startMin).toBeGreaterThanOrEqual(first.endMin);
  });

  it('emptyShiftsBlock: absent calendar does not invent an all-day window', () => {
    const result = schedule({
      resources,
      shifts: [],
      emptyShiftsBlock: true,
      jobs: [
        { id: 'j1', durationMin: 10, requiredCapability: 'cut', priority: 1, materialReady: true },
      ],
    });
    expect(result.assignments).toHaveLength(0);
    expect(result.unscheduled[0].reason).toBe('work_calendar_absent');
  });
});

describe('SchedulingService persistence client (W2-B)', () => {
  function chain(result: { data: unknown; error: null | { message: string } }) {
    const builder: Record<string, unknown> = {};
    builder.select = vi.fn(() => builder);
    builder.eq = vi.fn(() => builder);
    builder.in = vi.fn(() => builder);
    builder.insert = vi.fn(() => builder);
    builder.maybeSingle = vi.fn(async () => result);
    builder.single = vi.fn(async () => result);
    // For .in().thenable style — many queries await the builder directly after .in()
    builder.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return builder;
  }

  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
  });

  it('reads persistence tables, writes schedule_runs, reserves via RPC', async () => {
    const origin = new Date('2026-12-12T08:00:00.000Z');
    fromMock.mockImplementation((table: string) => {
      if (table === 'fabricator_work_calendars') {
        return chain({
          data: { id: 'cal-1', shifts: [{ startMin: 0, endMin: 480 }] },
          error: null,
        });
      }
      if (table === 'fabricator_machine_downtime') {
        return chain({
          data: [
            {
              resource_id: 'saw-1',
              start_at: '2026-12-12T10:00:00.000Z', // +120 min
              end_at: '2026-12-12T11:00:00.000Z', // +180 min
            },
          ],
          error: null,
        });
      }
      if (table === 'fabricator_job_dependencies') {
        return chain({
          data: [{ job_id: 'child', depends_on_job_id: 'parent' }],
          error: null,
        });
      }
      if (table === 'fabricator_material_readiness') {
        return chain({
          data: [
            { job_id: 'parent', profile_id: 'PS-1', ready: true, metres_required: 12 },
            { job_id: 'child', profile_id: 'PS-1', ready: true, metres_required: 8 },
            { job_id: 'blocked', profile_id: 'PS-1', ready: false, metres_required: 5 },
          ],
          error: null,
        });
      }
      if (table === 'fabricator_schedule_runs') {
        return chain({ data: { id: 'run-1' }, error: null });
      }
      return chain({ data: null, error: { message: `unexpected table ${table}` } });
    });
    rpcMock.mockResolvedValue({ data: 'res-1', error: null });

    const svc = new SchedulingService();
    const result = await svc.scheduleWithPersistence({
      ownerUserId: 'user-1',
      reserveAssigned: true,
      load: {
        calendarId: 'cal-1',
        originAt: origin,
        seed: 3,
        resources: [{ id: 'saw-1', name: 'Saw', capabilities: ['cut'] }],
        jobs: [
          { id: 'parent', durationMin: 30, requiredCapability: 'cut', priority: 1 },
          { id: 'child', durationMin: 20, requiredCapability: 'cut', priority: 10 },
          { id: 'blocked', durationMin: 10, requiredCapability: 'cut', priority: 5 },
        ],
      },
    });

    expect(result.advisory).toBe(true);
    expect(result.scheduleRunId).toBe('run-1');
    expect(result.unscheduled.some((u) => u.jobId === 'blocked' && u.reason === 'material_not_ready')).toBe(
      true,
    );
    const parent = result.assignments.find((a) => a.jobId === 'parent')!;
    const child = result.assignments.find((a) => a.jobId === 'child')!;
    expect(child.startMin).toBeGreaterThanOrEqual(parent.endMin);
    for (const a of result.assignments) {
      expect(!(a.startMin < 180 && a.endMin > 120)).toBe(true);
    }
    expect(fromMock).toHaveBeenCalledWith('fabricator_work_calendars');
    expect(fromMock).toHaveBeenCalledWith('fabricator_machine_downtime');
    expect(fromMock).toHaveBeenCalledWith('fabricator_job_dependencies');
    expect(fromMock).toHaveBeenCalledWith('fabricator_material_readiness');
    expect(fromMock).toHaveBeenCalledWith('fabricator_schedule_runs');
    expect(rpcMock).toHaveBeenCalledWith(
      'reserve_fabricator_material',
      expect.objectContaining({
        p_profile_id: 'PS-1',
        p_idempotency_key: expect.stringContaining('sched:run-1:'),
      }),
    );
    expect(result.reservationIds.length).toBeGreaterThan(0);
  });

  it('states calendar/readiness absence without inventing defaults', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'fabricator_work_calendars') {
        return chain({ data: null, error: null });
      }
      if (table === 'fabricator_machine_downtime') {
        return chain({ data: [], error: null });
      }
      if (table === 'fabricator_job_dependencies') {
        return chain({ data: [], error: null });
      }
      if (table === 'fabricator_material_readiness') {
        return chain({ data: [], error: null });
      }
      if (table === 'fabricator_schedule_runs') {
        return chain({ data: { id: 'run-deg' }, error: null });
      }
      return chain({ data: null, error: null });
    });

    const svc = new SchedulingService();
    const result = await svc.scheduleWithPersistence({
      ownerUserId: 'user-1',
      load: {
        calendarId: 'missing-cal',
        originAt: new Date('2026-12-12T08:00:00.000Z'),
        resources: [{ id: 'saw-1', name: 'Saw', capabilities: ['cut'] }],
        jobs: [{ id: 'j1', durationMin: 10, requiredCapability: 'cut', priority: 1 }],
      },
    });

    expect(result.degradations).toEqual(
      expect.arrayContaining(['work_calendar_absent', 'material_readiness_absent']),
    );
    expect(result.assignments).toHaveLength(0);
    expect(result.unscheduled[0].reason).toMatch(/material_readiness_absent|work_calendar_absent/);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
