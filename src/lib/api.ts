import { supabase } from './supabase';
import { QUOTE_SAFE_COLUMNS } from './data/quoteColumns';

// =================================
// Type Definitions
// =================================

export interface Machine {
  id: string;
  created_at: string;
  name: string;
  model: string;
  serial_number: string;
  owner_id: string;
  installation_date?: string | null;
  warranty_valid?: boolean | null;
  photo_urls?: string[] | null;
}

// Service ticket shape (lightweight; for full shape use ServiceTicket from types/tickets if needed)
export interface Ticket {
  id: string;
  ticket_number?: string;
  created_at: string;
  updated_at: string;
  user_id: string;
  title: string;
  description: string | null;
  type: string;
  priority: string;
  status: string;
  maintenance_type?: string | null;
  machine_serial_number?: string | null;
  source?: string | null;
  context?: Record<string, unknown> | null;
}

export interface Document {
  id: string;
  user_id: string;
  document_name: string;
  document_url: string;
  upload_date: string;
}

export interface Quote {
  id: string;
  quote_number: string;
  status: string;
  total_amount?: number | null;
  digital_twin_code?: string | null;
  portal_reference?: string | null;
  created_at: string;
  contact_name?: string | null;
  contact_email?: string | null;
}

// =================================
// Auth API
// =================================

interface TicketInsert {
  user_id: string;
  title: string;
  description: string;
  type: string;
  priority: string;
  machine_id?: string;
  machine_serial_number?: string | null;
  maintenance_type?: string;
  scheduled_date?: string;
  status: string;
}

