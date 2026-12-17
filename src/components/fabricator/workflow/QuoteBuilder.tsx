/**
 * QuoteBuilder - Fabricator workflow quote generation
 *
 * Displays BOM + optimization costs, applies markup, generates quote,
 * and stores in workflowStore. Used in pose-centric Commercial step.
 *
 * @since Phase 1.3: Core Pipeline
 */

import { fabricatorRoutes } from '@/lib/fabricator/routes';
import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import {
  validateOptimizationReconciliation,
  validateStepTransition,
} from '@/lib/fabricator/validation/WorkflowValidator';
import { generateFabricatorQuote } from '@/lib/fabricator/commercial/FabricatorQuoteService';
import { convertPoseQuoteToOrder } from '@/lib/fabricator/commercial/convertPoseQuoteToOrder';
import { upsertPoseQuote } from '@/lib/fabricator/commercial/poseQuotesClient';
import { useAuth } from '@/context/AuthContext';
import { useWorkflowStore } from '@/store/workflowStore';
import { useCompanyBranding } from '@/modules/reporting/useCompanyBranding';
import { formatCurrency } from '@/lib/i18n/formatters';
import { lazyExportQuotationPDF } from '@/lib/exports/lazyExportHandlers';
import { Button } from '@/shared/ui/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/ui/card';
import { Input } from '@/shared/ui/ui/input';
import { Label } from '@/shared/ui/ui/label';
import {
  ArrowRight,
  Download,
  FileText,
  Loader2,
  Percent,
  Receipt,
  ShoppingCart,
} from 'lucide-react';
import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

