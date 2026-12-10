import { estimateSource } from '@/lib/fabricator/production/estimateSource';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
    useDeletePose,
    useProject,
    useProjectPositions,
    useUpsertPose,
    useUpdateProject,
} from '@/hooks/useFabricatorQueries';
import { clearActiveProjectIfPoseDeleted } from '@/lib/fabricator/activeProjectBridge';
import type { ApexV6Output } from '@/lib/fabricator/goldTier/ApexEngineV6';
import { FeatureFlags } from '@/lib/featureFlags';
import { Button } from '@/shared/ui/ui/button';
import {
    Tabs,
    TabsList,
    TabsTrigger
} from '@/shared/ui/ui/tabs';
import type { DesignCompletionPayload } from '@/lib/fabricator/engineering/designCompletion';
import { Profile, WindowUnit } from '@/types/fabricator';
import {
    Copy,
    FileText,
    Layout,
    Menu,
    MonitorPlay,
    Plus,
    Trash2
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EngineeringBay } from '../EngineeringBay';
import { ProjectBOMAggregate } from './ProjectBOMAggregate';
import { ProjectOptimizationEstimateView } from './ProjectOptimizationEstimateView';
import { optimizeProjectEstimate, optimizeProjectEstimateWithDesignParity, type ProjectOptimizationEstimate } from '@/lib/fabricator/production/ProjectOptimizationEstimate';
import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import { ProjectQuote } from './ProjectQuote';
import { ProjectQuoteSummary } from './ProjectQuoteSummary';

/**
 * PROJECT STUDIO (Reality Workflow)
 * 
 * The main container for the professional fabrication workflow.
 * Manages:
 * 1. Project Context (Client, Job ID)
 * 2. List of Window Units (Designs)
 * 3. Workflow Stages: Design -> Optimization -> Quote
 *
 * When FeatureFlags.FABRICATOR_READ_V2 is true, project and pose data
 * are sourced from React Query (server state).  Otherwise, the legacy
 * local-state path is used for backward compatibility.
 */

interface ProjectStudioProps {
    /** V2: pass projectId to load from Supabase via React Query */
    projectId?: string;
    /** Legacy: full project object for local-state mode */
    initialProject?: {
        id: string;
        clientName: string;
        reference: string;
        units: WindowUnit[];
    };
    profiles: Profile[];
}

// Mock initial project if none provided (legacy mode)
const DEFAULT_PROJECT = {
    id: 'proj-' + Date.now(),
    clientName: 'New Client',
    reference: 'REF-001',
    units: [] as WindowUnit[],
};

