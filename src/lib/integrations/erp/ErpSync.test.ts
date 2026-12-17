import { describe, expect, it, vi } from 'vitest';
import { ErpSync, STUDIO_COMMERCIAL_LEDGER_CONTRACT } from './ErpSync';

describe('ErpSync (W4-C / G17 scaffold)', () => {
  it('defaults to pending_acceptance scaffold with no production transport', () => {
    expect(STUDIO_COMMERCIAL_LEDGER_CONTRACT.status).toBe('pending_acceptance');
    expect(STUDIO_COMMERCIAL_LEDGER_CONTRACT.scaffold).toBe(true);
    expect(STUDIO_COMMERCIAL_LEDGER_CONTRACT.productionTransportAdapter).toBe(false);
    expect(STUDIO_COMMERCIAL_LEDGER_CONTRACT.productionCaller).toBe(false);
    expect(STUDIO_COMMERCIAL_LEDGER_CONTRACT.contractedAt).toBeNull();
  });

  it('blocks sync under default pending_acceptance', async () => {
    const post = vi.fn();
    const sync = new ErpSync({ post });
    const result = await sync.sync({
      entityType: 'order',
      entityId: 'ord-1',
      idempotencyKey: 'idem-blocked',
      payloadHash: 'hash-a',
      body: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/pending_acceptance/);
      expect(result.reason).toMatch(/scaffold/i);
    }
    expect(post).not.toHaveBeenCalled();
  });

  it('retries then succeeds when tests opt into contracted status', async () => {
    const post = vi
      .fn()
      .mockRejectedValueOnce(new Error('temp'))
      .mockResolvedValueOnce({ remoteId: 'remote-1' });
    const sync = new ErpSync({ post }, { maxAttempts: 3, contractStatus: 'contracted' });
    const result = await sync.sync({
      entityType: 'order',
      entityId: 'ord-1',
      idempotencyKey: 'idem-1',
      payloadHash: 'hash-a',
      body: { total: 10 },
    });
    expect(result).toMatchObject({ ok: true, reused: false, remoteId: 'remote-1', attempts: 2 });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('dedups identical idempotency key + hash', async () => {
    const post = vi.fn().mockResolvedValue({ remoteId: 'remote-1' });
    const sync = new ErpSync({ post }, { contractStatus: 'contracted' });
    const payload = {
      entityType: 'invoice' as const,
      entityId: 'inv-1',
      idempotencyKey: 'idem-2',
      payloadHash: 'hash-b',
      body: {},
    };
    await sync.sync(payload);
    const second = await sync.sync(payload);
    expect(second).toMatchObject({ ok: true, reused: true, remoteId: 'remote-1', attempts: 0 });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('fail-closes on idempotency hash conflict', async () => {
    const post = vi.fn().mockResolvedValue({ remoteId: 'remote-1' });
    const sync = new ErpSync({ post }, { contractStatus: 'contracted' });
    await sync.sync({
      entityType: 'payment',
      entityId: 'pay-1',
      idempotencyKey: 'idem-3',
      payloadHash: 'hash-c',
      body: {},
    });
    const conflict = await sync.sync({
      entityType: 'payment',
      entityId: 'pay-1',
      idempotencyKey: 'idem-3',
      payloadHash: 'hash-OTHER',
      body: {},
    });
    expect(conflict.ok).toBe(false);
  });

  it('reconciles ledger against expected keys', async () => {
    const post = vi.fn().mockResolvedValue({ remoteId: 'remote-9' });
    const sync = new ErpSync({ post }, { contractStatus: 'contracted' });
    await sync.sync({
      entityType: 'quote',
      entityId: 'q-1',
      idempotencyKey: 'idem-q',
      payloadHash: 'hq',
      body: {},
    });
    const report = sync.reconcile([
      { idempotencyKey: 'idem-q', payloadHash: 'hq' },
      { idempotencyKey: 'missing', payloadHash: 'x' },
    ]);
    expect(report.matched).toBe(1);
    expect(report.missingRemote).toEqual(['missing']);
    expect(report.ok).toBe(false);
  });
});
