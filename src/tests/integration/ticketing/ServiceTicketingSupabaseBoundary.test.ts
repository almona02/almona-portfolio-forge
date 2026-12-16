/**
 * P0.11 — Live Supabase integration tests for service ticketing production boundary.
 *
 * Acceptance bar: No live proof = no Production Ready = no Gold-Tier 7+.
 * Sequence: 078 → 080 → 081 → boundary probe → these tests → audit score.
 *
 * Set SUPABASE_INTEGRATION_TESTS=true (via npm run test:ticketing-boundary).
 * Requires SUPABASE_SERVICE_ROLE_KEY for DB FSM probes and cleanup.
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

function expectProtectedWriteDenied(
  error: { code: string; message: string } | null,
  legacyMessage: RegExp,
) {
  // Both database triggers are installed on the RC. Either can reject the direct write.
  if (error?.code === '42501') {
    expect(error.message).toBe('Protected ticket fields require govern_ticket_* RPC');
  } else {
    expect(error?.code).toBe('23514');
    expect(error?.message).toMatch(legacyMessage);
  }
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
  let probeTicketId: string | null = null;
  let createEventHash: string | null = null;
  const probeMarker = `P011-LIVE-${Date.now()}`;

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
    if (probeTicketId) {
      await admin.from('service_tickets').delete().eq('id', probeTicketId);
    }
  });

  it('connects to live Supabase service_tickets', () => {
    expect(connected).toBe(true);
  });

  it('positive path: create → canonical SLA → Postgres persistence → read-back', async () => {
    const ticketType = 'technical';
    const ticketPriority = 'critical';
    const createdAt = new Date();
    const sla = computeSlaFields(ticketPriority, ticketType, createdAt);

    const { data, error } = await admin
      .from('service_tickets')
      .insert({
        title: probeMarker,
        description: 'P0.11 live boundary test — positive path',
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

    expect(error).toBeNull();
    expect(new Date(String(data?.sla_response_due)).getTime()).toBe(
      new Date(sla.sla_response_due).getTime(),
    );
    expect(new Date(String(data?.sla_resolution_due)).getTime()).toBe(
      new Date(sla.sla_resolution_due).getTime(),
    );
    expect(data?.status).toBe('open');
    expect(data?.ticket_number).toMatch(/^TKT-\d{4}-\d+$/);
    probeTicketId = data!.id;

    const { data: readBack, error: readErr } = await admin
      .from('service_tickets')
      .select('sla_response_due, sla_resolution_due, status')
      .eq('id', probeTicketId)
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
    if (!probeTicketId) throw new Error('probe ticket missing');

    const result = await recordEventViaAdmin(admin, probeTicketId, 'ON', {
      kind: 'ticket_created',
      test: 'P0.11-positive',
    });

    if (!result.persisted) {
      throw new Error(
        `Event NOT persisted (078 unverified or not granted): ${result.error ?? 'unknown'}`,
      );
    }
    expect(result.eventHash).toMatch(/^[a-f0-9]{64}$/);
    createEventHash = result.eventHash;

    const { data: ledgerRow, error: ledgerErr } = await admin
      .from('reality_events')
      .select('event_hash, entity_id, payload')
      .eq('event_hash', createEventHash)
      .single();

    expect(ledgerErr).toBeNull();
    expect(ledgerRow?.entity_id).toBe(probeTicketId);
  });

  it('negative path: open → resolved rejected, ticket unchanged, no false success', async () => {
    if (!probeTicketId) throw new Error('probe ticket missing');

    const before = await readTicketAndLedger(admin, probeTicketId);
    expect(before.ticket.status).toBe('open');
    expect(before.ledger.some((event) => event.event_hash === createEventHash)).toBe(true);

    const { data: badRows, error: badErr } = await admin
      .from('service_tickets')
      .update({ status: 'resolved' })
      .eq('id', probeTicketId)
      .select('status');

    expect(await readTicketAndLedger(admin, probeTicketId)).toEqual(before);
    expect(badRows ?? []).toHaveLength(0);
    expectProtectedWriteDenied(badErr, /^Invalid ticket status transition: open -> resolved/);
  });

  it('positive path: legal FSM transition open → assigned via govern_ticket_transition RPC', async () => {
    if (!probeTicketId) throw new Error('probe ticket missing');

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

    const { data, error } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: probeTicketId,
      p_to_status: 'assigned',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: staff.id,
    });

    expect(error).toBeNull();
    const row = Array.isArray(data) ? data[0] : data;
    expect(row?.status).toBe('assigned');

    const { data: audit } = await admin
      .from('ticket_governance_audit')
      .select('action, to_status')
      .eq('ticket_id', probeTicketId)
      .eq('action', 'status_transition')
      .order('created_at', { ascending: false })
      .limit(1);
    expect(audit?.[0]?.to_status).toBe('assigned');
  });

  it('positive path: assigned → in_progress via govern_ticket_transition with read-back', async () => {
    if (!probeTicketId) throw new Error('probe ticket missing');

    const { data: staff } = await admin
      .from('profiles')
      .select('id')
      .in('role', ['admin', 'support'])
      .limit(1)
      .maybeSingle();
    if (!staff?.id) {
      throw new Error('[P0.11] No admin/support profile available for govern RPC actor');
    }

    const { error } = await admin.rpc('govern_ticket_transition', {
      p_ticket_id: probeTicketId,
      p_to_status: 'in_progress',
      p_rationale: 'p011-integration-test',
      p_resolution_summary: null,
      p_actor_id: staff.id,
    });
    expect(error).toBeNull();

    const { data: readBack } = await admin
      .from('service_tickets')
      .select('status')
      .eq('id', probeTicketId)
      .single();

    expect(readBack?.status).toBe('in_progress');
  });

  it('protected SLA fields reject mutation after create (migration 081)', async () => {
    if (!probeTicketId) throw new Error('probe ticket missing');

    const before = await readTicketAndLedger(admin, probeTicketId);
    expect(before.ticket.sla_response_due).toBeTruthy();
    expect(before.ledger.some((event) => event.event_hash === createEventHash)).toBe(true);

    const { data, error } = await admin
      .from('service_tickets')
      .update({ sla_response_due: new Date(Date.now() + 999999999).toISOString() })
      .eq('id', probeTicketId)
      .select('id');

    expect(await readTicketAndLedger(admin, probeTicketId)).toEqual(before);
    expect(data ?? []).toHaveLength(0);
    expectProtectedWriteDenied(error, /^sla_response_due is immutable after creation$/);
  });
});
