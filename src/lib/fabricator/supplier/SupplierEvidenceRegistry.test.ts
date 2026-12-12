import { describe, expect, it } from 'vitest';
import {
  listEvidenceBackedSuppliers,
  resolveLiveSupplierPrice,
  SYNTHETIC_SUPPLIER_DB_DISCLAIMER,
} from './SupplierEvidenceRegistry';
import { matrixByOrderDemand, matrixPendingAcceptances } from '@/lib/fabricator/ecosystem/compatibilityMatrix';
import {
  ALM6510_ACCEPTANCE,
  assertJsonLabeledIntermediate,
} from '@/lib/fabricator/production/alm6510AcceptanceStatus';
import {
  createDefaultFabricatorPluginRegistry,
  FABRICATOR_HOST_STACK,
  FabricatorPluginRegistry,
} from '@/lib/fabricator/plugins/FabricatorPluginRegistry';
import { prepareMarketplaceReload } from '@/lib/marketplaceRecovery';

describe('W4-D supplier evidence registry', () => {
  it('lists only curated evidence-backed rows (not synthetic 400+)', () => {
    const rows = listEvidenceBackedSuppliers();
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.packSourceUri.length > 0)).toBe(true);
    expect(SYNTHETIC_SUPPLIER_DB_DISCLAIMER).toMatch(/not G15 acceptance evidence/i);
  });

  it('allows live price only with dated price evidence', () => {
    const ok = resolveLiveSupplierPrice('wave1:caluminium-ps');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.currency).toBe('EGP');
      expect(ok.priceRevision).toBe(1);
    }
    const blocked = resolveLiveSupplierPrice('wave1:kompen_60_eco');
    expect(blocked.ok).toBe(false);
  });
});

describe('W4-B ALM6510 acceptance honesty', () => {
  it('keeps controller import pending and JSON intermediate', () => {
    expect(ALM6510_ACCEPTANCE.controllerImportAcceptance).toBe('pending');
    expect(ALM6510_ACCEPTANCE.mayClaimMachineReady).toBe(false);
    expect(ALM6510_ACCEPTANCE.jsonFormat).toBe('mdb-json-intermediate');
    expect(() => assertJsonLabeledIntermediate('mdb-json-intermediate')).not.toThrow();
    expect(() => assertJsonLabeledIntermediate('mdb-binary-jet')).toThrow();
  });
});

describe('W4-E plugin registry + host stack', () => {
  it('preserves React/Vite/Supabase/FastAPI and rejects Next/ORM', () => {
    expect(FABRICATOR_HOST_STACK.ui).toBe('React');
    expect(FABRICATOR_HOST_STACK.bundler).toBe('Vite');
    expect(FABRICATOR_HOST_STACK.data).toBe('Supabase');
    expect(FABRICATOR_HOST_STACK.api).toBe('FastAPI');
    expect(FABRICATOR_HOST_STACK.forbiddenMigrations).toContain('Next.js');
  });

  it('registers demand-backed plugins and rejects active+none demand', () => {
    const registry = createDefaultFabricatorPluginRegistry();
    expect(registry.get('erp.studio-commercial-ledger')?.status).toBe('pending_acceptance');
    expect(registry.activeByKind('erp').length).toBe(0);
    expect(registry.get('cnc.alm6510-mdb')?.status).toBe('pending_acceptance');

    const empty = new FabricatorPluginRegistry();
    const blocked = empty.register({
      id: 'bad.plugin',
      kind: 'erp',
      version: '1.0.0',
      label: 'Bad',
      acceptanceRef: 'x',
      orderDemand: 'none',
      status: 'active',
    });
    expect(blocked.ok).toBe(false);
  });
});

describe('W4 compatibility matrix + marketplace exercise', () => {
  it('prioritizes active order-demand rows and tracks pending acceptances', () => {
    expect(matrixByOrderDemand('active').length).toBeGreaterThan(0);
    expect(matrixPendingAcceptances().some((r) => r.id === 'ctrl-alm6510')).toBe(true);
  });

  it('exercises marketplace recovery helper (no throw off marketplace path)', async () => {
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, pathname: '/products' },
    });
    await expect(prepareMarketplaceReload()).resolves.toBeUndefined();
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });
});
