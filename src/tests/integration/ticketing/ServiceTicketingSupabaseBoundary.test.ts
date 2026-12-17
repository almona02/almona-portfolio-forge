/**
 * P0.11 — Live Supabase integration tests for service ticketing production boundary.
 *
 * Acceptance bar: No live proof = no Production Ready = no Gold-Tier 7+.
 * Sequence: 078 → 080 → 081 → boundary probe → these tests → audit score.
 *
 * Set SUPABASE_INTEGRATION_TESTS=true (via npm run test:ticketing-boundary).
 * Requires SUPABASE_SERVICE_ROLE_KEY for DB FSM probes and cleanup.
 *
 * Every check builds its own probe ticket (and ledger event where needed), so
 * each check passes standalone (`vitest run -t "<check name>"`) as well as in
 * the full suite. No database guard is altered by these checks.
 */
import { config } from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeSlaFields } from '@/lib/ticketing/TicketGovernanceService';

config();

const RUN_LIVE = process.env.SUPABASE_INTEGRATION_TESTS === 'true';
const url = process.env.VITE_SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';

function isServiceRoleKey(key: string): boolean {
  return Boolean(key) && (key.startsWith('eyJ') || key.startsWith('sb_secret'));
}

const describeLive = RUN_LIVE && url && anonKey ? describe : describe.skip;

async function readTicketAndLedger(client: SupabaseClient, ticketId: string) {
  const [ticket, ledger] = await Promise.all([
    client.from('service_tickets').select('*').eq('id', ticketId).single(),
    client.from('reality_events').select('*').eq('entity_id', ticketId).order('chain_position'),
  ]);
  if (ticket.error || !ticket.data) {
    throw new Error(`Cannot read probe ticket: ${ticket.error?.message ?? 'missing row'}`);
  }
  if (ledger.error || !ledger.data) {
    throw new Error(`Cannot read probe ledger: ${ledger.error?.message ?? 'missing rows'}`);
  }
  return { ticket: ticket.data, ledger: ledger.data };
}

function expectGovernedWriteDenied(error: { code: string; message: string } | null) {
  // Direct writes hit the governed-columns trigger first (BEFORE UPDATE triggers
  // fire in name order: enforce_governed_* before enforce_ticket_*). Pin that
  // exact denial so a missing governed guard cannot hide behind the FSM guard.
  expect(error).not.toBeNull();
  expect(error?.code).toBe('42501');
  expect(error?.message).toBe('Protected ticket fields require govern_ticket_* RPC');
}

function expectFsmTransitionDenied(error: { code: string; message: string } | null) {
  // The FSM guard is authoritative on the governed RPC path, where the
  // governed-columns trigger passes for the definer owner.
  expect(error).not.toBeNull();
  expect(error?.code).toBe('23514');
  expect(error?.message).toBe('Invalid ticket status transition: open -> resolved');
}

async function recordEventViaAdmin(
  client: SupabaseClient,
  entityId: string,
  eventType: 'ON' | 'VERIFICATION',
  payload: Record<string, unknown>,
): Promise<{ persisted: boolean; eventHash: string | null; error?: string }> {
  const timestamp = new Date().toISOString();
  const { data, error } = await client.rpc('realityos_record_event', {
    p_event_type: eventType,
    p_entity_id: entityId,
    p_vertical_id: 'almona_service',
    p_proof: { verified_by: 'p011-integration-test', timestamp },
    p_payload: payload,
    p_recorded_at: timestamp,
  });
  if (error) {
    return { persisted: false, eventHash: null, error: error.message };
  }
  const eventHash = data?.[0]?.event_hash ?? null;
  return { persisted: Boolean(eventHash), eventHash };
}

