import { describe, expect, it } from 'vitest';
import { QUOTE_SAFE_COLUMNS } from './quoteColumns';

describe('customer-safe quote selection (AS-001R-FIX3)', () => {
  it('excludes internal_notes from authenticated reads/writes', () => {
    const cols = QUOTE_SAFE_COLUMNS.split(',');
    expect(cols).not.toContain('internal_notes');
    expect(QUOTE_SAFE_COLUMNS).not.toMatch(/\binternal_notes\b/);
  });

  it('includes the QuoteSummary projection columns', () => {
    const cols = QUOTE_SAFE_COLUMNS.split(',');
    for (const c of [
      'id', 'quote_number', 'status', 'digital_twin_code',
      'portal_reference', 'total_amount', 'created_at', 'related_service_ticket_id',
    ]) {
      expect(cols).toContain(c);
    }
  });

  it('includes commercial/contact columns used by PDF and dashboards', () => {
    const cols = QUOTE_SAFE_COLUMNS.split(',');
    for (const c of [
      'contact_name', 'contact_email', 'company', 'currency', 'valid_until',
      'accepted_at', 'sent_at', 'machine_id',
    ]) {
      expect(cols).toContain(c);
    }
  });
});
