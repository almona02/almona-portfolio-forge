/**
 * FP-029 W2-C — Server RPC wrapper for order → invoice.
 * Never browser-insert into invoices.
 * RPC returns { invoice_id, reused }.
 */

import { supabase } from '@/lib/supabase';

export type CreateInvoiceFromOrderInput = {
  orderId: string;
  customerId: string;
  invoiceNumber: string;
  dueDate?: string | null;
};

export type CreateInvoiceFromOrderResult =
  | { ok: true; invoiceId: string; reused: boolean }
  | { ok: false; error: string };

function parseInvoiceRpcResult(data: unknown): { invoiceId: string; reused: boolean } | null {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const row = data as Record<string, unknown>;
    const invoiceId = row.invoice_id ?? row.invoiceId;
    const reused = row.reused;
    if (typeof invoiceId === 'string' && invoiceId.length > 0 && typeof reused === 'boolean') {
      return { invoiceId, reused };
    }
  }
  // Legacy plain UUID (pre-rework) — cannot know reuse honestly.
  if (typeof data === 'string' && data.length > 0) {
    return null;
  }
  return null;
}

export async function createInvoiceFromOrder(
  input: CreateInvoiceFromOrderInput,
): Promise<CreateInvoiceFromOrderResult> {
  const { orderId, customerId, invoiceNumber, dueDate = null } = input;
  if (!orderId || !customerId || !invoiceNumber?.trim()) {
    return { ok: false, error: 'orderId, customerId, and invoiceNumber are required.' };
  }

  const { data, error } = await (supabase as any).rpc('create_invoice_from_order', {
    p_order_id: orderId,
    p_customer_id: customerId,
    p_invoice_number: invoiceNumber.trim(),
    p_due_date: dueDate,
  });

  if (error) {
    return { ok: false, error: error.message ?? 'create_invoice_from_order failed' };
  }

  const parsed = parseInvoiceRpcResult(data);
  if (!parsed) {
    return {
      ok: false,
      error: 'create_invoice_from_order returned unexpected payload (expected {invoice_id, reused})',
    };
  }

  return { ok: true, invoiceId: parsed.invoiceId, reused: parsed.reused };
}
