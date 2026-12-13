import { describe, expect, it } from 'vitest';
import DOMPurify from 'dompurify';

function sanitizeTicketHtml(html: string): string {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

describe('DOMPurify ticket HTML (TicketWizardDialog preview)', () => {
  it('strips script and event-handler markup', () => {
    const dirty =
      '<p>ok</p><script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">x</a>';
    const clean = sanitizeTicketHtml(dirty);
    expect(clean.toLowerCase()).not.toContain('<script');
    expect(clean.toLowerCase()).not.toContain('onerror');
    expect(clean.toLowerCase()).not.toContain('javascript:');
    expect(clean).toContain('ok');
  });
});
