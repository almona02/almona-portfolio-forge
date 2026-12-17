/**
 * Performance Optimizer — Dual-Output / fabricator hot path utilities.
 * FP-029 W3-C: cacheSet enforces MAX_SIZE on write; debounce cancels superseded
 * callers; worker wrapper reuses a bounded pool with correlation + timeout.
 */

import { CACHE_CONFIG, PROGRESSIVE_LOADING } from './performanceConstants';

export type DebouncedCall<T> =
  | { status: 'settled'; value: T }
  | { status: 'cancelled'; reason: 'superseded' };

type CacheEntry = { data: unknown; timestamp: number; scope: string };

type PendingWorkerRequest = {
  id: string;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type WorkerSlot = {
  scriptUrl: string;
  worker: Worker;
  pending: Map<string, PendingWorkerRequest>;
};

export class PerformanceOptimizer {
  private static readonly CACHE_DURATION = CACHE_CONFIG.DURATION_MS;
  private static cache = new Map<string, CacheEntry>();
  private static identityScope = 'global';
  private static workerSlots = new Map<string, WorkerSlot>();
  private static readonly MAX_WORKERS = 2;

  /** Scope cache keys to a workflow identity; clears previous scope entries. */
  static setIdentityScope(scope: string): void {
    const next = String(scope ?? '').trim() || 'global';
    if (next === this.identityScope) return;
    this.cacheClear();
    this.identityScope = next;
  }

  static getIdentityScope(): string {
    return this.identityScope;
  }

  static scopedKey(parts: Array<string | number | null | undefined>): string {
    return `${this.identityScope}:${parts.map((p) => String(p ?? '')).join('|')}`;
  }

  /**
   * Debounce that settles the latest caller and cancels superseded promises.
   */
  static debounce<T extends (...args: any[]) => any>(
    func: T,
    wait: number,
  ): (...args: Parameters<T>) => Promise<DebouncedCall<Awaited<ReturnType<T>>>> {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let lastArgs: Parameters<T> | null = null;
    let generation = 0;
    const waiters = new Map<
      number,
      {
        resolve: (v: DebouncedCall<Awaited<ReturnType<T>>>) => void;
      }
    >();

    return (...args: Parameters<T>): Promise<DebouncedCall<Awaited<ReturnType<T>>>> => {
      return new Promise((resolve, reject) => {
        const myGen = ++generation;
        // Cancel every prior waiter.
        for (const [gen, waiter] of waiters) {
          if (gen !== myGen) {
            waiter.resolve({ status: 'cancelled', reason: 'superseded' });
            waiters.delete(gen);
          }
        }
        waiters.set(myGen, { resolve });
        lastArgs = args;

        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => {
          const argsToRun = lastArgs;
          timeout = null;
          lastArgs = null;
          const waiter = waiters.get(myGen);
          waiters.delete(myGen);
          if (!waiter || !argsToRun) return;
          if (myGen !== generation) {
            waiter.resolve({ status: 'cancelled', reason: 'superseded' });
            return;
          }
          void Promise.resolve(func(...argsToRun)).then(
            (value) => waiter.resolve({ status: 'settled', value }),
            (error) => reject(error),
          );
        }, wait);
      });
    };
  }

  static cacheGet<T>(key: string): T | null {
    const cached = this.cache.get(key);
    if (!cached) return null;
    const now = Date.now();
    if (now - cached.timestamp > this.CACHE_DURATION) {
      this.cache.delete(key);
      return null;
    }
    return cached.data as T;
  }

  /**
   * Store data in cache — enforces MAX_SIZE (50) on every write via LRU eviction.
   */
  static cacheSet(key: string, data: unknown): void {
    const now = Date.now();
    // Refresh write order: delete+set so Map insertion order tracks LRU.
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, { data, timestamp: now, scope: this.identityScope });

    // Drop expired first.
    for (const [k, entry] of this.cache) {
      if (now - entry.timestamp > this.CACHE_DURATION) this.cache.delete(k);
    }

    while (this.cache.size > CACHE_CONFIG.MAX_SIZE) {
      const oldest = this.cache.keys().next().value as string | undefined;
      if (!oldest) break;
      this.cache.delete(oldest);
    }
  }

  static cacheDelete(key: string): void {
    this.cache.delete(key);
  }

  static cacheClear(): void {
    this.cache.clear();
  }

  /** Clear entries for the current (or provided) identity scope. */
  static cacheClearScope(scope?: string): void {
    const target = scope ?? this.identityScope;
    for (const [k, entry] of this.cache) {
      if (entry.scope === target || k.startsWith(`${target}:`)) this.cache.delete(k);
    }
  }

  /**
   * Reuse a bounded Worker with request correlation + timeout (not spawn-per-call).
   */
  static createWorker<T, R>(
    workerScript: string,
    options: { timeoutMs?: number } = {},
  ): (data: T) => Promise<R> {
    const timeoutMs = options.timeoutMs ?? 15_000;
    const scriptUrl = workerScript;

    const ensureSlot = (): WorkerSlot => {
      let slot = this.workerSlots.get(scriptUrl);
      if (slot) return slot;
      if (this.workerSlots.size >= this.MAX_WORKERS) {
        // Evict an idle slot (no pending) or the first entry.
        for (const [url, s] of this.workerSlots) {
          if (s.pending.size === 0) {
            s.worker.terminate();
            this.workerSlots.delete(url);
            break;
          }
        }
        if (this.workerSlots.size >= this.MAX_WORKERS) {
          const [url, s] = this.workerSlots.entries().next().value as [string, WorkerSlot];
          for (const p of s.pending.values()) {
            clearTimeout(p.timer);
            p.reject(new Error('worker_evicted'));
          }
          s.worker.terminate();
          this.workerSlots.delete(url);
        }
      }
      const worker = new Worker(scriptUrl, { type: 'module' });
      slot = { scriptUrl, worker, pending: new Map() };
      worker.onmessage = (event: MessageEvent) => {
        const payload = event.data as { requestId?: string; result?: unknown; error?: string };
        const requestId = payload?.requestId;
        if (!requestId) return;
        const pending = slot!.pending.get(requestId);
        if (!pending) return;
        clearTimeout(pending.timer);
        slot!.pending.delete(requestId);
        if (payload.error) pending.reject(new Error(payload.error));
        else pending.resolve(payload.result);
      };
      worker.onerror = (error) => {
        for (const p of slot!.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error(error.message || 'worker_error'));
        }
        slot!.pending.clear();
      };
      this.workerSlots.set(scriptUrl, slot);
      return slot;
    };

    return (data: T): Promise<R> => {
      try {
        const slot = ensureSlot();
        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        return new Promise<R>((resolve, reject) => {
          const timer = setTimeout(() => {
            slot.pending.delete(requestId);
            reject(new Error('worker_timeout'));
          }, timeoutMs);
          slot.pending.set(requestId, {
            id: requestId,
            resolve: (v) => resolve(v as R),
            reject,
            timer,
          });
          slot.worker.postMessage({ requestId, data });
        });
      } catch {
        return Promise.reject(new Error('Web Workers not supported'));
      }
    };
  }

  /** Terminate all reused workers (tests / teardown). */
  static disposeWorkers(): void {
    for (const slot of this.workerSlots.values()) {
      for (const p of slot.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('worker_disposed'));
      }
      slot.worker.terminate();
    }
    this.workerSlots.clear();
  }

  static async progressiveLoad<T, E>(
    essentialLoader: () => Promise<T>,
    enhancementLoader: () => Promise<E>,
    onEssentialLoaded: (data: T) => void,
    onEnhancementLoaded: (data: E) => void,
  ): Promise<void> {
    try {
      const essentialData = await essentialLoader();
      onEssentialLoaded(essentialData);
    } catch (error) {
      console.error('Essential data loading failed:', error);
      throw error;
    }

    setTimeout(() => {
      void (async () => {
        try {
          const enhancementData = await enhancementLoader();
          onEnhancementLoaded(enhancementData);
        } catch (error) {
          console.warn('Enhancement loading failed:', error);
        }
      })();
    }, PROGRESSIVE_LOADING.ENHANCEMENT_DELAY_MS);
  }

  static optimizeMemoryUsage(): void {
    const now = Date.now();
    for (const [key, value] of this.cache) {
      if (now - value.timestamp > this.CACHE_DURATION) this.cache.delete(key);
    }
    while (this.cache.size > CACHE_CONFIG.MAX_SIZE) {
      const oldest = this.cache.keys().next().value as string | undefined;
      if (!oldest) break;
      this.cache.delete(oldest);
    }
  }

  static getCacheStats(): { size: number; maxSize: number; scope: string } {
    return {
      size: this.cache.size,
      maxSize: CACHE_CONFIG.MAX_SIZE,
      scope: this.identityScope,
    };
  }
}
