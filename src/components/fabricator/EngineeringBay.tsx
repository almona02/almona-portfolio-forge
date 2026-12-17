import { ManufacturingApprovalPanel } from './workflow/ManufacturingApprovalPanel';
/**
 * Almona Fabricator Pro: EngineeringBay (v2.0)
 *
 * This is the central engineering cockpit for defining the technical specification
 * of a window unit. It replaces the form-based TechnicalCalculator with a highly
 * interactive, visually-driven design experience. It seamlessly integrates the
 * SmartDrawCanvas for layout and the Apex Engine (Window3DGenerator) for
 * instantaneous, production-accurate 3D feedback.
 *
 * Prestige Enhancements:
 * - Visual-First Design: The SmartDrawCanvas is now the primary method for defining
 *   the window structure (sashes, fixed panels), making design intuitive.
 * - Intelligent System Packs: Applying a System Pack (e.g., "ROCK 60") doesn't just
 *   load profiles; it pre-configures the grid with a recommended layout.
 * - Unified Component & Hardware Management: A single, clean interface manages the
 *   bill of materials generated from the visual design.
 * - software-assisted Suggestions: The "Apply Template" button is now an intelligent
 *   "Suggest Layout" that uses heuristics to propose an optimal grid.
 * - Seamless 3D Integration: The Apex Engine is not a "preview"; it's a live,
 *   interactive twin of the engineering design.
 */

import { performanceMonitor } from '@/lib/performance';
import { Alert, AlertDescription } from '@/shared/ui/ui/alert';
import { Button } from '@/shared/ui/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/ui/dropdown-menu';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/ui/tabs';
import type { DesignCompleteHandler } from '@/lib/fabricator/engineering/designCompletion';
import { getEngineeringBayLayoutPolicy } from '@/lib/fabricator/engineering/engineeringBayLayout';
import { assessPreviewSurfaceAuthority } from '@/lib/fabricator/engineering/previewIdentity';
import { Profile, WindowUnit } from '@/types/fabricator';
import { AlertCircle, Box, CheckCircle2, ChevronDown, ChevronRight, Command, Cpu, Grid3x3, Keyboard, Layers, Menu, Ruler, Settings, ShieldCheck, Wand2 } from 'lucide-react';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

// Dynamic import for heavy 3D component
const Window3DGenerator = React.lazy(() => import('./Window3DGenerator'));

import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import { Badge } from '@/shared/ui/ui/badge';
import { Label } from '@/shared/ui/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/ui/table';

import { BuildingCodeValidator } from '@/components/national/BuildingCodeValidator';
import {
    assessPhysicsAuthority,
    engineeringBayAssumptionInputs,
} from '@/lib/fabricator/engineering/physicsAuthorityStatus';
import { buildEngineeringDepthReport } from '@/lib/fabricator/engineering/engineeringDepthChecks';
import { StructuralValidator } from '@/lib/physics/StructuralValidator';
import { useWorkflowStore } from '@/store/workflowStore';
import { PoseQuickEditModal } from './PoseQuickEditModal';
import { SmartDrawCanvas } from './SmartDrawCanvas';
const DraftingWorkbench = React.lazy(() =>
  import('./drafting/DraftingWorkbench').then((m) => ({ default: m.DraftingWorkbench })),
);
import { ArchitecturalPresetSelector, SIMPLE_PRESETS } from './drafting/prestige';
import { applyPresetIntelligence, getPresetById } from './drafting/prestige/presetApplication';
import type { DraftingOutput } from './drafting/types/drafting';
import { convertDraftingToWindowGrid } from './drafting/utils/draftingToWindowGrid';
import type { DraftingSaveSnapshot } from './drafting/utils/extractDraftingSaveSnapshot';
import { CrossSectionGenerator } from './physics/CrossSectionGenerator';

import { useEngineeringEngine } from '@/hooks/fabricator/useEngineeringEngine';
import { useModeSwitch } from '@/hooks/fabricator/usePoseSync';
import {
    persistDraftAwareDesign,
    resolveCtrlSPersistMode,
} from '@/lib/fabricator/draftAwarePersist';
import { saveThenNavigate, type SaveThenNavigateTarget } from '@/lib/fabricator/saveThenNavigate';
import { macroRecorder } from '@/lib/keyboard/macro-manager';
import { PositionSwipeControls } from './shell/PositionSwipeControls';
import { MacroRecorderPanel } from './MacroRecorderPanel';
import { EngineeringBayWorkbenchLayout } from './layout/EngineeringBayWorkbenchLayout';
import { BOMSidebar } from './bom/BOMSidebar';
import { WizardModeWrapper } from './wizard/WizardModeWrapper';

/**
 * Swappable component interfaces.
 *
 * Every visual subsystem (canvas, preview) can be replaced by passing
 * a component that satisfies the corresponding interface. If omitted,
 * the defaults (SmartDrawCanvas, Window3DGenerator) are used.
 *
 * @see src/lib/fabricator/interfaces/ for the full contracts
 */
import type { DesignCanvasComponent } from '@/lib/fabricator/interfaces/IDesignCanvas';
import type { PreviewPanelComponent } from '@/lib/fabricator/interfaces/IPreviewPanel';

interface EngineeringBayProps {
    project: WindowUnit | null;
    onDesignComplete: DesignCompleteHandler;
    onHardwareUpdate?: (hardware: any[]) => void;
    profiles: Profile[];
    relatedPositions?: WindowUnit[];
    onSelectPosition?: (id: string) => void;
    onBackToMeasuring?: () => void;
    onAddNewPose?: () => void | Promise<void>;
    mode?: 'expert' | 'wizard';
    /** Swappable design canvas (default: SmartDrawCanvas) */
    CanvasComponent?: DesignCanvasComponent;
    /** Swappable preview panel (default: Window3DGenerator via React.lazy) */
    PreviewComponent?: PreviewPanelComponent;
    /** Lets the shell/navigator reuse the same persist-only save path. */
    onRegisterPersist?: (persist: () => Promise<boolean>) => void;
}

