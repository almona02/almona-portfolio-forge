import { describe, expect, it } from 'vitest';
import { WorkshopJobQueue } from './WorkshopJobQueue';

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(String(signal.reason ?? 'aborted')));
      return;
    }
    const t = setTimeout(() => resolve(), ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new Error(String(signal.reason ?? 'aborted')));
    });
  });
}

describe('WorkshopJobQueue (FP-029 W3-B)', () => {
  it('bounds per-workshop concurrency and records queue wait', async () => {
    const q = new WorkshopJobQueue({ concurrencyPerWorkshop: 1, maxQueueDepthPerWorkshop: 8, globalConcurrency: 4 });
    const order: string[] = [];
    const a = q.enqueue({
      id: 'a',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 2000,
      run: async () => {
        order.push('a-start');
        await sleep(40);
        order.push('a-end');
        return 1;
      },
    });
    const b = q.enqueue({
      id: 'b',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 2000,
      run: async () => {
        order.push('b-start');
        return 2;
      },
    });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.ok && rb.ok).toBe(true);
    expect(order).toEqual(['a-start', 'a-end', 'b-start']);
    if (rb.ok) expect(rb.queueWaitMs).toBeGreaterThanOrEqual(30);
  });

  it('rejects when queue is saturated', async () => {
    const q = new WorkshopJobQueue({ concurrencyPerWorkshop: 1, maxQueueDepthPerWorkshop: 1, globalConcurrency: 1 });
    const blocker = q.enqueue({
      id: 'block',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 2000,
      run: async ({ signal }) => {
        await sleep(80, signal);
        return true;
      },
    });
    await sleep(5);
    const overflow = await q.enqueue({
      id: 'overflow',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 500,
      run: async () => true,
    });
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.error).toBe('queue_saturated');
    await blocker;
  });

  it('cancels queued work and times out running work', async () => {
    const q = new WorkshopJobQueue({ concurrencyPerWorkshop: 1, maxQueueDepthPerWorkshop: 8, globalConcurrency: 2 });
    const slow = q.enqueue({
      id: 'slow',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 30,
      run: async ({ signal }) => {
        await sleep(500, signal);
        return 'nope';
      },
    });
    const queued = q.enqueue({
      id: 'queued',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 2000,
      run: async () => 'never',
    });
    await sleep(5);
    expect(q.cancel('queued')).toBe(true);
    const [rs, rq] = await Promise.all([slow, queued]);
    expect(rs.ok).toBe(false);
    if (!rs.ok) expect(rs.timedOut || /timeout/i.test(rs.error)).toBe(true);
    expect(rq.ok).toBe(false);
    if (!rq.ok) expect(rq.cancelled).toBe(true);
  });

  it('retries only idempotent_rpc and reuses the same idempotency key (no double stock)', async () => {
    const q = new WorkshopJobQueue({ concurrencyPerWorkshop: 2, maxQueueDepthPerWorkshop: 8, globalConcurrency: 4 });
    const keys: string[] = [];
    const job = {
      id: 'reserve-1',
      workshopId: 'w1',
      kind: 'idempotent_rpc' as const,
      idempotencyKey: 'reserve:profile:PS-1:job-1',
      timeoutMs: 1000,
      run: async ({ idempotencyKey, attempt }: { idempotencyKey?: string; attempt: number }) => {
        keys.push(`${idempotencyKey}:${attempt}`);
        if (attempt === 1) throw new Error('transient');
        return { reservationId: 'res-1', key: idempotencyKey };
      },
    };

    const first = await q.enqueue(job);
    expect(first.ok).toBe(false);

    const second = await q.retryIdempotent('reserve-1', () => ({
      ...job,
      id: 'reserve-1',
      run: async ({ idempotencyKey, attempt }) => {
        keys.push(`${idempotencyKey}:${attempt}`);
        return { reservationId: 'res-1', key: idempotencyKey };
      },
    }));
    expect(second.ok).toBe(true);
    expect(keys.every((k) => k.startsWith('reserve:profile:PS-1:job-1:'))).toBe(true);
    expect(new Set(keys.map((k) => k.split(':').slice(0, -1).join(':'))).size).toBe(1);

    const advisoryRetry = await q.retryIdempotent('x', () => ({
      id: 'adv',
      workshopId: 'w1',
      kind: 'advisory',
      timeoutMs: 100,
      run: async () => 1,
    }));
    expect(advisoryRetry.ok).toBe(false);
    if (!advisoryRetry.ok) expect(advisoryRetry.error).toMatch(/idempotent_rpc/);
  });
});