export const QuoteBuilder: React.FC = () => {
  const { projectId, poseId } = useParams<{ projectId?: string; poseId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { branding } = useCompanyBranding();
  const {
    measurementData,
    currentProject,
    optimizationResult,
    bom,
    setQuote,
    workflowIdentity,
  } = useWorkflowStore();

  const [markupPercent, setMarkupPercent] = useState(35);
  const [taxRate, setTaxRate] = useState(14);
  const [isExporting, setIsExporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isConverting, setIsConverting] = useState(false);

  const quote = useMemo(() => {
    if (!currentProject) return null;
    return generateFabricatorQuote(
      currentProject,
      optimizationResult,
      bom,
      { markupPercent, taxRate, currency: 'EGP' }
    );
  }, [currentProject, optimizationResult, bom, markupPercent, taxRate]);

  const resolveIdentity = useCallback(() => {
    const projId = projectId ?? (currentProject as { projectId?: string } | null)?.projectId;
    const posId = poseId ?? currentProject?.id;
    const revision = workflowIdentity?.revision;
    return { projId, posId, revision };
  }, [projectId, poseId, currentProject, workflowIdentity]);

  const handleSaveQuote = useCallback(async () => {
    if (!quote) return;
    setIsSaving(true);
    try {
      setQuote(quote);
      const { projId, posId, revision } = resolveIdentity();

      if (!user?.id || !projId || !posId || !revision) {
        toast.success('Quote saved locally — open a saved position revision to persist to server.');
        return;
      }

      // W1-B: quote already carries source BOM/optimization hashes, currency,
      // dated price inputs, and money-rounding from generateFabricatorQuote.
      const result = await upsertPoseQuote({
        ownerUserId: user.id,
        projectId: projId,
        positionId: posId,
        revision,
        status: 'priced',
        quote: {
          ...quote,
          sourceBomHash: quote.sourceBomHash ?? bom?.metadata?.checksum,
          sourceOptimizationHash: quote.sourceOptimizationHash,
          catalogueVersion: quote.catalogueVersion ?? bom?.qualification?.catalogueVersion ?? undefined,
          ruleVersion: quote.ruleVersion ?? bom?.qualification?.ruleVersion ?? undefined,
          priceRevision: quote.priceRevision ?? bom?.cost?.priceRevision ?? undefined,
          priceAsOf: quote.priceAsOf ?? bom?.cost?.priceAsOf ?? new Date().toISOString(),
          moneyRounding: quote.moneyRounding ?? { policy: 'half-away-from-zero', decimals: 2 },
        },
        taxRate: taxRate / 100,
        markupPercent,
      });

      if (!result.ok) {
        toast.error(`Quote saved locally; server persist failed: ${result.error}`);
        return;
      }

      toast.success(`Quote persisted for R${revision} (${result.status}).`);
    } finally {
      setIsSaving(false);
    }
  }, [quote, bom, setQuote, resolveIdentity, user?.id, taxRate, markupPercent]);

  const optimizationApproved = useMemo(
    () => validateOptimizationReconciliation(optimizationResult, currentProject).valid,
    [optimizationResult, currentProject],
  );
  const isEstimateOnly = Boolean(bom?.cost) && !optimizationApproved;

  const handleConvertToOrder = useCallback(async () => {
    if (!quote) return;
    const { projId, posId, revision } = resolveIdentity();
    if (!user?.id || !projId || !posId || !revision) {
      toast.error('Open a saved position revision before converting to an order.');
      return;
    }
    if (!optimizationApproved) {
      toast.error('Convert to Order is blocked until optimization is approved and reconciled.');
      return;
    }

    setIsConverting(true);
    try {
      setQuote(quote);
      const result = await convertPoseQuoteToOrder({
        ownerUserId: user.id,
        projectId: projId,
        positionId: posId,
        revision,
        quote,
        taxRate: taxRate / 100,
        markupPercent,
        customerName: currentProject?.customer,
        projectTitle: currentProject?.projectCode || currentProject?.orderNumber,
        optimizationApproved: true,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(
        result.reused
          ? `Order already exists for this revision (${result.orderId.slice(0, 8)}…).`
          : `Order created (${result.orderId.slice(0, 8)}…).`,
      );
      void navigate(fabricatorRoutes.studioOrders());
    } finally {
      setIsConverting(false);
    }
  }, [
    quote,
    resolveIdentity,
    user?.id,
    taxRate,
    markupPercent,
    currentProject,
    setQuote,
    navigate,
    optimizationApproved,
  ]);

  const handleExportPDF = useCallback(async () => {
    if (!currentProject || !quote) return;
    setIsExporting(true);
    try {
      // Build full Quote for PDF (QuotingEngine shape when we have optimization)
      let quoteForPDF: Parameters<typeof lazyExportQuotationPDF>[1];
      if (optimizationResult) {
        const { QuotingEngine } = await import('@/modules/commercial/QuotingEngine');
        const engine = new QuotingEngine({
          materialMarkup: markupPercent,
          laborMarkup: markupPercent,
          hardwareMarkup: markupPercent,
          glazingMarkup: markupPercent,
          defaultTaxRate: taxRate,
        });
        quoteForPDF = engine.generateQuote(currentProject, optimizationResult);
      } else {
        quoteForPDF = {
          id: `quote_${Date.now()}`,
          quoteNumber: `QT-${Date.now().toString().slice(-8)}`,
          projectId: currentProject.id,
          createdAt: new Date(),
          validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          status: 'draft' as const,
          lineItems: (quote.lineItems ?? []).map((item, i) => ({
            id: `item_${i}`,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.total,
            category: 'material' as const,
            cost: item.total / (1 + markupPercent / 100),
            margin: markupPercent,
          })),
          subtotal: quote.subtotal,
          taxRate,
          taxAmount: quote.tax,
          discount: 0,
          total: quote.total,
          profitMargin: markupPercent,
          estimatedProductionTime: 0,
        };
      }
      const blob = await lazyExportQuotationPDF(
        currentProject,
        quoteForPDF,
        { branding }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quote-${currentProject.orderNumber || currentProject.id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('PDF exported');
    } catch (err) {
      console.error('[QuoteBuilder] PDF export failed:', err);
      toast.error('Failed to export PDF');
    } finally {
      setIsExporting(false);
    }
  }, [currentProject, quote, optimizationResult, markupPercent, taxRate, branding]);

  const engineeringPacks = useEngineeringSystemPacks();

  const handleContinueToProduction = useCallback(() => {
    const validation = validateStepTransition(
      {
        measurementData, currentProject, bom, optimizationResult,
        // Complete the saved design ledger before judging BOM parity (see the Optimize step).
        systemPack: engineeringPacks.find((pack) => pack.meta.id === currentProject?.systemPackId) ?? null,
      },
      'production'
    );
    if (!validation.valid) {
      toast.error(validation.errors[0]?.message ?? 'Cannot proceed to production');
      return;
    }
    if (quote) setQuote(quote);
    const projId = projectId ?? currentProject?.id;
    const posId = poseId ?? projId;
    if (projId && posId) {
      void navigate(fabricatorRoutes.poseProduction(projId, posId));
    }
  }, [measurementData, currentProject, bom, optimizationResult, quote, setQuote, projectId, poseId, navigate, engineeringPacks]);

  if (!currentProject) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
        <FileText className="h-16 w-16 mb-4 opacity-50" />
        <p>No project data. Complete design and optimization first.</p>
      </div>
    );
  }

  const hasCostData = optimizationResult || bom?.cost;
  if (!hasCostData) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
        <Receipt className="h-16 w-16 mb-4 opacity-50" />
        <p>No cost data yet. Complete optimization to generate quote.</p>
        <Button variant="outline" onClick={() => void navigate(projectId && poseId ? fabricatorRoutes.poseOptimization(projectId, poseId) : fabricatorRoutes.studioProjects())}>Go to optimization</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="bg-background/50 border-amber-600/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-warning">
            <Receipt className="h-5 w-5" />
            {isEstimateOnly ? 'Estimate Quotation' : 'Quotation'}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {currentProject.orderNumber || currentProject.id} · {currentProject.type}
            {isEstimateOnly
              ? ' · Estimate only — Convert to Order blocked until optimization is approved'
              : ''}
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Markup & Tax */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="quote-markup" className="text-muted-foreground">Markup %</Label>
              <div className="flex items-center gap-2 mt-1">
                <Percent className="h-4 w-4 text-warning" />
                <Input
                  type="number"
                  value={markupPercent}
                  id="quote-markup"
                  onChange={(e) => setMarkupPercent(Number(e.target.value) || 0)}
                  className="bg-card border-amber-600/30 text-warning"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="quote-vat" className="text-muted-foreground">VAT %</Label>
              <div className="flex items-center gap-2 mt-1">
                <Percent className="h-4 w-4 text-warning" />
                <Input
                  type="number"
                  value={taxRate}
                  id="quote-vat"
                  onChange={(e) => setTaxRate(Number(e.target.value) || 0)}
                  className="bg-card border-amber-600/30 text-warning"
                />
              </div>
            </div>
          </div>

          {/* Line items */}
          {quote?.lineItems && quote.lineItems.length > 0 && (
            <div className="border border-amber-600/20 rounded-lg overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="bg-amber-900/20 text-warning">
                    <th className="text-left p-3">Description</th>
                    <th className="text-right p-3">Qty</th>
                    <th className="text-right p-3">Unit</th>
                    <th className="text-right p-3">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {quote.lineItems.map((item, i) => (
                    <tr key={i} className="border-t border-amber-600/10 text-foreground">
                      <td className="p-3">{item.description}</td>
                      <td className="text-right p-3">{item.quantity}</td>
                      <td className="text-right p-3">{formatCurrency(item.unitPrice, 'EGP')}</td>
                      <td className="text-right p-3 font-medium">{formatCurrency(item.total, 'EGP')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Totals */}
          {quote && (
            <div className="flex flex-col items-end gap-1 text-right">
              <div className="flex justify-between w-48">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatCurrency(quote.subtotal ?? 0, quote.currency)}</span>
              </div>
              <div className="flex justify-between w-48">
                <span className="text-muted-foreground">VAT</span>
                <span>{formatCurrency(quote.tax ?? 0, quote.currency)}</span>
              </div>
              <div className="flex justify-between w-48 font-bold text-warning text-lg pt-2 border-t border-amber-600/30">
                <span>Total</span>
                <span>{formatCurrency(quote.total, quote.currency)}</span>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap gap-3 pt-4">
            <Button
              variant="outline"
              onClick={() => void handleSaveQuote()}
              disabled={isSaving || isConverting || !quote}
              className="border-amber-600/30 text-warning hover:bg-amber-500/10"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {isEstimateOnly ? 'Save Estimate' : 'Save Quote'}
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleConvertToOrder()}
              disabled={isConverting || isSaving || !quote || !optimizationApproved}
              title={
                optimizationApproved
                  ? 'Create order from approved optimization quote'
                  : 'Blocked until optimization is approved'
              }
              className="border-emerald-600/40 text-success hover:bg-emerald-500/10 disabled:opacity-40"
              data-testid="convert-to-order"
            >
              {isConverting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <ShoppingCart className="h-4 w-4 mr-2" />
              )}
              Convert to Order
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleExportPDF()}
              disabled={isExporting}
              className="border-amber-600/30 text-warning hover:bg-amber-500/10"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Download className="h-4 w-4 mr-2" />
              )}
              Export PDF
            </Button>
            <Button
              onClick={handleContinueToProduction}
              className="bg-amber-500 hover:bg-amber-600 text-amber-950 font-semibold"
            >
              Continue to Production
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