export const EngineeringBay: React.FC<EngineeringBayProps> = ({
    project,
    onDesignComplete,
    profiles,
    relatedPositions,
    onSelectPosition,
    onBackToMeasuring,
    onAddNewPose,
    mode = 'expert',
    CanvasComponent,
    PreviewComponent,
    onRegisterPersist,
}) => {
    const { t } = useTranslation('fabricator');
    const systemPacks = useEngineeringSystemPacks();

    // --- Logic Hook ---
    const {
        liveProject: liveProjectImmediate,
        currentGrid,
        activeSystemPackId,
        activeTemplateId,
        pendingGeometryAction,
        bomData,
        error: engineError,
        actions
    } = useEngineeringEngine({
        project,
        profiles,
        onDesignComplete,
        systemPacks
    });

    // Defer the heavy 3D preview input so grid edits stay snappy.
    // The 3D preview will update on the next idle frame instead of
    // blocking the SmartDrawCanvas interaction.
    const liveProject = useDeferredValue(liveProjectImmediate);

    // --- UI State Management (move designMode first for hooks) ---
    const [designMode, setDesignMode] = useState<'smartdraw' | 'drafting'>('smartdraw');
    const draftingSnapshotRef = useRef<(() => Promise<DraftingSaveSnapshot | null>) | null>(null);
    const projectIdRef = useRef<string | null>(project?.id ?? null);
    useEffect(() => {
        projectIdRef.current = project?.id ?? null;
    }, [project?.id]);
    useEffect(() => {
        if (designMode !== 'drafting') {
            draftingSnapshotRef.current = null;
        }
    }, [designMode]);
    const handleRegisterDraftingSnapshot = useCallback((
        provider: (() => Promise<DraftingSaveSnapshot | null>) | null,
    ) => {
        draftingSnapshotRef.current = provider;
    }, []);

    // Constitutional mode switching (must be called at top level before any returns)
    const { switchMode, isSwitching } = useModeSwitch({
        poseId: project?.id || '',
        currentMode: designMode === 'drafting' ? 'drafting' : 'smartdraw',
        currentState: { grid: currentGrid, components: liveProject?.components },
        onModeChanged: (newMode) => {
            setDesignMode(newMode === 'drafting' ? 'drafting' : 'smartdraw');
        }
    });

    // --- Rest of UI State ---
    const [selectedPreset, setSelectedPreset] = useState<string | null>(activeTemplateId);
    useEffect(() => setSelectedPreset(activeTemplateId), [activeTemplateId]);
    const [showPresetSelector, setShowPresetSelector] = useState(false);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [engineeringMode, setEngineeringMode] = useState<'expert' | 'wizard'>(mode);
    const [mobileTab, setMobileTab] = useState<'design' | '3d'>('design');
    const [showQuickEditModal, setShowQuickEditModal] = useState(false);
    const [bomCollapsed, setBomCollapsed] = useState(false);
    const bayLayout = useMemo(() => getEngineeringBayLayoutPolicy(), []);

    // Sync internal mode with prop change
    useEffect(() => {
        setEngineeringMode(mode);
    }, [mode]);

    // FP-028 / P5.4 — Design Studio preview/BOM are estimate-only
    const previewSurface = useMemo(
        () => assessPreviewSurfaceAuthority({ hasApprovedManufacturingContract: false }),
        []
    );

    // --- Physics Engine Calculation (Phase 4) ---
    const physicsResults = useMemo(() => {
        // Find a representative profile (Frame/Mullion) that has physics data
        const pack = activeSystemPackId
            ? systemPacks.find((p) => p.meta.id === activeSystemPackId)
            : undefined;

        // Try to find a profile with physics data defined
        // 1. Check top-level profiles array (if enriched)
        // 2. Check windowSystemSpec.profiles_cutting_list (if enriched in-place)

        let representativeProfile: any = pack?.profiles?.find((p) => p.physics);

        if (!representativeProfile) {
            const cuttingList = (pack?.windowSystemSpec?.profiles_cutting_list || []) as any[];
            representativeProfile = cuttingList.find((p: any) => p.physics);
        }

        const physics = representativeProfile?.physics;
        const baseAuthority = assessPhysicsAuthority(
            engineeringBayAssumptionInputs({
                activeSystemPackId,
                hasProfilePhysics: Boolean(physics?.ix),
            }),
            null
        );

        if (!physics) {
            return { structResult: null, uw: null, physics: null, authority: baseAuthority, depth: null };
        }

        // W1-D: require finite positive project dimensions — no silent 1000/2000 fallbacks.
        const widthMm = Number(project?.overallWidth);
        const heightMm = Number(project?.overallHeight);
        if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(heightMm) || heightMm <= 0) {
            return { structResult: null, uw: null, physics, authority: baseAuthority, depth: null };
        }

        // 1. Structural estimate (Wind Load) — loads are still assumptions until approved
        const windParams = {
            windPressure: 1200, // Pa (assumption — not project-approved)
            mullionSpacing: widthMm / 2,
            mullionHeight: heightMm,
            maxDeflectionRatio: 200, // L/200 (assumption)
            elasticModulus: 70000, // Aluminum (assumption)
        };

        const structResult = StructuralValidator.validateProfile(physics.ix, windParams);

        // 2. W4-A thermal + plausibility + acoustic (evidence-backed gates)
        const faceWidthMm =
            typeof physics.faceWidth === 'number' && Number.isFinite(physics.faceWidth) && physics.faceWidth > 0
                ? physics.faceWidth
                : 50;
        const uf =
            typeof physics.uf === 'number' && Number.isFinite(physics.uf) && physics.uf > 0
                ? physics.uf
                : 2.4;
        const depth = buildEngineeringDepthReport({
            widthMm,
            heightMm,
            frameFaceWidthMm: faceWidthMm,
            activeSystemPackId,
            hasProfilePhysics: true,
            profileUf: uf,
            // No assumed acoustic fixture — unavailable until supplier test evidence
            approvedAcoustic: null,
        });
        const authority = assessPhysicsAuthority(
            engineeringBayAssumptionInputs({
                activeSystemPackId,
                hasProfilePhysics: true,
            }),
            { isSafe: structResult.isSafe },
        );

        return {
            structResult,
            uw: depth.thermal.uw,
            physics,
            authority,
            depth,
        };
    }, [activeSystemPackId, project, systemPacks]);

    // --- Performance Monitoring ---
    useEffect(() => {
        const startTime = performance.now();
        return () => {
            const renderTime = performance.now() - startTime;
            if (renderTime > 100) {
                //    console.warn(`[Performance] EngineeringBay render: ${renderTime.toFixed(2)}ms`);
            }
            performanceMonitor.track('engineering_bay_render', renderTime, 'EngineeringBay');
        };
    });

    // --- Drafting Mode Integration ---
    const handleDraftingValidated = useCallback((draftingOutput: DraftingOutput) => {
        // Convert drafting output to WindowGrid
        const windowGrid = convertDraftingToWindowGrid(
            draftingOutput.geometry,
            draftingOutput.template
        );

        // Update grid, system pack, and template identity via actions
        actions.updateFromDrafting(
            windowGrid,
            draftingOutput.suggestedSystemPack || null,
            draftingOutput.template?.id ?? null,
        );

        // Switch back to smartdraw mode
        setDesignMode('smartdraw');

        // Log constitutional checkpoint
        console.log('[Constitutional] Drafting → Execution transition', {
            timestamp: new Date().toISOString(),
            validationId: draftingOutput.metadata.validationId,
            tierTransition: 'Tier0 → Tier3'
        });
    }, [actions]);

    // --- Preset Selection Handler ---
    const handlePresetSelect = useCallback((presetId: string) => {
        actions.setError(null);

        const preset = getPresetById(presetId, SIMPLE_PRESETS);
        if (!preset) {
            actions.setError('Cannot apply template: the selected template no longer exists.');
            return;
        }

        // Apply preset intelligence — FP-028 / T2: fail closed; never invent 1×1
        const result = applyPresetIntelligence(
            preset,
            project?.overallWidth,
            project?.overallHeight
        );

        if (!result.ok) {
            actions.setError(result.error.message);
            console.warn('[Preset Rejected]', {
                presetId,
                presetTitle: preset.title,
                error: result.error,
            });
            return;
        }

        const compatiblePackIds = preset.templateSchema?.compatibleSystemPackIds ?? [];
        if (activeSystemPackId && !compatiblePackIds.includes(activeSystemPackId)) {
            actions.setError(`Template ${preset.title} is not compatible with system ${activeSystemPackId}.`);
            return;
        }

        const matchingPack = systemPacks.find((pack) => pack.meta.id === result.recommendedSystem);
        if (!activeSystemPackId && !matchingPack) {
            actions.setError(`Template ${preset.title} references an unavailable system pack.`);
            return;
        }

        actions.applyGrid(result.windowGrid, presetId);
        setSelectedPreset(presetId);
        if (!activeSystemPackId && matchingPack) actions.setActiveSystemPackId(matchingPack.meta.id);

        setShowPresetSelector(false);

        console.log('[Preset Applied]', {
            presetId,
            presetTitle: preset.title,
            grid: result.windowGrid,
            recommendedSystem: result.recommendedSystem
        });
    }, [project, actions, activeSystemPackId, systemPacks]);

    // --- Event Handlers ---
    const handleSystemPackSelect = useCallback((systemPackId: string) => {
        actions.selectSystem(systemPackId);
    }, [actions]);

    const handleSuggestLayout = useCallback(() => {
        // FP-028 / P5.2: never silently overwrite saved geometry
        actions.requestLayoutSuggestion();
    }, [actions]);

    const resolvePoseTarget = useCallback((target: SaveThenNavigateTarget): string | null => {
        if (!project || !relatedPositions?.length) return null;
        const idx = relatedPositions.findIndex((u) => u.id === project.id);
        if (target.kind === 'pose') return target.poseId;
        if (target.kind === 'next') {
            return idx >= 0 ? relatedPositions[idx + 1]?.id ?? null : null;
        }
        if (target.kind === 'prev') {
            return idx > 0 ? relatedPositions[idx - 1]?.id ?? null : null;
        }
        return null;
    }, [project, relatedPositions]);

    const persistCurrentDesign = useCallback(async () => {
        return persistDraftAwareDesign({
            designMode,
            expectedPoseId: projectIdRef.current,
            getCurrentPoseId: () => projectIdRef.current,
            getSnapshot: draftingSnapshotRef.current,
            persistDraftAsync: actions.persistDraftAsync,
            validateAsync: actions.validateAsync,
        });
    }, [actions, designMode]);

    useEffect(() => {
        onRegisterPersist?.(persistCurrentDesign);
    }, [onRegisterPersist, persistCurrentDesign]);

    const persistThenGo = useCallback(async (target: SaveThenNavigateTarget) => {
        if (!onSelectPosition && target.kind !== 'add') return false;
        const ok = await saveThenNavigate(target, {
            save: persistCurrentDesign,
            resolveTarget: resolvePoseTarget,
            navigate: (poseId) => { onSelectPosition?.(poseId); },
            addPose: onAddNewPose ? () => Promise.resolve(onAddNewPose()) : undefined,
        });
        if (!ok) {
            toast.error(t('engineering_bay.save_before_nav_failed', 'Save failed — stayed on current position.'));
        }
        return ok;
    }, [persistCurrentDesign, onSelectPosition, onAddNewPose, resolvePoseTarget, t]);

    const handleSaveAndNext = useCallback(() => {
        void (async () => {
            if (onAddNewPose) {
                const ok = await persistThenGo({ kind: 'add' });
                if (ok) toast.success(t('engineering_bay.save_and_next', 'Save & Next Pose'));
                return;
            }
            const ok = await persistThenGo({ kind: 'next' });
            if (ok) toast.success(t('engineering_bay.save_and_next', 'Save & Next Pose'));
        })();
    }, [onAddNewPose, persistThenGo, t]);

    /** Stable callback for Drafting Workbench "Save & Move to Next" (context menu / quick entry). */
    const handleMoveToNextForDrafting = useCallback(() => {
        void (async () => {
            if (onAddNewPose) {
                const ok = await persistThenGo({ kind: 'add' });
                if (ok) toast.success(t('engineering_bay.save_and_next', 'Save & Next Pose'));
                return;
            }
            const ok = await persistThenGo({ kind: 'next' });
            if (ok) toast.success(t('engineering_bay.save_and_next', 'Save & Next Pose'));
        })();
    }, [onAddNewPose, persistThenGo, t]);

    const handleSelectPositionGuarded = useCallback((poseId: string) => {
        if (project?.id === poseId) return;
        void persistThenGo({ kind: 'pose', poseId });
    }, [persistThenGo, project?.id]);

    const poseNavIndex = useMemo(() => {
        if (!project || !relatedPositions?.length) return { index: -1, total: 0 };
        return {
            index: relatedPositions.findIndex((u) => u.id === project.id),
            total: relatedPositions.length,
        };
    }, [project, relatedPositions]);

    /** Only expose Move to Next when actionable (add new pose or select next). */
    const moveToNextForDrafting = useMemo(() => {
        if (onAddNewPose) return handleMoveToNextForDrafting;
        if (!project || !relatedPositions?.length || !onSelectPosition) return undefined;
        const idx = relatedPositions.findIndex((u) => u.id === project.id);
        const hasNext = idx >= 0 && idx < relatedPositions.length - 1;
        return hasNext ? handleMoveToNextForDrafting : undefined;
    }, [onAddNewPose, project, relatedPositions, onSelectPosition, handleMoveToNextForDrafting]);

    // --- Keyboard Shortcuts ---
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if input is active
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) {
                return;
            }

            const isCtrl = e.ctrlKey || e.metaKey;
            const isAlt = e.altKey;

            if (isCtrl && e.key === 's') {
                e.preventDefault();
                // Drafting: persist current draft only (no pose advance).
                // SmartDraw: keep Save & Next behaviour.
                if (resolveCtrlSPersistMode(designMode) === 'persist-only') {
                    void (async () => {
                        const ok = await persistCurrentDesign();
                        if (ok) {
                            toast.success(t('engineering_bay.draft_saved', 'Draft saved'));
                        } else {
                            toast.error(t('engineering_bay.save_before_nav_failed', 'Save failed — stayed on current position.'));
                        }
                    })();
                } else {
                    handleSaveAndNext();
                }
            } else if (isCtrl && e.key === 'Enter') { // Confirm Design
                e.preventDefault();
                actions.validate();
            } else if (isAlt && (e.key === 'w' || e.key === 'W')) { // Wizard Mode
                e.preventDefault();
                setEngineeringMode(prev => prev === 'wizard' ? 'expert' : 'wizard');
            } else if (isAlt && (e.key === 'd' || e.key === 'D')) { // Drafting Mode
                e.preventDefault();
                setDesignMode(prev => prev === 'drafting' ? 'smartdraw' : 'drafting');
            } else if (isAlt && (e.key === 'a' || e.key === 'A')) { // Suggest Layout
                e.preventDefault();
                handleSuggestLayout();
            } else if (e.key === '?' && e.shiftKey) { // Help
                e.preventDefault();
                setShowShortcuts(prev => !prev);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleSaveAndNext, actions, handleSuggestLayout, designMode, persistCurrentDesign, t]);


    // --- Render Logic ---
    // Wizard Mode Render
    if (engineeringMode === 'wizard' && project) {
        return (
            <WizardModeWrapper
                projectId={project.id}
                profiles={profiles}
                onComplete={(wizardData) => {
                    console.log('Wizard Complete:', wizardData);
                    toast.success(t('wizard.design_transferred', 'Design transferred to Engineering Bay'));
                    setEngineeringMode('expert');
                }}
                onExit={() => setEngineeringMode('expert')}
            />
        );
    }

    if (!project) {
        return (
            <div className="space-y-6">
                <Card className="bg-muted/50 border-border">
                    <CardContent className="p-8 text-center">
                        <Settings className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                        <h3 className="text-lg font-semibold mb-2">{t('engineering_bay.no_project_data', 'No Project Data')}</h3>
                        <p className="text-muted-foreground">
                            {t('engineering_bay.complete_measurement', 'Please complete the measurement phase first to create a project.')}
                        </p>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // Render Drafting Workbench if in drafting mode
    if (designMode === 'drafting') {
        return (
            <div className="h-full">
                <React.Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center bg-background text-warning font-mono text-sm">
                      Loading drafting workbench…
                    </div>
                  }
                >
                  <DraftingWorkbench
                      onDesignValidated={handleDraftingValidated}
                      onExit={() => {
                          draftingSnapshotRef.current = null;
                          setDesignMode('smartdraw');
                          void switchMode('smartdraw');
                      }}
                      project={project}
                      profiles={profiles}
                      onSystemPackChange={handleSystemPackSelect}
                      onOptimizeRequest={(windowUnit) => {
                          if (windowUnit.grid) {
                              actions.updateFromDrafting(
                                  windowUnit.grid,
                                  windowUnit.systemPackId,
                                  windowUnit.presetId ?? null,
                              );
                          }
                      }}
                      onMoveToNext={moveToNextForDrafting}
                      onOpenPoseQuickEdit={project ? () => setShowQuickEditModal(true) : undefined}
                      onRegisterSnapshot={handleRegisterDraftingSnapshot}
                  />
                </React.Suspense>
                {project && (
                    <PoseQuickEditModal
                        pose={project}
                        open={showQuickEditModal}
                        onOpenChange={setShowQuickEditModal}
                        onSaved={(saved) => {
                          useWorkflowStore.getState().alignShellProject(saved);
                        }}
                    />
                )}
            </div>
        );
    }

    return (
        <div className="h-full w-full overflow-y-auto p-6 space-y-6">
            {/* --- MASTER CONTROL CARD --- */}
            <Card className="bg-card/30 border-border shadow-2xl">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <CardTitle className="flex items-center gap-3">
                            <Cpu className="h-6 w-6 text-orange-400" />
                            <span className="text-xl">{t('engineering_bay.title', 'Engineering Bay')}</span>
                            {/* ─── Pose Switcher ─────────────────────────────── */}
                            {relatedPositions && relatedPositions.length > 0 && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-7 px-2 text-xs border-border text-foreground hover:border-orange-500 hover:text-orange-300"
                                        >
                                            {project?.posNumber || 'Pose'}
                                            {activeSystemPackId && (() => {
                                                const pack = systemPacks.find((p) => p.meta?.id === activeSystemPackId);
                                                return pack?.meta?.name ? (
                                                    <span className="ml-2 text-warning font-medium" title={pack.meta.name}>
                                                        — {pack.meta.name}
                                                    </span>
                                                ) : null;
                                            })()}
                                            <ChevronDown className="h-3 w-3 ml-1" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="start" className="w-56 bg-background border-border text-foreground">
                                        {relatedPositions.map((pos) => (
                                            <DropdownMenuItem
                                                key={pos.id}
                                                onClick={() => handleSelectPositionGuarded(pos.id)}
                                                className="focus:bg-card cursor-pointer"
                                            >
                                                <div className="flex justify-between w-full">
                                                    <span className="font-mono text-xs">{pos.posNumber}</span>
                                                    <span className="text-[10px] text-muted-foreground">{pos.overallWidth}x{pos.overallHeight}</span>
                                                </div>
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                            {relatedPositions && relatedPositions.length > 1 && onSelectPosition && (
                                <PositionSwipeControls
                                    canPrev={poseNavIndex.index > 0}
                                    canNext={poseNavIndex.index >= 0 && poseNavIndex.index < poseNavIndex.total - 1}
                                    label={poseNavIndex.index >= 0 ? `${poseNavIndex.index + 1} / ${poseNavIndex.total}` : undefined}
                                    onPrev={() => { void persistThenGo({ kind: 'prev' }); }}
                                    onNext={() => { void persistThenGo({ kind: 'next' }); }}
                                />
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-muted-foreground hover:text-orange-400"
                                onClick={() => setShowShortcuts(true)}
                                title="Keyboard Shortcuts (Shift + ?)"
                            >
                                <Keyboard className="h-4 w-4" />
                            </Button>
                        </CardTitle>
                        {liveProject && (
                            <>
                                <div className="hidden lg:flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        onClick={() => void switchMode('drafting')}
                                        disabled={isSwitching}
                                        className="border-blue-400 text-blue-200 hover:bg-blue-900/30 disabled:opacity-50"
                                        title="Switch to ALMONA Drafting Workbench"
                                    >
                                        <Ruler className="h-4 w-4 mr-1" />
                                        {isSwitching ? 'Switching...' : 'Drafting Mode'}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        onClick={() => {
                                            if (onBackToMeasuring) {
                                                onBackToMeasuring();
                                            }
                                        }}
                                        className="border-cyan-400 text-cyan-200 hover:bg-cyan-900/30"
                                    >
                                        {t('engineering_bay.back_to_measuring', 'Back to Measuring')}
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        onClick={() => setEngineeringMode('wizard')}
                                        className="bg-amber-600 hover:bg-amber-700 text-white border-amber-400"
                                    >
                                        <Wand2 className="h-4 w-4 mr-2" />
                                        Wizard Mode
                                    </Button>
<Button variant="outline" onClick={() => actions.validate(true)}>Save & close</Button>
                                    <Button
                                        onClick={actions.validate}
                                        className="bg-green-600 hover:bg-green-700 text-white shadow-lg"
                                    >
                                        {t('engineering_bay.review_bom', 'Review BOM')}
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        onClick={handleSaveAndNext}
                                        className="bg-cyan-500 text-foreground hover:bg-cyan-400 shadow-lg font-semibold"
                                    >
                                        {t('engineering_bay.save_and_next', 'Save & Next Pose')}
                                    </Button>
                                </div>
                                <div className="lg:hidden">
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button variant="outline" size="icon" className="border-border bg-card/50">
                                                <Menu className="h-5 w-5 text-foreground" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-56 bg-background border-border text-foreground">
                                            <DropdownMenuItem onClick={handleSaveAndNext} className="text-info focus:text-info focus:bg-card cursor-pointer">
                                                <CheckCircle2 className="h-4 w-4 mr-2" />
                                                {t('engineering_bay.save_and_next', 'Save & Next')}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={actions.validate} className="text-success focus:text-success focus:bg-card cursor-pointer">
                                                <Box className="h-4 w-4 mr-2" />
                                                Confirm Design
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => setEngineeringMode('wizard')} className="focus:bg-card cursor-pointer">
                                                <Wand2 className="h-4 w-4 mr-2" />
                                                Wizard Mode
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => setDesignMode('drafting')} className="focus:bg-card cursor-pointer">
                                                <Ruler className="h-4 w-4 mr-2" />
                                                Drafting Mode
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => onBackToMeasuring && onBackToMeasuring()} className="focus:bg-card cursor-pointer">
                                                <ChevronDown className="h-4 w-4 mr-2 rotate-90" />
                                                Back to Measuring
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </>
                        )}
                    </div>
                </CardHeader>
                <CardContent>
                    <Alert className="bg-blue-900/30 border-blue-500/50 mb-6">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-sm">
                            {t('engineering_bay.instructions', 'Use the controls to define the window structure. The 3D model and Bill of Materials will update in real-time.')}
                        </AlertDescription>
                    </Alert>

                    {engineError && (
                        <Alert variant="destructive" className="bg-red-900/20 border-red-500 mb-6">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{engineError}</AlertDescription>
                        </Alert>
                    )}

                    <div className="lg:hidden mb-6">
                        <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as any)} className="w-full">
                            <TabsList className="grid w-full grid-cols-2 bg-background border border-border">
                                <TabsTrigger value="design" className="data-[state=active]:bg-card data-[state=active]:text-orange-400">
                                    <Layers className="h-4 w-4 mr-2" /> Design
                                </TabsTrigger>
                                <TabsTrigger value="3d" className="data-[state=active]:bg-card data-[state=active]:text-orange-400">
                                    <Box className="h-4 w-4 mr-2" /> 3D Preview
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>

                    <EngineeringBayWorkbenchLayout
                        mobileTab={mobileTab}
                        controls={
                            <>
                            <Card className="bg-background/50">
                                <CardHeader>
                                    <CardTitle className="text-base flex items-center gap-2">
                                        <Settings className="h-4 w-4 text-muted-foreground" />
                                        {t('engineering_bay.system_configuration', 'System Configuration')}
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    {/* Pattern Selection - Modal Dialog */}
                                    <div className="space-y-3">
                                        <Label className="text-sm text-foreground font-semibold">Window Pattern</Label>

                                        {/* Selected Pattern Display */}
                                        {selectedPreset && (
                                            <div className="p-3 bg-background/50 border border-border rounded-lg">
                                                <div className="flex items-center gap-2">
                                                    <Grid3x3 className="w-4 h-4 text-warning" />
                                                    <span className="text-sm text-foreground font-medium">
                                                        {getPresetById(selectedPreset, SIMPLE_PRESETS)?.title || selectedPreset}
                                                    </span>
                                                </div>
                                            </div>
                                        )}

                                        {/* Pattern Selection Button - Opens Modal */}
                                        <Dialog open={showPresetSelector} onOpenChange={setShowPresetSelector}>
                                            <Button
                                                onClick={() => setShowPresetSelector(true)}
                                                className="w-full h-12 bg-amber-700 hover:bg-amber-600 text-white shadow-lg transition-all duration-300"
                                            >
                                                <ShieldCheck className="w-5 h-5 mr-2" />
                                                <span className="text-base font-semibold">
                                                    {selectedPreset ? 'Change Pattern' : 'Open Pattern Toolkit'}
                                                </span>
                                                <ChevronRight className="w-4 h-4 ml-auto" />
                                            </Button>

                                            <DialogContent className="max-w-7xl h-[85vh] overflow-hidden flex flex-col bg-background border-border text-foreground">
                                                <DialogHeader>
                                                    <DialogTitle className="text-2xl font-bold flex items-center gap-2">
                                                        <ShieldCheck className="w-6 h-6 text-warning" />
                                                        Pattern reliability toolkit
                                                    </DialogTitle>
                                                    <DialogDescription className="text-muted-foreground">
                                                        Confirm grid size, system pack fit, and complexity before applying
                                                    </DialogDescription>
                                                </DialogHeader>

                                                {/* Scrollable Content */}
                                                <div className="flex-1 overflow-y-auto pr-2">
                                                    <ArchitecturalPresetSelector
                                                        presets={SIMPLE_PRESETS}
                                                        selectedPreset={selectedPreset || undefined}
                                                        onSelect={(id) => {
                                                            handlePresetSelect(id);
                                                            setShowPresetSelector(false);
                                                        }}
                                                        currentSystem={activeSystemPackId || undefined}
                                                        currentMaterial={project?.color || undefined}
                                                        defaultShowDetails={false}
                                                    />
                                                </div>
                                            </DialogContent>
                                        </Dialog>
                                    </div>

                                    <div className="space-y-3">
                                        <Label className="text-sm text-foreground font-semibold">{t('engineering_bay.active_system', 'Active System')}</Label>
                                        <Select
                                            value={activeSystemPackId || ""}
                                            onValueChange={handleSystemPackSelect}
                                        >
                                            <SelectTrigger className="h-14 bg-background border-2 border-border hover:border-orange-500 text-base transition-colors">
                                                <div className="flex items-center gap-3 w-full">
                                                    <Box className="w-5 h-5 text-orange-400 flex-shrink-0" />
                                                    <div className="flex flex-col items-start flex-1 min-w-0">
                                                        <span className="text-xs text-foreground font-medium tracking-wide">System Pack</span>
                                                        {activeSystemPackId ? (
                                                            <span className="text-sm text-foreground font-semibold truncate w-full text-left">
                                                                {(() => {
                                                                    const pack = systemPacks.find(p => p.meta.id === activeSystemPackId);
                                                                    return pack?.meta.name || activeSystemPackId;
                                                                })()}
                                                            </span>
                                                        ) : (
                                                            <span className="text-sm text-muted-foreground">{t('engineering_bay.select_system', 'Select System')}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </SelectTrigger>
                                            <SelectContent className="bg-background border-border text-foreground">
                                                {(
                                                    (project as any)?.allowedSystemPackIds?.length
                                                        ? systemPacks.filter((p) =>
                                                            (project as any)?.allowedSystemPackIds?.includes(p.meta.id)
                                                        )
                                                        : systemPacks
                                                ).map((pack) => (
                                                    <SelectItem
                                                        key={pack.meta.id}
                                                        value={pack.meta.id}
                                                        className="text-xs focus:bg-card"
                                                        title={pack.meta.name}
                                                    >
                                                        <div className="flex items-center gap-2" title={pack.meta.name}>
                                                            <span className="font-medium">{pack.meta.name}</span>
                                                            <Badge variant="outline" className="text-[9px] h-4 px-1 border-border text-muted-foreground">
                                                                {(pack as any).meta?.type || 'system'}
                                                            </Badge>
                                                        </div>
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    {activeSystemPackId && (
                                        <div className="grid grid-cols-2 gap-2 bg-background/50 rounded p-2 border border-border/50">
                                            <div className="flex items-center gap-2">
                                                <Layers className="h-3 w-3 text-info" />
                                                <div className="flex flex-col">
                                                    <span className="text-[10px] text-muted-foreground">{t('engineering_bay.profiles', 'Profiles')}</span>
                                                    <span className="text-xs font-mono text-foreground">
                                                        {(systemPacks.find(p => p.meta.id === activeSystemPackId) as any)?.profiles?.length || (systemPacks.find(p => p.meta.id === activeSystemPackId) as any)?.windowSystemSpec?.profiles_cutting_list?.length || 0}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Box className="h-3 w-3 text-orange-400" />
                                                <div className="flex flex-col">
                                                    <span className="text-[10px] text-muted-foreground">{t('engineering_bay.parts', 'Parts')}</span>
                                                    <span className="text-xs font-mono text-foreground">
                                                        {(systemPacks.find(p => p.meta.id === activeSystemPackId) as any)?.windowSystemSpec?.accessories_list?.length || 0}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    <Alert variant="default" className="border-blue-500/40 bg-blue-900/20 text-blue-100">
                                        <AlertDescription className="text-xs">
                                            {t(
                                                'engineering_bay.system_constraints',
                                                'System selection preserves saved geometry. Incompatible packs require an explicit conversion confirmation.'
                                            )}
                                        </AlertDescription>
                                    </Alert>

                                    {pendingGeometryAction && (
                                        <Alert
                                            variant="default"
                                            className="border-amber-500/50 bg-amber-900/20 text-amber-50"
                                            data-testid="pending-geometry-action"
                                        >
                                            <AlertDescription className="space-y-3 text-xs">
                                                <p>{pendingGeometryAction.message}</p>
                                                {pendingGeometryAction.reasons.length > 0 && (
                                                    <ul className="list-disc pl-4 text-warning/90">
                                                        {pendingGeometryAction.reasons.map((reason) => (
                                                            <li key={reason}>{reason}</li>
                                                        ))}
                                                    </ul>
                                                )}
                                                <div className="flex flex-wrap gap-2">
                                                    {pendingGeometryAction.canApply && (
                                                        <Button
                                                            size="sm"
                                                            className="bg-amber-600 hover:bg-amber-700 text-white"
                                                            onClick={actions.applyPendingGeometryAction}
                                                            data-testid="apply-pending-geometry"
                                                        >
                                                            {pendingGeometryAction.kind === 'system_conversion'
                                                                ? t('engineering_bay.apply_conversion', 'Apply pack layout')
                                                                : t('engineering_bay.apply_suggestion', 'Apply suggested layout')}
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        className="border-amber-500/50 text-warning"
                                                        onClick={actions.dismissPendingGeometryAction}
                                                        data-testid="dismiss-pending-geometry"
                                                    >
                                                        {t('engineering_bay.keep_geometry', 'Keep current geometry')}
                                                    </Button>
                                                </div>
                                            </AlertDescription>
                                        </Alert>
                                    )}

                                    <Button onClick={handleSuggestLayout} variant="outline" className="w-full">
                                        <Wand2 className="h-4 w-4 mr-2" />
                                        {t('engineering_bay.suggest_layout', 'Suggest catalog layout')}
                                    </Button>
                                </CardContent>
                            </Card>

                            {/* P3.2: BuildingCodeValidator - HBRC wind load compliance */}
                            <BuildingCodeValidator />
                            </>
                        }
                        canvas={
                            <>
                            <Card className="bg-background/50 border-orange-500/30">
                                <CardHeader>
                                    <CardTitle className="text-base flex items-center gap-2">
                                        <Layers className="h-4 w-4 text-orange-400" />
                                        {t('engineering_bay.structure', 'Structure')}
                                        <Badge className="bg-orange-500/15 border border-orange-500/40 text-orange-200 text-[10px]">
                                            {t('engineering_bay.primary_canvas', 'PRIMARY')}
                                        </Badge>
                                    </CardTitle>
                                    <CardDescription className="text-xs text-muted-foreground">
                                        {bayLayout.canvasLandmarkLabel}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div
                                        data-testid="design-grid-summary"
                                        data-rows={currentGrid?.rows ?? 0}
                                        data-cols={currentGrid?.cols ?? 0}
                                        data-cells={currentGrid?.cells?.length ?? 0}
                                        className="sr-only"
                                        aria-hidden
                                    >
                                        {(currentGrid?.cells ?? []).map((cell) => (
                                            <span
                                                key={cell.id}
                                                data-testid="design-grid-cell"
                                                data-cell-id={cell.id}
                                                data-cell-type={cell.type}
                                            />
                                        ))}
                                    </div>
                                    {CanvasComponent ? (
                                        <CanvasComponent
                                            width={project.overallWidth}
                                            height={project.overallHeight}
                                            grid={currentGrid}
                                            onGridChange={actions.updateGrid}
                                            systemPackId={activeSystemPackId}
                                        />
                                    ) : (
                                        <SmartDrawCanvas
                                            width={project.overallWidth}
                                            height={project.overallHeight}
                                            grid={currentGrid}
                                            onGridChange={actions.updateGrid}
                                        />
                                    )}
                                </CardContent>
                            </Card>

                            {/* --- MACRO RECORDER (Gold Tier) --- */}
                            <MacroRecorderPanel
                                recorder={macroRecorder}
                                className="bg-background/50 mt-4"
                                onActionExecute={async (type: string, data?: Record<string, any>) => {
                                    if (type === 'custom' && data?.shortcutAction) {
                                        await import('@/lib/keyboard/shortcuts').then(({ shortcutManager }) => {
                                            shortcutManager.executeAction(data.shortcutAction);
                                        });
                                    }
                                }}
                            />
                            </>
                        }
                        preview={
                            <>
                            <Card className="bg-background/50 sticky top-4">
                                <CardHeader>
                                    <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                                        <Box className="h-4 w-4 text-muted-foreground" />
                                        {t('engineering_bay.live_digital_twin', 'Live Digital Twin (Apex Engine v6.0)')}
                                        <Badge
                                            data-testid="preview-estimate-badge"
                                            className="bg-amber-500/15 border border-amber-500/40 text-warning text-[10px]"
                                        >
                                            {previewSurface.badgeLabel}
                                        </Badge>
                                    </CardTitle>
                                    <CardDescription
                                        className="text-xs text-warning/80"
                                        data-testid="preview-estimate-description"
                                    >
                                        {previewSurface.description}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div className="w-full h-[350px] lg:h-[600px] rounded-lg overflow-hidden border border-border">
                                        {liveProject && (
                                            PreviewComponent ? (
                                                <PreviewComponent
                                                    windowUnit={liveProject}
                                                    mode="operator"
                                                />
                                            ) : (
                                                <React.Suspense fallback={
                                                    <div className="flex items-center justify-center h-96 bg-background rounded-lg">
                                                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500"></div>
                                                        <span className="ml-3 text-foreground">{t('engineering_bay.loading_3d', 'Loading 3D Preview...')}</span>
                                                    </div>
                                                }>
                                                    <Window3DGenerator
                                                        windowUnit={liveProject}
                                                        profiles={profiles}
                                                        showControls={true}
                                                        presentationMode={false}
                                                        showErrorDetection={true}
                                                    />
                                                </React.Suspense>
                                            )
                                        )}
                                    </div>
                                </CardContent>
                            </Card>

                            {/* --- ENGINEERING PHYSICS PANEL --- */}
                            <Card className="bg-background/50 mt-6 border-l-4 border-l-amber-500">
                                <CardHeader>
                                    <CardTitle className="text-base flex items-center gap-2">
                                        <Cpu className="h-4 w-4 text-warning" />
                                        {t('engineering_bay.physics_engine', 'Engineering Physics')}
                                    </CardTitle>
                                    <CardDescription
                                        className="text-xs text-warning/90"
                                        data-testid="physics-authority-description"
                                    >
                                        {physicsResults?.authority.description ??
                                            'Inputs incomplete — physics estimates unavailable until an approved system and profile physics are selected.'}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div className="space-y-6">
                                        {/* 1. Structural Statics */}
                                        <div className="space-y-3 bg-background/40 p-3 rounded-lg border border-border">
                                            <div className="flex justify-between items-center text-sm">
                                                <div className="flex items-center gap-2">
                                                    <Ruler className="h-4 w-4 text-orange-400" />
                                                    <span className="text-foreground font-medium tracking-tight">Wind Load Performance (Ix)</span>
                                                </div>
                                                {physicsResults?.structResult ? (
                                                    <Badge
                                                        data-testid="physics-structural-badge"
                                                        className={`${
                                                            physicsResults.authority.canClaimStandardsVerification
                                                                ? physicsResults.structResult.isSafe
                                                                    ? 'bg-emerald-500/10 text-success border-emerald-500/20'
                                                                    : 'bg-rose-500/10 text-destructive border-rose-500/20'
                                                                : 'bg-amber-500/10 text-warning border-amber-500/30'
                                                        } border`}
                                                    >
                                                        {physicsResults.authority.structuralBadgeLabel}
                                                        {physicsResults.authority.canClaimStandardsVerification
                                                            ? ` (SF: ${physicsResults.structResult.safetyFactor})`
                                                            : ' — not standards-verified'}
                                                    </Badge>
                                                ) : (
                                                    <Badge
                                                        variant="outline"
                                                        className="text-muted-foreground border-border"
                                                        data-testid="physics-structural-badge"
                                                    >
                                                        {physicsResults?.authority.structuralBadgeLabel ?? 'INPUTS INCOMPLETE'}
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="space-y-1.5">
                                                <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
                                                    <span>Utilization (estimate)</span>
                                                    <span>{Math.min((physicsResults?.structResult?.utilization || 0), 100).toFixed(1)}%</span>
                                                </div>
                                                <div className="h-1.5 bg-background rounded-full overflow-hidden border border-border">
                                                    <div
                                                        className={`h-full transition-all duration-1000 ${
                                                            physicsResults?.authority.canClaimStandardsVerification &&
                                                            physicsResults?.structResult?.isSafe
                                                                ? 'bg-gradient-to-r from-blue-500 to-emerald-400'
                                                                : 'bg-amber-500'
                                                        }`}
                                                        style={{ width: `${Math.min((physicsResults?.structResult?.utilization || 0), 100)}%` }}
                                                    />
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-4 text-[10px]">
                                                <div className="flex flex-col">
                                                    <span className="text-muted-foreground">Required Inertia (estimate)</span>
                                                    <span className="text-foreground font-mono">{physicsResults?.structResult?.requiredIx?.toFixed(2) || '---'} cm⁴</span>
                                                </div>
                                                <div className="flex flex-col text-right">
                                                    <span className="text-muted-foreground">System Inertia</span>
                                                    <span className="text-info font-mono">{physicsResults?.structResult?.actualIx?.toFixed(2) || '---'} cm⁴</span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* 2. Thermal Physics (W4-A G8 summary) */}
                                        <div className="space-y-3 bg-background/40 p-3 rounded-lg border border-border" data-testid="thermal-summary">
                                            <div className="flex justify-between items-center text-sm">
                                                <div className="flex items-center gap-2">
                                                    <Box className="h-4 w-4 text-info" />
                                                    <span className="text-foreground font-medium tracking-tight">
                                                        Thermal Performance (Uw)
                                                        {physicsResults?.authority.thermalLabelSuffix === 'estimate' ? ' — estimate' : ''}
                                                    </span>
                                                </div>
                                                <span
                                                    className="font-mono text-info font-bold bg-blue-900/20 px-2 py-0.5 rounded border border-blue-800/30"
                                                    data-testid="physics-uw-value"
                                                >
                                                    {physicsResults?.uw != null ? physicsResults.uw.toFixed(2) : '---'} W/m²K
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-3 gap-2">
                                                <div className="bg-background/80 p-1.5 rounded border border-border text-center">
                                                    <span className="text-[9px] text-muted-foreground block">Uf (Frame)</span>
                                                    <span className="text-[11px] text-foreground font-mono">
                                                        {physicsResults?.depth?.thermal.params?.Uf ?? physicsResults?.physics?.uf ?? '---'}
                                                    </span>
                                                </div>
                                                <div className="bg-background/80 p-1.5 rounded border border-border text-center">
                                                    <span className="text-[9px] text-muted-foreground block">
                                                        Ug (Glass, {physicsResults?.depth?.thermal.ugSource ?? 'assumed'})
                                                    </span>
                                                    <span className="text-[11px] text-foreground font-mono">
                                                        {physicsResults?.depth?.thermal.params?.Ug?.toFixed(2) ?? '1.10'}
                                                    </span>
                                                </div>
                                                <div className="bg-background/80 p-1.5 rounded border border-border text-center">
                                                    <span className="text-[9px] text-muted-foreground block">
                                                        Ψ (Edge, {physicsResults?.depth?.thermal.psiSource ?? 'assumed'})
                                                    </span>
                                                    <span className="text-[11px] text-foreground font-mono">
                                                        {physicsResults?.depth?.thermal.params?.Psi?.toFixed(2) ?? '0.04'}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="text-[10px] text-muted-foreground" data-testid="acoustic-summary">
                                                Acoustic Rw:{' '}
                                                {physicsResults?.depth?.acoustic.status === 'evidence_backed'
                                                    ? `${physicsResults.depth.acoustic.rwDb} dB`
                                                    : 'unavailable (no dated fixture)'}
                                            </div>
                                            {(physicsResults?.depth?.plausibility?.length ?? 0) > 0 && (
                                                <ul className="text-[10px] space-y-0.5" data-testid="plausibility-findings">
                                                    {physicsResults?.depth?.plausibility.map((f) => (
                                                        <li
                                                            key={f.code}
                                                            className={
                                                                f.severity === 'error'
                                                                    ? 'text-destructive'
                                                                    : 'text-amber-600'
                                                            }
                                                        >
                                                            [{f.severity}] {f.message}
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>

                                        {/* 3. Cross Sections */}
                                        <div className="pt-4 border-t border-border">
                                            <div className="flex items-center justify-between mb-3 text-xs">
                                                <span className="text-muted-foreground font-medium">Auto-Generated Cross Sections</span>
                                                <span className="text-[10px] bg-sky-900/30 text-info px-1.5 py-0.5 rounded border border-sky-800/30">SVG-Precision: 0.1mm</span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div className="space-y-1.5">
                                                    <CrossSectionGenerator
                                                        type="frame"
                                                        width={physicsResults?.physics?.faceWidth || 60}
                                                        depth={physicsResults?.physics?.depth || 60}
                                                        glassThickness={24}
                                                        className="w-full bg-background/20 rounded border border-border/50"
                                                    />
                                                    <div className="text-[9px] text-muted-foreground text-center font-mono">Frame: {physicsResults?.physics?.faceWidth || 60}x{physicsResults?.physics?.depth || 60}mm</div>
                                                </div>
                                                <div className="space-y-1.5">
                                                    <CrossSectionGenerator
                                                        type="mullion"
                                                        width={physicsResults?.physics?.mullionWidth || 80}
                                                        depth={physicsResults?.physics?.depth || 120}
                                                        glassThickness={24}
                                                        className="w-full bg-background/20 rounded border border-border/50"
                                                    />
                                                    <div className="text-[9px] text-muted-foreground text-center font-mono">Mullion: {physicsResults?.physics?.mullionWidth || 80}x{physicsResults?.physics?.depth || 120}mm</div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                            </>
                        }
                    />
                </CardContent>
            </Card>

            <Dialog open={showShortcuts} onOpenChange={setShowShortcuts}>
                <DialogContent className="bg-background border-border max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-orange-400">
                            <Command className="h-5 w-5" />
                            Keyboard Shortcuts
                        </DialogTitle>
                        <DialogDescription>
                            Power user controls for rapid engineering. Collapse secondary rails to keep the canvas primary.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="py-2">
                        <Table>
                            <TableHeader>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableHead className="text-muted-foreground h-8">Action</TableHead>
                                    <TableHead className="text-right text-muted-foreground h-8">Shortcut</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Save & Next Pose</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Ctrl + S</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Confirm & Validate</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Ctrl + Enter</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Collapse left rail</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">{bayLayout.collapseLeftShortcut}</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Collapse right rail</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">{bayLayout.collapseRightShortcut}</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Toggle Wizard Mode</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Alt + W</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Toggle Drafting Mode</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Alt + D</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Suggest catalog layout</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Alt + A</TableCell>
                                </TableRow>
                                <TableRow className="border-border hover:bg-transparent">
                                    <TableCell className="py-2 font-medium text-foreground">Show Shortcuts</TableCell>
                                    <TableCell className="py-2 text-right font-mono text-orange-300">Shift + ?</TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </div>
                </DialogContent>
            </Dialog>

            {/* --- BILL OF MATERIALS (estimate-only design surface) --- */}
            <ManufacturingApprovalPanel />
            <BOMSidebar
                bomData={bomData}
                liveProject={liveProject}
                profiles={profiles}
                className="mt-6"
                collapsed={bomCollapsed}
                showSummary={true}
                onToggleCollapse={() => setBomCollapsed((v) => !v)}
            />
        </div>
    );
};
