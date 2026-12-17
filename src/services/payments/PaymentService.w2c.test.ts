import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: vi.fn(() => ({
      insert: vi.fn(() => Promise.resolve({ error: null })),
    })),
  },
}));

vi.mock('@/core/activity/ActivityLogger', () => ({
  ActivityLogger: { log: vi.fn(async () => undefined) },
  ActivityEventTypes: { INVOICE_PAID: 'invoice_paid', PAYMENT_COMPLETED: 'payment_completed' },
}));

describe('PaymentService.createManualPayment (FP-029 W2-C)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('requires idempotencyKey (no invented random key)', async () => {
    const { PaymentService } = await import('./PaymentService');
    await expect(
      PaymentService.createManualPayment('inv-1', 10, 'EGP', 'cash', undefined, undefined),
    ).rejects.toThrow(/idempotencyKey is required/i);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('posts via record_manual_invoice_payment RPC', async () => {
    rpcMock.mockResolvedValueOnce({ data: 'pay-1', error: null });
    const { PaymentService } = await import('./PaymentService');
    const id = await PaymentService.createManualPayment(
      'inv-1',
      10,
      'EGP',
      'cash',
      'note',
      '11111111-1111-4111-8111-111111111111',
    );
    expect(id).toBe('pay-1');
    expect(rpcMock).toHaveBeenCalledWith(
      'record_manual_invoice_payment',
      expect.objectContaining({
        p_invoice_id: 'inv-1',
        p_amount: 10,
        p_currency: 'EGP',
        p_idempotency_key: '11111111-1111-4111-8111-111111111111',
      }),
    );
  });

  it('surfaces overpayment / currency / double-payment RPC rejections', async () => {
    const { PaymentService } = await import('./PaymentService');
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'payment exceeds invoice balance' },
    });
    await expect(
      PaymentService.createManualPayment(
        'inv-1',
        999,
        'EGP',
        'cash',
        undefined,
        '22222222-2222-4222-8222-222222222222',
      ),
    ).rejects.toThrow(/exceeds invoice balance/i);

    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'payment currency mismatch' },
    });
    await expect(
      PaymentService.createManualPayment(
        'inv-1',
        10,
        'USD',
        'cash',
        undefined,
        '33333333-3333-4333-8333-333333333333',
      ),
    ).rejects.toThrow(/currency mismatch/i);
  });
});
