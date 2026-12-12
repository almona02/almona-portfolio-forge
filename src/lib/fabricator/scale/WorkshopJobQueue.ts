/**
 * FP-029 W3-B — Bounded per-workshop job queue.
 * Cancellation, timeouts, job IDs. Retry only for work marked idempotent.
 * Stock/release retries must reuse W2 RPC idempotency keys (not invent new ones).
 */

export type WorkshopJobKind = 'advisory' | 'idempotent_rpc';

export type WorkshopJob<T = unknown> = {
  id: string;
  workshopId: string;
  kind: WorkshopJobKind;
  /** Required for idempotent_rpc — retries MUST reuse this key. */
  idempotencyKey?: string;
  timeoutMs: number;
  run: (ctx: { signal: AbortSignal; idempotencyKey?: string; attempt: number }) => Promise<T>;
};

export type WorkshopJobResult<T = unknown> =
  | { ok: true; jobId: string; value: T; attempts: number; queueWaitMs: number; durationMs: number }
  | {
      ok: false;
      jobId: string;
      error: string;
      attempts: number;
      queueWaitMs: number;
      cancelled?: boolean;
      timedOut?: boolean;
    };

export type WorkshopQueueOptions = {
  /** Max concurrent running jobs per workshop. */
  concurrencyPerWorkshop: number;
  /** Max queued+running jobs per workshop before reject. */
  maxQueueDepthPerWorkshop: number;
  /** Global max concurrent across all workshops. */
  globalConcurrency: number;
};

type InternalJob<T> = {
  job: WorkshopJob<T>;
  enqueuedAt: number;
  attempts: number;
  resolve: (r: WorkshopJobResult<T>) => void;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout> | null;
};

const DEFAULTS: WorkshopQueueOptions = {
  concurrencyPerWorkshop: 3,
  maxQueueDepthPerWorkshop: 32,
  globalConcurrency: 12,
};

export class WorkshopJobQueue {
  private readonly opts: WorkshopQueueOptions;
  private readonly waiting = new Map<string, Array<InternalJob<unknown>>>();
  private readonly running = new Map<string, Set<string>>();
  private globalRunning = 0;
  private readonly byId = new Map<string, InternalJob<unknown>>();

  constructor(opts: Partial<WorkshopQueueOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    if (this.opts.concurrencyPerWorkshop < 1) throw new Error('concurrencyPerWorkshop >= 1');
    if (this.opts.maxQueueDepthPerWorkshop < 1) throw new Error('maxQueueDepthPerWorkshop >= 1');
  }

  getStats() {
    let queued = 0;
    for (const q of this.waiting.values()) queued += q.length;
    let running = 0;
    for (const s of this.running.values()) running += s.size;
    return { queued, running, globalRunning: this.globalRunning };
  }

  enqueue<T>(job: WorkshopJob<T>): Promise<WorkshopJobResult<T>> {
    if (!job.id?.trim()) throw new Error('job.id required');
    if (!job.workshopId?.trim()) throw new Error('job.workshopId required');
    if (job.kind === 'idempotent_rpc' && (!job.idempotencyKey || job.idempotencyKey.trim().length < 8)) {
      throw new Error('idempotent_rpc jobs require idempotencyKey (>=8 chars)');
    }
    if (this.byId.has(job.id)) {
      return Promise.resolve({
        ok: false,
        jobId: job.id,
        error: 'duplicate_job_id',
        attempts: 0,
        queueWaitMs: 0,
      });
    }

    const workshopQueued = (this.waiting.get(job.workshopId)?.length ?? 0)
      + (this.running.get(job.workshopId)?.size ?? 0);
    if (workshopQueued >= this.opts.maxQueueDepthPerWorkshop) {
      return Promise.resolve({
        ok: false,
        jobId: job.id,
        error: 'queue_saturated',
        attempts: 0,
        queueWaitMs: 0,
      });
    }

    return new Promise<WorkshopJobResult<T>>((resolve) => {
      const controller = new AbortController();
      const internal: InternalJob<T> = {
        job,
        enqueuedAt: Date.now(),
        attempts: 0,
        resolve: resolve as (r: WorkshopJobResult<unknown>) => void,
        controller,
        timer: null,
      };
      this.byId.set(job.id, internal as InternalJob<unknown>);
      const q = this.waiting.get(job.workshopId) ?? [];
      q.push(internal as InternalJob<unknown>);
      this.waiting.set(job.workshopId, q);
      this.pump();
    });
  }