describeLive('P0.11 — Live Supabase service ticketing boundary', () => {
  let admin: SupabaseClient;
  let connected = false;
  let probeUserId: string | null = null;
  let staffId: string | null = null;
  const createdTicketIds = new Set<string>();
  let fixtureSeq = 0;

  beforeAll(async () => {
    if (!isServiceRoleKey(serviceKey)) {
      throw new Error(
        '[P0.11] SUPABASE_SERVICE_ROLE_KEY must be sb_secret_… or legacy service_role JWT (publishable keys cannot probe FSM).',
      );
    }
    admin = createClient(url!, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin.from('service_tickets').select('id').limit(1);
    connected = !error;
    if (!connected) {
      throw new Error(
        `Supabase unreachable: ${error?.message}. Database deployment state remains externally unverified.`,
      );
    }

    const { data: profile } = await admin.from('profiles').select('id').limit(1).maybeSingle();
    probeUserId = profile?.id ?? process.env.P011_PROBE_USER_ID ?? null;
    if (!probeUserId) {
      const { data: listed, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
      const uid = listed?.users?.[0]?.id ?? null;
      if (uid) {
        await admin.from('profiles').upsert({ id: uid }, { onConflict: 'id' });
        probeUserId = uid;
      } else if (listErr) {
        throw new Error(`[P0.11] Cannot resolve probe user: ${listErr.message}`);
      }
    }
    if (!probeUserId) {
      throw new Error(
        '[P0.11] No profiles/auth user for probe user_id — create a user or set P011_PROBE_USER_ID',
      );
    }
  });

  afterAll(async () => {
    // Best-effort cleanup of synthetic probe tickets. Ledger rows are
    // append-only by design and stay entity-scoped to deleted probe ids.
    for (const ticketId of createdTicketIds) {
      await admin.from('service_tickets').delete().eq('id', ticketId);
    }
  });

  async function staffActorId(): Promise<string> {
    if (staffId) return staffId;
    // Slice 0: protected columns require govern_* RPCs; direct UPDATE is rejected.
    // Service-role calls must pass p_actor_id of an admin/support profile.
    const { data: staff } = await admin
      .from('profiles')
      .select('id, role')
      .in('role', ['admin', 'support'])
      .limit(1)
      .maybeSingle();
    if (!staff?.id) {
      throw new Error('[P0.11] No admin/support profile available for govern RPC actor');
    }
    staffId = staff.id as string;
    return staffId;
  }

  async function createProbeTicket() {
    fixtureSeq += 1;
    const ticketType = 'technical';
    const ticketPriority = 'critical';
    const sla = computeSlaFields(ticketPriority, ticketType, new Date());
    const { data, error } = await admin
      .from('service_tickets')
      .insert({
        title: `P011-LIVE-${Date.now()}-${fixtureSeq}`,
        description: 'P0.11 live boundary test — isolated probe',
        type: ticketType,
        priority: ticketPriority,
        status: 'open',
        user_id: probeUserId,
        sla_response_due: sla.sla_response_due,
        sla_resolution_due: sla.sla_resolution_due,
        sla_breached: false,
      })
      .select('id, sla_response_due, sla_resolution_due, status, ticket_number')
      .single();
    if (error || !data) {
      throw new Error(`Cannot create probe ticket: ${error?.message ?? 'missing row'}`);
    }
    createdTicketIds.add(data.id as string);
    return { ticketId: data.id as string, sla, created: data };
  }

  async function createProbeTicketWithLedger() {
    const { ticketId } = await createProbeTicket();
    const result = await recordEventViaAdmin(admin, ticketId, 'ON', {
      kind: 'ticket_created',
      test: 'P0.11-positive',
    });
    if (!result.persisted || !result.eventHash) {
      throw new Error(
        `Event NOT persisted (078 unverified or not granted): ${result.error ?? 'unknown'}`,
      );
    }
    return { ticketId, eventHash: result.eventHash };
  }

  it('connects to live Supabase service_tickets', () => {
    expect(connected).toBe(true);
  });

  it('positive path: create → canonical SLA → Postgres persistence → read-back', async () => {
    const { ticketId, sla, created } = await createProbeTicket();

    expect(new Date(String(created.sla_response_due)).getTime()).toBe(
      new Date(sla.sla_response_due).getTime(),
    );
    expect(new Date(String(created.sla_resolution_due)).getTime()).toBe(
      new Date(sla.sla_resolution_due).getTime(),
    );
    expect(created.status).toBe('open');
    expect(created.ticket_number).toMatch(/^TKT-\d{4}-\d+$/);

    const { data: readBack, error: readErr } = await admin
      .from('service_tickets')
      .select('sla_response_due, sla_resolution_due, status')
      .eq('id', ticketId)
      .single();

    expect(readErr).toBeNull();
    expect(new Date(String(readBack?.sla_response_due)).getTime()).toBe(
      new Date(sla.sla_response_due).getTime(),
    );
    expect(new Date(String(readBack?.sla_resolution_due)).getTime()).toBe(
      new Date(sla.sla_resolution_due).getTime(),
    );
    expect(readBack?.status).toBe('open');
  });

  it('positive path: RealityOS create event → read-back from reality_events', async () => {
    const { ticketId } = await createProbeTicket();

    const result = await recordEventViaAdmin(admin, ticketId, 'ON', {
      kind: 'ticket_created',
      test: 'P0.11-positive',
    });

    if (!result.persisted) {
      throw new Error(
        `Event NOT persisted (078 unverified or not granted): ${result.error ?? 'unknown'}`,
      );
    }
    expect(result.eventHash).toMatch(/^[a-f0-9]{64}$/);

    const { data: ledgerRow, error: ledgerErr } = await admin
      .from('reality_events')
      .select('event_hash, entity_id, payload')
      .eq('event_hash', result.eventHash!)
      .single();

    expect(ledgerErr).toBeNull();
    expect(ledgerRow?.entity_id).toBe(ticketId);
  });

  it('negative path: open → resolved rejected, ticket unchanged, no false success', async () => {
    const { ticketId, eventHash } = await createProbeTicketWithLedger();
    const actorId = await staffActorId();

    const before = await readTicketAndLedger(admin, ticketId);
    expect(before.ticket.status).toBe('open');
    expect(before.ledger.some((event) => event.event_hash === eventHash)).toBe(true);
    const { count: auditBefore } = await admin
      .from('ticket_governance_audit')
      .select('id', { count: 'exact', head: true })
      .eq('ticket_id', ticketId);

    // Direct write: the governed-columns guard rejects before any mutation.
    const { data: badRows, error: badErr } = await admin
      .from('service_tickets')
      .update({ status: 'resolved' })
      .eq('id', ticketId)
      .select('status');

    expectGovernedWriteDenied(badErr);
    expect(badRows ?? []).toHaveLength(0);
    expect(await readTicketAndLedger(admin, ticketId)).toEqual(before);

    // Governed path: the FSM guard rejects the same illegal transition.
    const { data: rpcRows, error: rpcErr } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: ticketId,
      p_to_status: 'resolved',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: actorId,
    });

    expectFsmTransitionDenied(rpcErr);
    expect(rpcRows ?? null).toBeNull();
    expect(await readTicketAndLedger(admin, ticketId)).toEqual(before);
    const { count: auditAfter } = await admin
      .from('ticket_governance_audit')
      .select('id', { count: 'exact', head: true })
      .eq('ticket_id', ticketId);
    expect(auditAfter).toBe(auditBefore);
  });

  it('positive path: legal FSM transition open → assigned via govern_ticket_transition RPC', async () => {
    const { ticketId } = await createProbeTicket();
    const actorId = await staffActorId();

    const { data, error } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: ticketId,
      p_to_status: 'assigned',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: actorId,
    });

    expect(error).toBeNull();
    const row = Array.isArray(data) ? data[0] : data;
    expect(row?.status).toBe('assigned');

    const { data: audit } = await admin
      .from('ticket_governance_audit')
      .select('action, to_status')
      .eq('ticket_id', ticketId)
      .eq('action', 'status_transition')
      .order('created_at', { ascending: false })
      .limit(1);
    expect(audit?.[0]?.to_status).toBe('assigned');
  });

  it('positive path: assigned → in_progress via govern_ticket_transition with read-back', async () => {
    const { ticketId } = await createProbeTicket();
    const actorId = await staffActorId();

    const { error: assignErr } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: ticketId,
      p_to_status: 'assigned',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: actorId,
    });
    expect(assignErr).toBeNull();

    const { error } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: ticketId,
      p_to_status: 'in_progress',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: actorId,
    });
    expect(error).toBeNull();

    const { data: readBack } = await admin
      .from('service_tickets')
      .select('status')
      .eq('id', ticketId)
      .single();

    expect(readBack?.status).toBe('in_progress');
  });

  it('protected SLA fields reject mutation after create (migration 081)', async () => {
    const { ticketId, eventHash } = await createProbeTicketWithLedger();

    const before = await readTicketAndLedger(admin, ticketId);
    expect(before.ticket.sla_response_due).toBeTruthy();
    expect(before.ledger.some((event) => event.event_hash === eventHash)).toBe(true);

    // sla_* are governed columns: the direct write is rejected with the exact
    // governed denial, and the full ticket + ledger state stays unchanged.
    const { data, error } = await admin
      .from('service_tickets')
      .update({ sla_response_due: new Date(Date.now() + 999999999).toISOString() })
      .eq('id', ticketId)
      .select('id');

    expectGovernedWriteDenied(error);
    expect(data ?? []).toHaveLength(0);
    expect(await readTicketAndLedger(admin, ticketId)).toEqual(before);
  });
});
