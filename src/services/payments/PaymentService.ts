/**
 * Payment Service (browser-safe)
 *
 * Client may read payment history and record manual payments via Supabase.
 * Stripe PaymentIntents and webhook verification are SERVER-ONLY — never load
 * the Stripe Node SDK or Stripe secret keys in the Vite bundle (FP-014 / Gate 1).
 */

import { ActivityLogger } from '@/core/activity/ActivityLogger';
import { ActivityEventTypes } from '@/core/activity/activityTypes';
import { supabase } from '@/lib/supabase';
import { PAYMENT_PUBLIC_COLUMNS } from '@/lib/data/clientPortalClient';
import type { Payment, PaymentIntentResult } from './paymentTypes';

export type { Payment, PaymentIntentResult };

const STRIPE_SERVER_ONLY =
  'Stripe PaymentIntents/webhooks cannot run in the browser. Use a server endpoint that holds the Stripe secret key (never expose secret keys via Vite public env).';

// payments table may not exist in generated schema
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const payments = () => supabase.from('payments') as any;

function mapPaymentRow(p: Record<string, unknown>): Payment {
  return {
    id: (p.id as string) || '',
    invoiceId: (p.invoice_id as string) || null,
    amount: parseFloat((p.amount ?? 0) as string),
    currency: (p.currency as string) || 'USD',
    method: (p.method || 'cash') as Payment['method'],
    status: (p.status || 'pending') as Payment['status'],
    transactionId: (p.transaction_id as string) || null,
    processorResponse: p.processor_response || undefined,
    createdAt: new Date((p.created_at ?? Date.now()) as string),
    updatedAt: new Date((p.updated_at ?? Date.now()) as string),
    completedAt: p.completed_at ? new Date((p.completed_at as string)) : null,
    refundedAt: p.refunded_at ? new Date((p.refunded_at as string)) : null,
    notes: (p.notes as string) || null,
  };
}

export class PaymentService {
  /**
   * Create a payment intent — not available in the browser bundle.
   * Call a backend/edge function that holds the Stripe secret key.
   */
  static createPaymentIntent(
    _invoiceId: string | null,
    _amount: number,
    _currency: string = 'usd',
  ): Promise<PaymentIntentResult> {
    return Promise.reject(new Error(STRIPE_SERVER_ONLY));
  }

  /**
   * Stripe webhook verification — server-only (signature + webhook secret).
   */
  static handleStripeWebhook(
    _payload: string | Buffer,
    _signature: string,
  ): Promise<void> {
    return Promise.reject(new Error(STRIPE_SERVER_ONLY));
  }

  static async getPaymentsByPeriod(
    startDate: Date,
    endDate: Date,
    status?: Payment['status'],
    method?: Payment['method'],
  ): Promise<Payment[]> {
    try {
      let query = payments()
        .select(PAYMENT_PUBLIC_COLUMNS)
        .gte('created_at', startDate.toISOString())
        .lte('created_at', endDate.toISOString())
        .order('created_at', { ascending: false });

      if (status) query = query.eq('status', status);
      if (method) query = query.eq('method', method);

      const { data, error } = await query;
      if (error) {
        console.error('Failed to fetch payments by period:', error);
        return [];
      }
      return (data || []).map((p: Record<string, unknown>) => mapPaymentRow(p));
    } catch (error) {
      console.error('Failed to fetch payments by period:', error);
      return [];
    }
  }

  static async getPaymentHistory(invoiceId: string): Promise<Payment[]> {
    try {
      const { data, error } = await payments()
        .select(PAYMENT_PUBLIC_COLUMNS)
        .eq('invoice_id', invoiceId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Failed to fetch payment history:', error);
        return [];
      }
      return (data || []).map((p: Record<string, unknown>) => mapPaymentRow(p));
    } catch (error) {
      console.error('Failed to fetch payment history:', error);
      return [];
    }
  }

  static async getPayment(paymentId: string): Promise<Payment | null> {
    try {
      const { data, error } = await payments().select(PAYMENT_PUBLIC_COLUMNS).eq('id', paymentId).single();
      if (error || !data) {
        if (error) console.error('Failed to fetch payment:', error);
        return null;
      }
      return mapPaymentRow(data as Record<string, unknown>);
    } catch (error) {
      console.error('Failed to fetch payment:', error);
      return null;
    }
  }

  /**
   * FP-029 W2-C: idempotencyKey is required (caller-held). Never invent a random
   * key per attempt — retries must reuse the same key to avoid double payment.
   */
  static async createManualPayment(
    invoiceId: string | null,
    amount: number,
    currency: string = 'USD',
    method: Payment['method'] = 'cash',
    notes?: string,
    idempotencyKey?: string,
  ): Promise<string> {
    try {
      if (!invoiceId) throw new Error('A persisted invoice is required for a manual payment.');
      if (!idempotencyKey || !String(idempotencyKey).trim()) {
        throw new Error('idempotencyKey is required for manual payments (W2-C).');
      }
      const rpc = supabase as unknown as {
        rpc(name: string, args: Record<string, unknown>): PromiseLike<{
          data: unknown; error: { message: string } | null;
        }>;
      };
      const { data: paymentId, error } = await rpc.rpc('record_manual_invoice_payment', {
        p_invoice_id: invoiceId,
        p_amount: amount,
        p_currency: currency.toUpperCase(),
        p_method: method,
        p_idempotency_key: idempotencyKey,
        p_notes: notes ?? null,
      });

      if (error) {
        console.error('Failed to create manual payment:', error);
        throw error instanceof Error ? error : new Error(JSON.stringify(error));
      }
      if (typeof paymentId !== 'string') throw new Error('Failed to create payment record');
      const paymentData = { id: paymentId };

      if (invoiceId) {
        await ActivityLogger.log({
          entityType: 'invoice',
          entityId: invoiceId,
          eventType: ActivityEventTypes.INVOICE_PAID,
          metadata: {
            description: `Manual payment received: ${currency} ${amount} via ${method}`,
            payment_id: paymentData.id,
            method,
          },
        });
      }

      await ActivityLogger.log({
        entityType: 'payment',
        entityId: paymentData.id,
        eventType: ActivityEventTypes.PAYMENT_COMPLETED,
        metadata: {
          description: `Manual payment: ${currency} ${amount} via ${method}`,
          invoice_id: invoiceId,
          method,
        },
      });

      return paymentData.id;
    } catch (error) {
      console.error('Failed to create manual payment:', error);
      throw error;
    }
  }
}
