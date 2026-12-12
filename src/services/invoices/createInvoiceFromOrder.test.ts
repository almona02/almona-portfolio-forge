import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

describe('createInvoiceFromOrder (FP-029 W2-C)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('calls the server RPC and surfaces reused=false from the payload', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { invoice_id: 'inv-1', reused: false },
      error: null,
    });
    const { createInvoiceFromOrder } = await import('./createInvoiceFromOrder');
    const result = await createInvoiceFromOrder({
      orderId: 'ord-1',
      customerId: 'cust-1',
      invoiceNumber: 'INV-100',
      dueDate: '2026-12-31T00:00:00Z',
    });
    expect(result).toEqual({ ok: true, invoiceId: 'inv-1', reused: false });
    expect(rpcMock).toHaveBeenCalledWith('create_invoice_from_order', {
      p_order_id: 'ord-1',
      p_customer_id: 'cust-1',
      p_invoice_number: 'INV-100',
      p_due_date: '2026-12-31T00:00:00Z',
    });
  });

  it('surfaces reused=true when the RPC reuses an existing invoice', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { invoice_id: 'inv-existing', reused: true },
      error: null,
    });
    const { createInvoiceFromOrder } = await import('./createInvoiceFromOrder');
    const result = await createInvoiceFromOrder({
      orderId: 'ord-1',
      customerId: 'cust-1',
      invoiceNumber: 'INV-100',
    });
    expect(result).toEqual({ ok: true, invoiceId: 'inv-existing', reused: true });
  });

  it('rejects legacy plain-UUID payloads (cannot know reuse honestly)', async () => {
    rpcMock.mockResolvedValueOnce({ data: 'inv-legacy', error: null });
    const { createInvoiceFromOrder } = await import('./createInvoiceFromOrder');
    const result = await createInvoiceFromOrder({
      orderId: 'ord-1',
      customerId: 'cust-1',
      invoiceNumber: 'INV-1',
    });
    expect(result.ok).toBe(false);
  });

  it('surfaces RPC errors', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'order unavailable' } });
    const { createInvoiceFromOrder } = await import('./createInvoiceFromOrder');
    const result = await createInvoiceFromOrder({
      orderId: 'ord-x',
      customerId: 'cust-1',
      invoiceNumber: 'INV-1',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/order unavailable/);
  });
});
