import { approvedBOMContext } from '@/lib/fabricator/bom/approvedBOMContext';
import { ManufacturingApprovalPanel } from '@/components/fabricator/workflow/ManufacturingApprovalPanel';
/**
 * BOMReviewPage - Dedicated BOM review step (IMPROVEMENT_PLAN 1.2.3, 1.4)
 *
 * Between design and optimization. Generates and displays CompleteBOM.
 * User reviews parts list before proceeding to cut optimization.
 *
 * Route: /fabricator/studio/projects/:projectId/positions/:poseId/bom
 */

import { fabricatorRoutes } from '@/lib/fabricator/routes';
import { PresetAwareBOMGenerator } from '@/lib/fabricator/PresetAwareBOMGenerator';
import { resolveEstimatePattern } from '@/lib/fabricator/bom/resolveEstimatePattern';
import { WorkflowValidator } from '@/lib/fabricator/validation/WorkflowValidator';
import { useWorkflowStore } from '@/store/workflowStore';
import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import { Button } from '@/shared/ui/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/ui/card';
import { ArrowRight, Layers, Loader2 } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
export const BOMReviewPage: React.FC = () => {
  const { projectId, poseId } = useParams<{ projectId?: string; poseId?: string }>();
  const navigate = useNavigate();
  const { currentProject, workflowIdentity, bom, setBOM, completeStep } = useWorkflowStore();
  const engineeringPacks = useEngineeringSystemPacks();
  const [isGenerating, setIsGenerating] = useState(false);

  const systemPack = useMemo(
    () => engineeringPacks.find((p) => p.meta?.id === currentProject?.systemPackId) ?? null,
    [engineeringPacks, currentProject?.systemPackId],
  );

  const generateBOM = useCallback(async () => {
    if (!currentProject || !systemPack || !currentProject.grid) return null;
    let pattern;
    try { pattern = resolveEstimatePattern(currentProject); } catch { return null; }
    const generator = new PresetAwareBOMGenerator();
    return generator.generateCompleteBOM(
      currentProject,
      pattern,
      systemPack,
      true,
      await approvedBOMContext(currentProject, workflowIdentity).catch(() => ({
        identity: workflowIdentity,
      })),
    ).catch(() => null);
  }, [currentProject, systemPack, workflowIdentity]);

  useEffect(() => {
    if (bom || !currentProject) return;
    let mounted = true;
    setIsGenerating(true);
    void generateBOM().then((result) => {
      if (mounted && result) setBOM(result);
      if (mounted) setIsGenerating(false);
    });
    return () => { mounted = false; };
  }, [currentProject, bom, generateBOM, setBOM]);

  const handleContinue = useCallback(() => {
    if (!WorkflowValidator.validateBOMToOptimization(bom).passed) return;
    completeStep('bom');
    const projId = projectId ?? currentProject?.id;
    const posId = poseId ?? projId;
    if (projId && posId) {
      void navigate(fabricatorRoutes.poseOptimization(projId, posId));
    } else {
      void navigate(fabricatorRoutes.studioProjects());
    }
  }, [projectId, poseId, currentProject, bom, completeStep, navigate]);

  const handleBackToDesign = useCallback(() => {
    const projId = projectId ?? currentProject?.id;
    const posId = poseId ?? projId;
    if (projId && posId) {
      void navigate(fabricatorRoutes.poseDesign(projId, posId));
    } else {
      void navigate(fabricatorRoutes.studioProjects());
    }
  }, [projectId, poseId, currentProject, navigate]);

  if (!currentProject) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-12 text-center text-muted-foreground">
        <Layers className="h-16 w-16 mb-4 opacity-50" />
        <p>No project data. Complete design first.</p>
        <Button variant="outline" className="mt-4" onClick={() => void navigate(fabricatorRoutes.studioProjects())}>
          Back to Projects
        </Button>
      </div>
    );
  }

  if (isGenerating && !bom) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-12">
        <Loader2 className="h-12 w-12 text-amber-400 animate-spin mb-4" />
        <p className="text-muted-foreground">Generating Bill of Materials...</p>
      </div>
    );
  }

  const hasBOM = Boolean(bom && (bom.profiles?.length > 0 || bom.hardware?.length > 0 || bom.glazing?.length > 0));
  const canContinue = WorkflowValidator.validateBOMToOptimization(bom).passed;

  return (
    <div className="flex flex-col h-full bg-background p-6 overflow-y-auto">
      <Card className="bg-background/50 border-amber-600/30 flex-1">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-amber-200">
              <Layers className="h-5 w-5" />
              Bill of Materials
            </CardTitle>
            <p className="text-muted-foreground text-sm mt-1">
              {currentProject.orderNumber || currentProject.id} · {currentProject.posNumber}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleBackToDesign} className="border-border text-foreground">
              Back to Design
            </Button>
            <Button onClick={handleContinue} className="bg-amber-600 hover:bg-amber-700" disabled={!canContinue}>
              Continue to Optimization <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <ManufacturingApprovalPanel />
          {!hasBOM ? (
            <div className="text-center py-12 text-muted-foreground">
              <p>No BOM generated. Ensure design has grid and pattern.</p>
              <p className="text-sm mt-2">Optimization remains blocked until the BOM is manufacturing-qualified.</p>
            </div>
          ) : (
            <>
              {bom?.studioEngineeringUnresolved === true && (
                <div
                  className="border border-destructive/40 bg-destructive/10 rounded-lg p-4 text-sm text-destructive"
                  data-testid="bom-studio-engineering-unresolved"
                  dir="auto"
                >
                  <p className="font-semibold">Unresolved engineering configuration</p>
                  <p className="mt-1">
                    Engineering configuration unresolved. Do not use this estimate or quotation as
                    verified engineering or manufacturing output. Confidence is forced to 0; it is not
                    a manufacturing-qualified BOM and not manufacturing-authorized. Restore the workshop
                    overlay or re-bind the design — storage is not auto-corrected. Non-authoritative
                    estimate generation may still be permitted by existing quotation workflows.
                  </p>
                </div>
              )}
              {bom?.qualification?.status !== 'qualified' && bom?.studioEngineeringUnresolved !== true && (
                <div className="border border-amber-600/40 bg-amber-500/10 rounded-lg p-4 text-sm text-amber-200" data-testid="bom-gate-actions">
                  <p className="font-semibold">
                    Non-authoritative estimate — manufacturing qualification and manufacturing authority not granted
                  </p>
                  <ul className="mt-2 list-disc list-inside text-amber-100/80">
                    {(bom?.qualification?.reasons ?? ['Manufacturing qualification evidence is missing'])
                      .map(reason => <li key={reason}>{reason}</li>)}
                  </ul>
                  <p className="mt-2 text-amber-100/90">
                    <a className="underline" href="/fabricator/studio/approvals">Admin Approvals</a>
                    {' · '}
                    <a className="underline" href="/fabricator/studio/data/tuning">Pack qualification</a>
                    {' · '}
                    <a className="underline" href="/fabricator/studio/data/stock">Stock</a>
                  </p>
                </div>
              )}
              {bom?.profiles && bom.profiles.length > 0 && (
                <div>
                  <h4 className="text-sm font-medium text-amber-300 mb-2">Profiles</h4>
                  <div className="border border-border rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-card/50 text-muted-foreground">
                          <th className="text-left p-3">Role</th>
                          <th className="text-right p-3">Length (mm)</th>
                          <th className="text-right p-3">Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bom.profiles.map((p, i) => (
                          <tr key={i} className="border-t border-border text-foreground">
                            <td className="p-3">{p.role}</td>
                            <td className="text-right p-3">{p.length?.toFixed(0)}</td>
                            <td className="text-right p-3">{p.quantity}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {bom?.cost != null && (
                <div className="bg-card/30 rounded-lg p-4">
                  <span className="text-muted-foreground">Estimated cost: </span>
                  <span className="font-mono text-amber-300">
                    {bom.cost.totalCost != null
                      ? bom.cost.totalCost.toLocaleString('en-EG', { style: 'currency', currency: 'EGP' })
                      : '—'}
                  </span>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
