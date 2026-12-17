/**
 * Canonical Fabricator Studio route builders.
 * Single source of truth to prevent string drift across navigation callers.
 *
 * Target unified hierarchy (Fabricator Pro consolidation):
 * - /fabricator → landing/command
 * - /fabricator/studio/projects → project list
 * - /fabricator/studio/projects/:projectId/positions/:poseId/{design|optimization|commercial|production}
 * - /fabricator/studio/data/*, /fabricator/studio/reports/*, /fabricator/studio/help
 */

const STUDIO_BASE = '/fabricator/studio';

export const fabricatorRoutes = {
  /** Landing / command center */
  studioCommand: () => `${STUDIO_BASE}/command`,
  /** Project list */
  studioProjects: () => `${STUDIO_BASE}/projects`,
  /** Single project workspace (full screen) */
  studioProject: (projectId: string) => `${STUDIO_BASE}/projects/${projectId}`,
  /** Pose-centric: measuring (capture dimensions before design) */
  poseMeasuring: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/measuring`,
  /** Pose-centric: design studio */
  poseDesign: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/design`,
  /** Pose-centric: BOM review */
  poseBOM: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/bom`,
  /** Pose-centric: optimization */
  poseOptimization: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/optimization`,
  /** Pose-centric: commercial */
  poseCommercial: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/commercial`,
  /** Pose-centric: production */
  poseProduction: (projectId: string, poseId: string) =>
    `${STUDIO_BASE}/projects/${projectId}/positions/${poseId}/production`,
  /** Data studio base */
  studioData: (subPath = '') =>
    subPath ? `${STUDIO_BASE}/data/${subPath}` : `${STUDIO_BASE}/data`,
  /** Reports */
  studioReports: (subPath = '') =>
    subPath ? `${STUDIO_BASE}/reports/${subPath}` : `${STUDIO_BASE}/reports`,
  /** Production: workshop portal */
  studioProductionWorkshop: () => `${STUDIO_BASE}/production/workshop`,
  /** Production floor dashboard */
  studioProduction: () => `${STUDIO_BASE}/production`,
  /** Production: quality control (existing studio route) */
  studioProductionQuality: () => `${STUDIO_BASE}/production/quality`,
  /** Production: delivery tracking */
  studioProductionDelivery: () => `${STUDIO_BASE}/production/delivery`,
  /** User Orders workspace (owner-scoped) */
  studioOrders: () => `${STUDIO_BASE}/orders`,
  /** Production: orders management (admin bulk — gated in App) */
  studioProductionOrders: () => `${STUDIO_BASE}/production/orders`,
  /** Data: main profiles / system-pack library */
  studioDataProfiles: () => `${STUDIO_BASE}/data/profiles`,
  /** Data: custom profile builder (ProfileStudioLite) */
  studioDataProfileStudio: () => `${STUDIO_BASE}/data/profile-studio`,
  /** Data: system-pack accessories / hardware kits (admin workshop overrides) */
  studioDataAccessories: (packId?: string) =>
    packId
      ? `${STUDIO_BASE}/data/accessories?pack=${encodeURIComponent(packId)}`
      : `${STUDIO_BASE}/data/accessories`,
  /** Data: stock / remnants (InventoryDashboard) */
  studioDataStock: () => `${STUDIO_BASE}/data/stock`,
  /** Data: integration placeholders (no fake ERP) */
  studioDataIntegrations: () => `${STUDIO_BASE}/data/integrations`,
  /** Data: bent profile designer */
  studioDataBentProfiles: () => `${STUDIO_BASE}/data/bent-profiles`,
  /** Legacy wizard entry — redirects to Studio new-project (W5-A) */
  fabricatorWizard: () => '/fabricator/studio/projects?new=true',
  /** Admin: validation dashboard */
  adminValidation: () => '/admin/validation',
  /** New project wizard (legacy entry: redirect target) */
  newProjectWizard: () => '/fabricator/studio/projects?new=true',
  /** Workshop operator help (EN / AR / TR floor reference) */
  studioHelp: () => `${STUDIO_BASE}/help`,
  /** Admin manufacturing catalogue / cutting-rule approvals */
  studioApprovals: () => `${STUDIO_BASE}/approvals`,
} as const;

export type FabricatorRouteKey = keyof typeof fabricatorRoutes;
