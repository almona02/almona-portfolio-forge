/**
 * FP-029 W4-E — Fabricator Pro plugin / SDK boundary for vertical integrations.
 *
 * Host architecture remains React + Vite + Supabase + FastAPI.
 * Plugins register capabilities; they do not rewrite the shell or introduce
 * Next.js / ORM stacks. Fail-closed: unknown kinds and duplicate ids rejected.
 */

export const FABRICATOR_HOST_STACK = Object.freeze({
  ui: 'React',
  bundler: 'Vite',
  data: 'Supabase',
  api: 'FastAPI',
  forbiddenMigrations: Object.freeze(['Next.js', 'Prisma', 'Drizzle', 'TypeORM'] as const),
});

export type FabricatorPluginKind =
  | 'erp'
  | 'cnc_transport'
  | 'bim'
  | 'supplier'
  | 'marketplace'
  | 'engineering';

export type FabricatorPluginManifest = {
  readonly id: string;
  readonly kind: FabricatorPluginKind;
  readonly version: string;
  readonly label: string;
  /** Customer/supplier acceptance reference (doc path or ticket). */
  readonly acceptanceRef: string;
  /** Order-demand priority — only demand-backed plugins should be active. */
  readonly orderDemand: 'active' | 'nominated' | 'none';
  readonly status: 'active' | 'pending_acceptance' | 'disabled';
};

export type PluginRegistrationResult =
  | { readonly ok: true; readonly plugin: FabricatorPluginManifest }
  | { readonly ok: false; readonly reason: string };

const SEMVER = /^\d+\.\d+\.\d+([.-][\w.-]+)?$/;

export class FabricatorPluginRegistry {
  private readonly plugins = new Map<string, FabricatorPluginManifest>();

  list(): FabricatorPluginManifest[] {
    return [...this.plugins.values()];
  }

  get(id: string): FabricatorPluginManifest | null {
    return this.plugins.get(id) ?? null;
  }

  register(manifest: FabricatorPluginManifest): PluginRegistrationResult {
    if (!manifest.id || !/^[a-z0-9][a-z0-9._-]*$/i.test(manifest.id)) {
      return { ok: false, reason: 'Plugin id must be non-empty alphanumeric (._- allowed)' };
    }
    if (this.plugins.has(manifest.id)) {
      return { ok: false, reason: `Plugin id already registered: ${manifest.id}` };
    }
    if (!SEMVER.test(manifest.version)) {
      return { ok: false, reason: `Plugin version must be semver: ${manifest.version}` };
    }
    if (!manifest.acceptanceRef) {
      return { ok: false, reason: 'acceptanceRef required (fail-closed)' };
    }
    if (manifest.status === 'active' && manifest.orderDemand === 'none') {
      return {
        ok: false,
        reason: 'Active plugins require orderDemand active|nominated (order-demand gate)',
      };
    }
    this.plugins.set(manifest.id, Object.freeze({ ...manifest }));
    return { ok: true, plugin: this.plugins.get(manifest.id)! };
  }

  unregister(id: string): boolean {
    return this.plugins.delete(id);
  }

  /** Active plugins of a kind that passed acceptance + demand gate. */
  activeByKind(kind: FabricatorPluginKind): FabricatorPluginManifest[] {
    return this.list().filter(
      (p) => p.kind === kind && p.status === 'active' && p.orderDemand !== 'none',
    );
  }
}

/** Seed registry with Wave 4 surfaces (not a framework rewrite). */
export function createDefaultFabricatorPluginRegistry(): FabricatorPluginRegistry {
  const registry = new FabricatorPluginRegistry();
  const seeds: FabricatorPluginManifest[] = [
    {
      id: 'erp.studio-commercial-ledger',
      kind: 'erp',
      version: '1.0.0',
      label: 'Studio Commercial Ledger (ERP sync scaffold)',
      acceptanceRef: 'src/lib/integrations/erp/ErpSync.ts',
      orderDemand: 'active',
      status: 'pending_acceptance',
    },
    {
      id: 'cnc.alm6510-mdb',
      kind: 'cnc_transport',
      version: '1.0.0',
      label: 'ALM 6510 binary MDB writer',
      acceptanceRef: 'docs/plans/ALM6510_CONTROLLER_ACCEPTANCE.md',
      orderDemand: 'active',
      status: 'pending_acceptance',
    },
    {
      id: 'bim.ifc4-exporter',
      kind: 'bim',
      version: '1.0.0',
      label: 'IFC4 BIMExporter',
      acceptanceRef: 'src/lib/exports/BIMExporter.ts',
      orderDemand: 'nominated',
      status: 'active',
    },
    {
      id: 'supplier.evidence-registry',
      kind: 'supplier',
      version: '1.0.0',
      label: 'Supplier evidence registry (G15)',
      acceptanceRef: 'src/lib/fabricator/supplier/SupplierEvidenceRegistry.ts',
      orderDemand: 'active',
      status: 'active',
    },
  ];
  for (const seed of seeds) {
    const result = registry.register(seed);
    if (!result.ok) {
      throw new Error(`Default plugin seed failed: ${result.reason}`);
    }
  }
  return registry;
}