export const ProjectStudio: React.FC<ProjectStudioProps> = ({
    projectId,
    initialProject = DEFAULT_PROJECT,
    profiles
}) => {
    const useV2 = FeatureFlags.FABRICATOR_READ_V2 && !!projectId;

    // ─── V2: React Query as single source of truth ─────────────────
    const { data: projectMeta } = useProject(useV2 ? projectId : undefined);
    const v2Units = useProjectPositions(useV2 ? projectId : undefined);
    const upsertPose = useUpsertPose();
    const deletePoseMutation = useDeletePose();
    const updateProject = useUpdateProject();
    const engineeringPacks = useEngineeringSystemPacks();
    const [estimate, setEstimate] = useState<ProjectOptimizationEstimate | null>(null);

    // ─── Legacy: local state ───────────────────────────────────────
    const [localProject, setLocalProject] = useState(initialProject);

    // ─── Unified read surface ──────────────────────────────────────
    const project = useMemo(() => {
        if (useV2 && projectMeta) {
            return {
                id: projectMeta.id,
                clientName: projectMeta.client_name,
                reference: projectMeta.project_code,
                units: v2Units,
            };
        }
        return localProject;
    }, [useV2, projectMeta, v2Units, localProject]);

    // ─── UI-only state ─────────────────────────────────────────────
    const [activeUnitId, setActiveUnitId] = useState<string | null>(null);
    const [workflowStage, setWorkflowStage] = useState<'design' | 'optimize' | 'quote' | 'summary'>('design');
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    // Optimization Results Cache
    const [optimizationResults] = useState<{
        projectSummary: any;
        unitResults: Map<string, ApexV6Output>;
    } | null>(null);

    // --- Derived State ---
    const activeUnit = useMemo(() =>
        project.units.find(u => u.id === activeUnitId) || null,
        [project.units, activeUnitId]);

    // --- Actions ---

    const handleAddUnit = useCallback(() => {
        const newUnit: WindowUnit = {
            id: crypto.randomUUID(),
            orderNumber: project.reference,
            projectCode: project.reference,
            projectId: project.id,
            customer: project.clientName,
            posNumber: String(project.units.length + 1),
            type: 'window',
            overallWidth: 1200,
            overallHeight: 1400,
            components: [],
            quantity: 1,
            color: '#FFFFFF',
            glazing: {},
            hardware: [],
            status: 'measuring',
            optimization: null,
            systemPackId: project.units[0]?.systemPackId || 'generic-60',
            createdAt: new Date(),
            updatedAt: new Date()
        };

        if (useV2) {
            // Persist through React Query — cache invalidation refreshes units
            upsertPose.mutate({ mode: 'create', windowUnit: newUnit }, {
                onSuccess: () => toast.success(`Unit ${newUnit.posNumber} added`),
                onError: (err) => toast.error(`Failed to add unit: ${err}`),
            });
        } else {
            setLocalProject(prev => ({
                ...prev,
                units: [...prev.units, newUnit]
            }));
            toast.success(`Unit ${newUnit.posNumber} added`);
        }
        setActiveUnitId(newUnit.id);
        setWorkflowStage('design');
    }, [project.units, project.reference, project.id, project.clientName, useV2, upsertPose]);

    const handleDuplicateUnit = useCallback((unitId: string) => {
        const unit = project.units.find(u => u.id === unitId);
        if (!unit) return;

        const newUnit: WindowUnit = {
            ...unit,
            id: crypto.randomUUID(),
            posNumber: `${unit.posNumber} (Copy)`,
            updatedAt: new Date()
        };

        if (useV2) {
            upsertPose.mutate({ mode: 'create', windowUnit: newUnit }, {
                onSuccess: () => toast.success('Unit duplicated'),
            });
        } else {
            setLocalProject(prev => ({
                ...prev,
                units: [...prev.units, newUnit]
            }));
            toast.success('Unit duplicated');
        }
    }, [project.units, useV2, upsertPose]);

    const handleDeleteUnit = useCallback((unitId: string) => {
        if (useV2) {
            deletePoseMutation.mutate(unitId, {
                onSuccess: () => toast.success('Unit removed'),
                onError: (err) => toast.error(`Failed to remove unit: ${err}`),
            });
        } else {
            setLocalProject(prev => ({
                ...prev,
                units: prev.units.filter(u => u.id !== unitId)
            }));
            clearActiveProjectIfPoseDeleted(unitId);
            toast.success('Unit removed');
        }
        if (activeUnitId === unitId) {
            setActiveUnitId(null);
        }
    }, [activeUnitId, useV2, deletePoseMutation]);

    const handleUpdateUnit = useCallback((unitId: string, updates: Partial<WindowUnit>) => {
        const unit = project.units.find(u => u.id === unitId);
        if (!unit) return;

        if (useV2) {
            const rev = unit.revision;
            if (typeof rev !== 'number' || !Number.isInteger(rev) || rev < 1) {
                toast.error('Cannot update unit: revision unavailable.');
                return;
            }
            upsertPose.mutate({
                mode: 'update',
                expected: { positionId: unit.id, projectId: unit.projectId ?? null, revision: rev },
                windowUnit: { ...unit, ...updates },
            });
        } else {
            setLocalProject(prev => ({
                ...prev,
                units: prev.units.map(u => u.id === unitId ? { ...u, ...updates } : u)
            }));
        }
    }, [project.units, useV2, upsertPose]);

    const handleDesignComplete = useCallback((payload: DesignCompletionPayload) => {
        if (activeUnitId) {
            handleUpdateUnit(activeUnitId, {
                components: payload.components,
                grid: payload.grid,
                systemPackId: payload.systemPackId ?? undefined,
                presetId: payload.presetId ?? undefined,
            });
        }
    }, [activeUnitId, handleUpdateUnit]);

    // Estimates are separate from approved manufacturing/quote results.
    useEffect(() => {
        const saved = (projectMeta?.meta as Record<string, any> | undefined)?.cutting_estimate;
        if (saved?.classification === 'estimate_only' && saved.manufacturingEligible === false &&
            saved.sourceReceipt === estimateSource(project.units, engineeringPacks)) {
            try {
                const verified = optimizeProjectEstimate(project.units, engineeringPacks);
                setEstimate(verified);
            } catch { setEstimate(null); }
        } else setEstimate(null);
    }, [project.units, engineeringPacks, projectMeta?.meta]);
    const runProjectOptimization = useCallback(() => {
        void (async () => {
            try {
                const result = await optimizeProjectEstimateWithDesignParity(project.units, engineeringPacks);
                setEstimate(result);
                setWorkflowStage('optimize');
                if (useV2 && projectMeta) {
                    updateProject.mutate({ projectId: projectMeta.id, updates: { meta: {
                        ...(projectMeta.meta as Record<string, unknown> ?? {}),
                        cutting_estimate: { ...result, sourceReceipt: estimateSource(project.units, engineeringPacks), generatedAt: new Date().toISOString(), sourcePositions: project.units.map(unit => ({ id: unit.id, updatedAt: unit.updatedAt })) },
                    } } }, {
                        onSuccess: data => data ? toast.success('Project cutting estimate saved') : toast.error('Estimate calculated but project save returned no receipt'),
                        onError: () => toast.error('Estimate calculated but saving failed. Retry before leaving.'),
                    });
                } else toast.success('Project cutting estimate calculated');
            } catch (error) {
                setEstimate(null);
                toast.error('Project estimate blocked', { description: error instanceof Error ? error.message : 'Saved cut ledgers could not be resolved.' });
            }
        })();
    }, [project.units, engineeringPacks, useV2, projectMeta, updateProject]);

    return (
        <div className="flex h-full bg-background text-foreground overflow-hidden font-sans">

            {/* --- SIDEBAR: Project Items --- */}
            <div className={`
        ${isSidebarOpen ? 'w-80' : 'w-16'} 
        flex-shrink-0 bg-background border-r border-border transition-all duration-300 flex flex-col z-20
      `}>
                <div className="p-4 border-b border-border flex items-center justify-between">
                    {isSidebarOpen ? (
                        <div>
                            <h2 className="font-bold text-lg text-orange-500">ALMONA</h2>
                            <p className="text-xs text-muted-foreground">Fabricator Studio</p>
                        </div>
                    ) : (
                        <div className="mx-auto font-bold text-orange-500">A</div>
                    )}
                    <Button variant="ghost" size="icon" onClick={() => setIsSidebarOpen(!isSidebarOpen)}>
                        <Menu className="h-4 w-4" />
                    </Button>
                </div>

                {isSidebarOpen && (
                    <div className="p-4 space-y-4">
                        <div className="bg-card/50 p-3 rounded-lg border border-border">
                            <div className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Project</div>
                            <div className="font-medium truncate">{project.clientName}</div>
                            <div className="text-sm text-muted-foreground">{project.reference}</div>
                        </div>

                        <Button onClick={handleAddUnit} className="w-full bg-orange-600 hover:bg-orange-700 text-white">
                            <Plus className="h-4 w-4 mr-2" /> Add New Unit
                        </Button>
                    </div>
                )}

                <ScrollArea className="flex-1">
                    <div className="p-2 space-y-2">
                        {project.units.map((unit, idx) => (
                            <div
                                key={unit.id}
                                className={`
                  group relative p-3 rounded-lg border transition-all cursor-pointer
                  ${activeUnitId === unit.id
                                        ? 'bg-card border-orange-500/50 shadow-lg'
                                        : 'bg-background/30 border-border hover:bg-card hover:border-border'}
                `}
                                onClick={() => {
                                    setActiveUnitId(unit.id);
                                    if (workflowStage !== 'design') setWorkflowStage('design');
                                }}
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <div className="font-medium text-sm flex items-center gap-2">
                                        <span className="bg-muted text-foreground text-[10px] px-1.5 rounded">{idx + 1}</span>
                                        {isSidebarOpen && <span className="truncate">{unit.posNumber}</span>}
                                    </div>
                                    {isSidebarOpen && (
                                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); handleDuplicateUnit(unit.id); }}>
                                                <Copy className="h-3 w-3 text-muted-foreground" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-6 w-6 hover:text-destructive" onClick={(e) => { e.stopPropagation(); handleDeleteUnit(unit.id); }}>
                                                <Trash2 className="h-3 w-3" />
                                            </Button>
                                        </div>
                                    )}
                                </div>

                                {isSidebarOpen && (
                                    <div className="space-y-2">
                                        <div className="h-10 rounded-sm border border-cyan-500/40 bg-cyan-500/10 relative overflow-hidden">
                                            <div
                                                className="absolute inset-y-1 left-1 bg-cyan-400/30 border border-cyan-400/50"
                                                style={{
                                                    width: `${Math.min(90, Math.max(20, (unit.overallWidth / 2400) * 100))}%`,
                                                }}
                                            />
                                        </div>
                                        <div className="flex justify-between text-xs text-muted-foreground">
                                            <span className="font-mono text-warning/80">{unit.overallWidth} × {unit.overallHeight} mm</span>
                                            <Badge variant="outline" className="text-[9px] h-4 px-1 border-border">
                                                {unit.systemPackId || 'Generic'}
                                            </Badge>
                                        </div>
                                    </div>
                                )}

                                {/* Active Indicator Strip */}
                                {activeUnitId === unit.id && (
                                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-orange-500 rounded-l-lg" />
                                )}
                            </div>
                        ))}
                    </div>
                </ScrollArea>

                {/* Workflow Actions */}
                {isSidebarOpen && (
                    <div className="p-4 border-t border-border space-y-2">
                        <Button
                            onClick={runProjectOptimization}
                            variant="outline"
                            className="w-full border-blue-500/30 text-info hover:bg-blue-900/20"
                        >
                            <MonitorPlay className="h-4 w-4 mr-2" /> Optimize All (Estimate)
                        </Button>
                        <Button
                            onClick={() => setWorkflowStage('quote')}
                            disabled={!optimizationResults}
                            variant="outline"
                            className="w-full border-green-500/30 text-success hover:bg-green-900/20 disabled:opacity-50"
                        >
                            <FileText className="h-4 w-4 mr-2" /> Generate Quote
                        </Button>
                        <Button
                            onClick={() => setWorkflowStage('summary')}
                            disabled={!optimizationResults}
                            variant="outline"
                            className="w-full border-amber-500/30 text-warning hover:bg-amber-900/20 disabled:opacity-50"
                        >
                            <Layout className="h-4 w-4 mr-2" /> Summary
                        </Button>
                    </div>
                )}
            </div>

            {/* --- MAIN STAGE --- */}
            <div className="flex-1 flex flex-col min-w-0 bg-background">

                {/* Top Navigation Bar */}
                <div className="h-16 border-b border-border flex items-center justify-between px-6 bg-background/50 backdrop-blur-xl">
                    <div className="flex items-center gap-4">
                        <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-muted">
                            {workflowStage === 'design' && activeUnit ? `Designing: ${activeUnit.posNumber}` :
                                workflowStage === 'optimize' ? 'Optimization & Cutting Lists' :
                                    workflowStage === 'quote' ? 'Commercial Quote' :
                                        workflowStage === 'summary' ? 'Project Summary' : 'Project Overview'}
                        </h1>
                    </div>

                    <div className="flex items-center gap-2">
                        <Tabs value={workflowStage} onValueChange={(v) => setWorkflowStage(v as any)} className="w-[500px]">
                            <TabsList className="grid w-full grid-cols-4 bg-card text-muted-foreground">
                                <TabsTrigger value="design" className="data-[state=active]:bg-orange-600 data-[state=active]:text-foreground">Design</TabsTrigger>
                                <TabsTrigger value="optimize" className="data-[state=active]:bg-blue-600 data-[state=active]:text-foreground">Optimize</TabsTrigger>
                                <TabsTrigger value="quote" className="data-[state=active]:bg-green-600 data-[state=active]:text-foreground">Quote</TabsTrigger>
                                <TabsTrigger value="summary" className="data-[state=active]:bg-amber-600 data-[state=active]:text-foreground">Summary</TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-hidden relative">

                    {workflowStage === 'design' && (
                        activeUnit ? (
                            <EngineeringBay
                                key={activeUnit.id}
                                project={activeUnit}
                                profiles={profiles}
                                onDesignComplete={handleDesignComplete}
                                // When "Save & Next" is clicked in EngineeringBay, we handle it here
                                onAddNewPose={handleAddUnit}
                                onSelectPosition={(id) => {
                                    setActiveUnitId(id);
                                }}
                                relatedPositions={project.units}
                                mode="expert"
                            />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-muted-foreground space-y-4">
                                <Layout className="h-16 w-16 opacity-20" />
                                <p>Select a unit from the sidebar or create a new one to start designing.</p>
                                <Button onClick={handleAddUnit} variant="outline" className="mt-4 border-orange-500/50 text-orange-400">
                                    Create First Unit
                                </Button>
                            </div>
                        )
                    )}

                    {workflowStage === 'optimize' && (
                        <ProjectOptimizationEstimateView estimate={estimate} onRun={runProjectOptimization} />
                    )}

                    {workflowStage === 'quote' && (
                        <ProjectQuote
                            project={project}
                            results={optimizationResults}
                        />
                    )}

                    {workflowStage === 'summary' && (
                        <div className="h-full overflow-y-auto p-6 space-y-6">
                            <ProjectBOMAggregate project={project} results={optimizationResults} />
                            <ProjectQuoteSummary project={project} results={optimizationResults} />
                        </div>
                    )}

                </div>
            </div>
        </div>
    );
};