  cancel(jobId: string, reason = 'cancelled'): boolean {
    const internal = this.byId.get(jobId);
    if (!internal) return false;
    internal.controller.abort(reason);

    const q = this.waiting.get(internal.job.workshopId);
    if (q) {
      const idx = q.findIndex((j) => j.job.id === jobId);
      if (idx >= 0) {
        q.splice(idx, 1);
        this.finish(internal, {
          ok: false,
          jobId,
          error: reason,
          attempts: internal.attempts,
          queueWaitMs: Date.now() - internal.enqueuedAt,
          cancelled: true,
        });
        return true;
      }
    }
    return true; // running job will observe abort
  }

  /** Retry only idempotent_rpc jobs; reuses the same idempotencyKey. */
  async retryIdempotent<T>(jobId: string, factory: () => WorkshopJob<T>): Promise<WorkshopJobResult<T>> {
    const next = factory();
    if (next.kind !== 'idempotent_rpc') {
      return {
        ok: false,
        jobId,
        error: 'retry_only_allowed_for_idempotent_rpc',
        attempts: 0,
        queueWaitMs: 0,
      };
    }
    if (!next.idempotencyKey || next.idempotencyKey.trim().length < 8) {
      return {
        ok: false,
        jobId,
        error: 'retry_requires_same_idempotency_key',
        attempts: 0,
        queueWaitMs: 0,
      };
    }
    // New job id for queue tracking; idempotency key is the stock/release authority.
    return this.enqueue({ ...next, id: `${next.id}:retry:${Date.now()}` });
  }

  private pump(): void {
    for (const [workshopId, q] of this.waiting) {
      while (q.length > 0) {
        const runningSet = this.running.get(workshopId) ?? new Set<string>();
        if (runningSet.size >= this.opts.concurrencyPerWorkshop) break;
        if (this.globalRunning >= this.opts.globalConcurrency) return;

        const next = q.shift()!;
        runningSet.add(next.job.id);
        this.running.set(workshopId, runningSet);
        this.globalRunning += 1;
        void this.execute(next);
      }
    }
  }

  private async execute(internal: InternalJob<unknown>): Promise<void> {
    const queueWaitMs = Date.now() - internal.enqueuedAt;
    internal.attempts += 1;
    const started = Date.now();

    internal.timer = setTimeout(() => {
      internal.controller.abort('timeout');
    }, internal.job.timeoutMs);

    try {
      if (internal.controller.signal.aborted) {
        throw Object.assign(new Error('aborted'), { cancelled: true });
      }
      const value = await internal.job.run({
        signal: internal.controller.signal,
        idempotencyKey: internal.job.idempotencyKey,
        attempt: internal.attempts,
      });
      if (internal.controller.signal.aborted) {
        const reason = String(internal.controller.signal.reason ?? 'cancelled');
        this.finish(internal, {
          ok: false,
          jobId: internal.job.id,
          error: reason,
          attempts: internal.attempts,
          queueWaitMs,
          cancelled: reason !== 'timeout',
          timedOut: reason === 'timeout',
        });
        return;
      }
      this.finish(internal, {
        ok: true,
        jobId: internal.job.id,
        value,
        attempts: internal.attempts,
        queueWaitMs,
        durationMs: Date.now() - started,
      });
    } catch (err) {
      const reason = String(internal.controller.signal.reason ?? (err instanceof Error ? err.message : String(err)));
      const timedOut = reason === 'timeout' || /timeout/i.test(reason);
      this.finish(internal, {
        ok: false,
        jobId: internal.job.id,
        error: reason,
        attempts: internal.attempts,
        queueWaitMs,
        cancelled: !timedOut && internal.controller.signal.aborted,
        timedOut,
      });
    }
  }

  private finish(internal: InternalJob<unknown>, result: WorkshopJobResult<unknown>): void {
    if (internal.timer) clearTimeout(internal.timer);
    const workshopId = internal.job.workshopId;
    const runningSet = this.running.get(workshopId);
    if (runningSet?.delete(internal.job.id)) {
      this.globalRunning = Math.max(0, this.globalRunning - 1);
    }
    this.byId.delete(internal.job.id);
    internal.resolve(result);
    this.pump();
  }
}
