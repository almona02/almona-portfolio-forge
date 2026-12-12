/**
 * FP-029 W4-C / G17 — ERP sync scaffold (retry / dedup / reconciliation).
 *
 * SCAFFOLD — no production caller and no production ErpTransport adapter.
 * This class exercises the G17 mechanics in unit tests only. It does not call
 * convert_fabricator_pose_quote_to_order, create_invoice_from_order, or
 * record_manual_invoice_payment. External ERP (SAP/Odoo) remains uncontracted
 * and BLOCKED until a real customer contract + production transport exist.
 *
 * Default contract status is pending_acceptance. Sync is fail-closed unless a
 * caller explicitly opts into status 'contracted' (tests only).
 */

export type ErpContractStatus = 'contracted' | 'pending_acceptance' | 'unavailable';

export type ErpSyncPayload = {
  readonly entityType: 'quote' | 'order' | 'invoice' | 'payment';
  readonly entityId: string;
  readonly idempotencyKey: string;
  readonly payloadHash: string;
  readonly body: Record<string, unknown>;
};

export type ErpSyncResult =
  | { readonly ok: true; readonly reused: boolean; readonly remoteId: string; readonly attempts: number }
  | { readonly ok: false; readonly reason: string; readonly attempts: number };

export type ErpLedgerEntry = {
  readonly idempotencyKey: string;
  readonly payloadHash: string;
  readonly remoteId: string;
  readonly entityType: ErpSyncPayload['entityType'];
  readonly entityId: string;
  readonly syncedAt: string;
};

export type ErpReconcileReport = {
  readonly matched: number;
  readonly missingRemote: readonly string[];
  readonly hashMismatch: readonly string[];
  readonly ok: boolean;
};

/**
 * Ledger identity for a future production adapter — not a signed external contract.
 */
export const STUDIO_COMMERCIAL_LEDGER_CONTRACT = Object.freeze({
  id: 'almona-studio-commercial-ledger',
  label: 'Almona Studio Commercial Ledger',
  status: 'pending_acceptance' as ErpContractStatus,
  /** Null until a customer/supplier acceptance exists. */
  contractedAt: null as string | null,
  acceptance:
    'Scaffold only — no production ErpTransport and no production caller. ' +
    'External ERP (SAP/Odoo) uncontracted; G17 external integration BLOCKED on a real customer.',
  scaffold: true as const,
  productionTransportAdapter: false as const,
  productionCaller: false as const,
  stack: 'React/Vite/Supabase/FastAPI' as const,
});

export type ErpTransport = {
  post(path: string, body: Record<string, unknown>, headers: Record<string, string>): Promise<{
    remoteId: string;
  }>;
};

const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 25;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ErpSync {
  private readonly ledger = new Map<string, ErpLedgerEntry>();

  constructor(
    private readonly transport: ErpTransport,
    private readonly opts: { maxAttempts?: number; contractStatus?: ErpContractStatus } = {},
  ) {}

  getContract() {
    return {
      ...STUDIO_COMMERCIAL_LEDGER_CONTRACT,
      status: this.opts.contractStatus ?? STUDIO_COMMERCIAL_LEDGER_CONTRACT.status,
    };
  }

  getLedgerSnapshot(): ErpLedgerEntry[] {
    return [...this.ledger.values()];
  }

  /**
   * Sync with retry + dedup. Same idempotencyKey + payloadHash → reused.
   * Same key with different hash → fail closed (conflict).
   * Blocked while contract status is not 'contracted'.
   */
  async sync(payload: ErpSyncPayload): Promise<ErpSyncResult> {
    const contract = this.getContract();
    if (contract.status !== 'contracted') {
      return {
        ok: false,
        reason: `ERP contract ${contract.id} is ${contract.status} — sync blocked (scaffold; no production transport)`,
        attempts: 0,
      };
    }

    const existing = this.ledger.get(payload.idempotencyKey);
    if (existing) {
      if (existing.payloadHash !== payload.payloadHash) {
        return {
          ok: false,
          reason: `Idempotency conflict for ${payload.idempotencyKey}: payload hash mismatch`,
          attempts: 0,
        };
      }
      return { ok: true, reused: true, remoteId: existing.remoteId, attempts: 0 };
    }

    const maxAttempts = this.opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    let attempts = 0;
    let lastError = 'unknown';

    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        const res = await this.transport.post(
          `/erp/${contract.id}/${payload.entityType}`,
          { entityId: payload.entityId, ...payload.body },
          {
            'Idempotency-Key': payload.idempotencyKey,
            'X-Payload-Hash': payload.payloadHash,
          },
        );
        const entry: ErpLedgerEntry = {
          idempotencyKey: payload.idempotencyKey,
          payloadHash: payload.payloadHash,
          remoteId: res.remoteId,
          entityType: payload.entityType,
          entityId: payload.entityId,
          syncedAt: new Date().toISOString(),
        };
        this.ledger.set(payload.idempotencyKey, entry);
        return { ok: true, reused: false, remoteId: res.remoteId, attempts };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempts < maxAttempts) {
          await sleep(BASE_DELAY_MS * 2 ** (attempts - 1));
        }
      }
    }

    return { ok: false, reason: `ERP sync failed after ${attempts} attempts: ${lastError}`, attempts };
  }

  /**
   * Reconcile local expected keys against the ledger (G17).
   */
  reconcile(
    expected: ReadonlyArray<{ idempotencyKey: string; payloadHash: string }>,
  ): ErpReconcileReport {
    const missingRemote: string[] = [];
    const hashMismatch: string[] = [];
    let matched = 0;

    for (const row of expected) {
      const entry = this.ledger.get(row.idempotencyKey);
      if (!entry) {
        missingRemote.push(row.idempotencyKey);
        continue;
      }
      if (entry.payloadHash !== row.payloadHash) {
        hashMismatch.push(row.idempotencyKey);
        continue;
      }
      matched += 1;
    }

    return {
      matched,
      missingRemote,
      hashMismatch,
      ok: missingRemote.length === 0 && hashMismatch.length === 0,
    };
  }
}