export const api = {
  // Auth endpoints
  login: async (credentials: { email: string; password: string }) => {
    return supabase.auth.signInWithPassword(credentials);
  },
  register: async (userData: { email: string; password: string; [key: string]: any }) => {
    const { data: { user }, error } = await supabase.auth.signUp({
      email: userData.email,
      password: userData.password,
      options: {
        data: {
          full_name: userData.full_name,
          company_name: userData.company_name,
          phone: userData.phone,
          sector: userData.sector,
        }
      }
    });

    if (error) {
      throw error;
    }
    return user;
  },
  logout: async () => {
    return supabase.auth.signOut();
  },

  // Customer data
  // Fetch user-specific machines
   fetchUserMachines: async (userId: string): Promise<Machine[]> => {
    try {
      const { data, error } = await supabase
        .from('machines')
        .select('*')
        .eq('owner_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    } catch (error: unknown) {
      const err = error as { message?: string; code?: string };
      const msg = err.message?.toLowerCase() || '';
      // Gracefully handle missing table / RLS denial by returning empty array instead of hard failure
      if (err.code === '42P01' || msg.includes('relation') && msg.includes('machines')) {
        console.warn('[api.fetchUserMachines] machines table missing; returning empty list');
        return [];
      }
      if (msg.includes('permission denied') || msg.includes('rls')) {
        console.warn('[api.fetchUserMachines] RLS prevented access; returning empty list');
        return [];
      }
      console.error('Error fetching machines:', error);
      throw new Error(err.message || 'Failed to fetch machines');
    }
  },

  // Fetch user-specific quotes (for customer portal)
  fetchUserQuotes: async (userId: string): Promise<Quote[]> => {
    try {
      const { data, error } = await supabase
        .from('quotes')
        .select(QUOTE_SAFE_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    } catch (error: unknown) {
      const err = error as { message?: string; code?: string };
      const msg = err.message?.toLowerCase() || '';
      if (err.code === '42P01' || (msg.includes('relation') && msg.includes('quotes'))) {
        console.warn('[api.fetchUserQuotes] quotes table missing; returning empty list');
        return [];
      }
      if (msg.includes('permission denied') || msg.includes('rls')) {
        console.warn('[api.fetchUserQuotes] RLS prevented access; returning empty list');
        return [];
      }
      console.error('Error fetching quotes:', error);
      throw new Error(err.message || 'Failed to fetch quotes');
    }
  },

  // Fetch user-specific tickets
  fetchUserTickets: async (userId: string): Promise<Ticket[]> => {
    try {
      const { data, error } = await supabase
        .from('service_tickets')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    } catch (error: unknown) {
      const err = error as { message?: string; code?: string };
      const msg = err.message?.toLowerCase() || '';
      if (err.code === '42P01' || (msg.includes('relation') && msg.includes('service_tickets'))) {
        console.warn('[api.fetchUserTickets] service_tickets table missing; returning empty list');
        return [];
      }
      if (msg.includes('permission denied') || msg.includes('rls')) {
        console.warn('[api.fetchUserTickets] RLS prevented access; returning empty list');
        return [];
      }
      console.error('Error fetching tickets:', error);
      throw new Error(err.message || 'Failed to fetch tickets');
    }
  },

  // Register a new machine (PR1: prefer register_machine_identity RPC)
  registerMachine: async (machineData: {
    name: string;
    model: string;
    serial_number?: string | null;
    owner_id: string;
    installation_date?: string | null;
    warranty_valid?: boolean | null;
    photo_urls?: string[] | null;
    brand?: string | null;
    catalog_model_id?: string | null;
    catalog_uncertain?: boolean;
    catalog_link_status?: 'linked' | 'uncatalogued' | 'uncertain' | null;
    idempotency_key?: string | null;
    missing_serial_reason?: string | null;
  }) => {
    const client = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => any };

    const catalog_link_status =
      machineData.catalog_link_status
      ?? (machineData.catalog_model_id && !machineData.catalog_uncertain
        ? 'linked'
        : machineData.catalog_uncertain
          ? 'uncertain'
          : machineData.catalog_model_id
            ? 'linked'
            : 'uncatalogued');

    const serialPresent = Boolean(
      typeof machineData.serial_number === 'string' && machineData.serial_number.trim(),
    );
    const persistedPhotos = (machineData.photo_urls ?? []).filter(
      (url) => typeof url === 'string' && url.trim().length > 0,
    );
    if (!serialPresent && persistedPhotos.length === 0) {
      throw new Error('plate_area_photo_evidence_required when serial is absent');
    }

    // Server-side path: idempotency + authz-safe duplicates (no cross-customer disclosure)
    const rpc = await client.rpc('register_machine_identity', {
      p_name: machineData.name,
      p_model: machineData.model,
      p_serial_raw: machineData.serial_number ?? null,
      p_brand: machineData.brand ?? null,
      p_catalog_model_id: catalog_link_status === 'linked' ? machineData.catalog_model_id ?? null : null,
      p_catalog_uncertain: catalog_link_status === 'uncertain',
      p_catalog_link_status: catalog_link_status,
      p_installation_date: machineData.installation_date ?? null,
      p_warranty_valid: machineData.warranty_valid ?? null,
      p_photo_urls: machineData.photo_urls ?? null,
      p_idempotency_key: machineData.idempotency_key ?? null,
      p_registration_source: 'web_registration',
      p_missing_serial_reason: machineData.missing_serial_reason ?? null,
    });

    if (!rpc.error && rpc.data?.machine_id) {
      const { data: row, error: fetchErr } = await client
        .from('machines')
        .select('*')
        .eq('id', rpc.data.machine_id)
        .maybeSingle();
      if (!fetchErr && row) {
        return { ...row, _registration: rpc.data };
      }
      return { id: rpc.data.machine_id, ...rpc.data };
    }

    // If RPC missing (pre-migration), fall back — but never leak other-account existence.
    const message = String(rpc.error?.message || '');
    if (rpc.error && !/register_machine_identity|Could not find|PGRST202/i.test(message)) {
      throw new Error(message || 'Failed to register machine');
    }

    const insertPayload = {
      name: machineData.name,
      model: machineData.model,
      serial_number: machineData.serial_number ?? null,
      owner_id: machineData.owner_id,
      installation_date: machineData.installation_date ?? null,
      warranty_valid: machineData.warranty_valid ?? null,
      photo_urls: machineData.photo_urls ?? null,
    };
    const { data, error } = await client.from('machines').insert([insertPayload]).select().single();
    if (!error) return data;

    const errMsg = String(error.message || '');
    const duplicate = error.code === '23505' || errMsg.includes('machines_serial_number_key');
    if (duplicate) {
      // Pre-PR1 unique path: same-owner only. Never confirm another account owns the serial.
      const { data: existing, error: lookupError } = await client
        .from('machines')
        .select('*')
        .eq('serial_number', machineData.serial_number)
        .eq('owner_id', machineData.owner_id)
        .maybeSingle();
      if (!lookupError && existing) return existing;
      throw new Error('Registration could not be completed. Please try again or contact support.');
    }
    throw new Error(errMsg || 'Failed to register machine');
  },

  // Upload plate/machine evidence to the private machine-photos bucket.
  // Path first segment MUST be owner uid (storage RLS). Returns a durable
  // authenticated object URL for photo_urls persistence + authorized download.
  uploadMachinePhoto: async (file: File, ownerId: string, serial: string) => {
    const safeSegment = (value: string) =>
      value.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 80) || 'file';
    const path = `${safeSegment(ownerId)}/${safeSegment(serial)}/${Date.now()}-${safeSegment(file.name || 'photo')}`;
    const storage = (supabase as unknown as { storage: any }).storage.from('machine-photos');
    const { error } = await storage.upload(path, file, {
      upsert: true,
      contentType: file.type || 'application/octet-stream',
    });
    if (error) throw error;

    // Private bucket: never treat getPublicUrl as usable evidence. Persist only
    // after a signed URL is issued; keep the storage path in the error for recovery.
    const { data: signed, error: signErr } = await storage.createSignedUrl(path, 60 * 60 * 24 * 365);
    if (signErr || !signed?.signedUrl) {
      const detail = signErr?.message || 'signed URL unavailable';
      throw new Error(
        `Photo uploaded to machine-photos/${path} but evidence signing failed: ${detail}`,
      );
    }
    return signed.signedUrl as string;
  },

  /** Owner-scoped re-sign for a machine-photos object path (authorized download). */
  createMachinePhotoDownloadUrl: async (objectPath: string, expiresInSeconds = 3600) => {
    const storage = (supabase as unknown as { storage: any }).storage.from('machine-photos');
    const { data, error } = await storage.createSignedUrl(objectPath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'Authorized download URL unavailable');
    }
    return data.signedUrl as string;
  },

  // Create a new support ticket
  createTicket: async (ticketData: TicketInsert & { attachments?: File[]; source?: string; context?: Record<string, unknown> }): Promise<Ticket> => {
    // Legacy helper — prefer ticketApi.createTicket / governedCreateTicket for machine_id linking.
    const payload = {
      user_id: ticketData.user_id,
      title: ticketData.title,
      description: ticketData.description,
      type: ticketData.type,
      priority: ticketData.priority,
      machine_serial_number: ticketData.machine_serial_number ?? null,
      maintenance_type: ticketData.maintenance_type ?? null,
      status: ticketData.status,
      source: ticketData.source || 'api',
      context: ticketData.context || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    } as const;
     
    const { data, error } = await (supabase as unknown as { from: (table: string) => any })
      .from('service_tickets')
      .insert([payload])
      .select()
      .single();
    
    if (error) {
      console.error('Error creating ticket:', error);
      throw new Error(error.message || 'Failed to create ticket');
    }
    return data;
  },

  // Post a ticket message
  createTicketMessage: async (params: { ticket_id: string; author_id: string; message: string; message_type?: string; is_internal_note?: boolean; spare_parts_details?: unknown }) => {
    const payload = {
      ticket_id: params.ticket_id,
      author_id: params.author_id,
      message: params.message,
      message_type: params.message_type || 'message',
      is_internal_note: params.is_internal_note || false,
      spare_parts_details: params.spare_parts_details || null,
      created_at: new Date().toISOString()
    };
     
    const { data, error } = await (supabase as unknown as { from: (table: string) => any })
      .from('ticket_messages')
      .insert([payload])
      .select()
      .single();
    if (error) {
      console.error('Error creating ticket message:', error);
      throw new Error(error.message || 'Failed to create ticket message');
    }
    return data;
  },

  // Analytics: count by source and basic SLA (resolved count / total)
  fetchTicketSourceAnalytics: async () => {
    const { data, error } = await supabase
      .from('service_tickets')
      .select('source,status,created_at,resolved_at');
    if (error) throw error;
    const stats: Record<string, { total: number; resolved: number }> = {};
  type Row = { source?: string | null; status?: string | null };
  (data as Row[] | null || []).forEach(t => {
      const src = t.source || 'unknown';
      if (!stats[src]) stats[src] = { total: 0, resolved: 0 };
      stats[src].total++;
      if (t.status === 'resolved' || t.status === 'closed') stats[src].resolved++;
    });
    return Object.entries(stats).map(([source, s]) => ({ source, total: s.total, resolved: s.resolved, resolutionRate: s.total ? s.resolved / s.total : 0 }));
  },

   // Get user documents
  fetchUserDocuments: async (userId: string): Promise<Document[]> => {
    const { data, error } = await supabase
      .from('user_documents')
      .select('*')
      .eq('user_id', userId)
      .order('upload_date', { ascending: false });

    if (error) {
      // Gracefully degrade if table is not yet provisioned or PostgREST returns 404
      const msg = (error.message || '').toLowerCase();
      const code = (error as unknown as { code?: string; status?: number }).code;
      const status = (error as unknown as { status?: number }).status;
      const missingTable = msg.includes('relation') && msg.includes('user_documents');
      const undefinedTableCode = code === '42P01';
      const httpNotFound = status === 404 || msg.includes('404') || msg.includes('not found');
      const permissionError = status === 403 || msg.includes('permission') || msg.includes('RLS');
      if (missingTable || undefinedTableCode || httpNotFound || permissionError) {
        // Silently return empty list for expected errors
        if (process.env.NODE_ENV === 'development' && !permissionError) {
          console.warn('[api.fetchUserDocuments] user_documents not available; returning empty list.');
        }
        return [];
      }
      if (process.env.NODE_ENV === 'development') {
        console.error('Error fetching documents:', error);
      }
      throw new Error(error.message || 'Failed to fetch documents');
    }
    return data || [];
  }
};
