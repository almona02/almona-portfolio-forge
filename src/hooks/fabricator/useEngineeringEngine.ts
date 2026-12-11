import { generateComponentsFromGrid } from '@/algorithms/smartDraw';
import { SYSTEM_PACKS } from '@/data/systemPacks';
import { validateDesign } from '@/lib/fabricator/ConstraintEngine';
import type { DesignCompleteHandler } from '@/lib/fabricator/engineering/designCompletion';
import { resolveSystemPackProfiles } from '@/lib/fabricator/engineering/resolveSystemPackProfiles';
import {
    createLayoutSuggestionAction,
    createSystemConversionAction,
    type PendingGeometryAction,
} from '@/lib/fabricator/engineering/systemGeometryCompatibility';
import { connectHardwareForWindowType } from '@/lib/fabricator/hardwareConnector';
import { Profile, WindowGrid, WindowUnit } from '@/types/fabricator';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
// We need to verify where this utility is located relative to the hook
// EngineeringBay was in src/components/fabricator/EngineeringBay.tsx
// mergeHardwareArrays was imported from './utils/hardwareMergingUtils' -> src/components/fabricator/utils/hardwareMergingUtils
import { transformWorkerResultToBOMData } from '@/components/fabricator/bom/utils/transformBOMResult';
import type { DraftingSaveSnapshot } from '@/components/fabricator/drafting/utils/extractDraftingSaveSnapshot';
import { useBOMCalculation } from '@/hooks/useBOMCalculation';
import { mergeHardwareArrays } from '../../components/fabricator/utils/hardwareMergingUtils';

export type { DesignCompletionPayload, DesignCompleteHandler } from '@/lib/fabricator/engineering/designCompletion';
export type { DraftingSaveSnapshot } from '@/components/fabricator/drafting/utils/extractDraftingSaveSnapshot';

interface UseEngineeringEngineProps {
    project: WindowUnit | null;
    profiles: Profile[];
    onDesignComplete: DesignCompleteHandler;
    systemPacks?: typeof SYSTEM_PACKS;
}

/**
 * FP-028 / D3: Identity token for BOM commits.
 * Late responses must match the still-current position/system/geometry/revision.
 */
export function buildBomRequestKey(
    unit: Pick<WindowUnit, 'id' | 'revision' | 'overallWidth' | 'overallHeight' | 'quantity' | 'presetId'>,
    systemPackId: string | null,
    grid: WindowGrid
): string {
    return JSON.stringify({
        id: unit.id,
        revision: unit.revision ?? null,
        systemPackId,
        overallWidth: unit.overallWidth,
        overallHeight: unit.overallHeight,
        quantity: unit.quantity ?? 1,
        presetId: unit.presetId ?? null,
        grid,
    });
}

/** Empty grid for poses with no authored cells — never invent a 1×1 fixed cell. */
export const EMPTY_DESIGN_GRID: WindowGrid = { rows: 0, cols: 0, cells: [] };

/**
 * Hydrate drafting grid from the authoritative pose.
 * Gridless / cell-less poses stay empty so persistOnly cannot invent a valid
 * layout after cross-pose navigation (swipe prev/next) and PATCH it.
 */
export function gridFromAuthoritativeProject(project: WindowUnit | null | undefined): WindowGrid {
    if (project?.grid?.cells?.length) return project.grid;
    if (project?.grid) {
        return {
            ...project.grid,
            cells: project.grid.cells ?? [],
        };
    }
    return EMPTY_DESIGN_GRID;
}

export const useEngineeringEngine = ({
    project,
    profiles,
    onDesignComplete,
    systemPacks = SYSTEM_PACKS
}: UseEngineeringEngineProps) => {
    const { t } = useTranslation('fabricator');

    // --- State Management ---
    const [currentGrid, setCurrentGrid] = useState<WindowGrid>(() => gridFromAuthoritativeProject(project));
    const [activeSystemPackId, setActiveSystemPackId] = useState<string | null>(project?.systemPackId || null);
    const [activeTemplateId, setActiveTemplateId] = useState<string | null>(project?.presetId || null);
    const [error, setError] = useState<string | null>(null);
    const [pendingGeometryAction, setPendingGeometryAction] = useState<PendingGeometryAction | null>(null);

    // Live pose identity for post-await race checks (stale closures must not update UI).
    const projectIdRef = useRef<string | null>(project?.id ?? null);
    useEffect(() => {
        projectIdRef.current = project?.id ?? null;
    }, [project?.id]);

    // Sync state when the master project object changes
    useEffect(() => {
        if (project) {
            setCurrentGrid(gridFromAuthoritativeProject(project));
            setActiveSystemPackId(project.systemPackId || null);
            setActiveTemplateId(project.presetId || null);
            setPendingGeometryAction(null);
            // Do not clear `error` here — Strict Mode / parent rerenders would wipe
            // persist-failure messages from validateAsync before the UI can show them.
        }
    }, [project]);

    // --- Derived State & Memos ---
    
    // Get system pack
    const systemPack = useMemo(() => {
        return activeSystemPackId 
            ? systemPacks.find(p => p.meta.id === activeSystemPackId) || null
            : null;
    }, [activeSystemPackId, systemPacks]);

    // Effective Profiles (prioritize system pack / catalog-derived profiles)
    const effectiveProfiles = useMemo(() => {
        const packProfiles =
            systemPack?.profiles && systemPack.profiles.length > 0
                ? systemPack.profiles
                : resolveSystemPackProfiles(systemPack);
        if (packProfiles.length > 0) {
            const systemProfileIds = new Set(packProfiles.map((p) => p.id));
            return [
                ...packProfiles,
                ...profiles.filter((p) => !systemProfileIds.has(p.id)),
            ];
        }
        return profiles;
    }, [systemPack, profiles]);

    // Selected Profiles (map codes to objects)
    const selectedProfiles = useMemo(() => {
        if (!project?.systemProfileSelections || !systemPack) {
            return effectiveProfiles;
        }

        const selections = project.systemProfileSelections;
        const mappedProfiles: Profile[] = [];
        const requiredRoles = ['frame', 'sash', 'glazing_bead', 'mullion', 'transom'];

        // Helper to find and add profile
        const addProfile = (code: string | undefined, role: string) => {
             if (code) {
                const profile = systemPack.profiles?.find(p => p.id === code || p.name === code);
                if (profile) {
                    mappedProfiles.push({ ...profile, profileRole: role as any });
                    return true;
                }
             }
             return false;
        };

        addProfile(selections.frameProfileCode, 'frame');
        addProfile(selections.sashProfileCode, 'sash');
        addProfile(selections.beadProfileCode, 'glazing_bead');

        // Add missing required profiles from system pack
        requiredRoles.forEach(role => {
            if (!mappedProfiles.some(p => p.profileRole === role)) {
                const roleProfile = systemPack.profiles?.find(p => (p.profileRole || p.type) === role);
                if (roleProfile) {
                    const matched = effectiveProfiles.find(p => 
                        p.id === roleProfile.id || 
                        (p.name === roleProfile.name && p.profileRole === role)
                    );
                    if (matched) {
                        mappedProfiles.push({ ...matched, profileRole: role as any });
                    }
                }
            }
        });

        return mappedProfiles.length > 0 ? mappedProfiles : effectiveProfiles;
    }, [project?.systemProfileSelections, effectiveProfiles, systemPack]);

    // Live Project (The Engine)
    const liveProject = useMemo<WindowUnit | null>(() => {
        if (!project) return null;

        const { components, hardware: generatedHardware } = generateComponentsFromGrid(
            project,
            currentGrid,
            selectedProfiles,
            activeSystemPackId,
            systemPack
        );

        const connectedHardware = connectHardwareForWindowType(
            { ...project, components },
            components,
            systemPack
        );

        const allHardware = mergeHardwareArrays(generatedHardware, connectedHardware);

        return {
            ...project,
            grid: currentGrid,
            components,
            hardware: allHardware,
            systemPackId: activeSystemPackId || undefined,
            presetId: activeTemplateId || undefined,
            updatedAt: new Date(),
        };
    }, [project, currentGrid, selectedProfiles, activeSystemPackId, activeTemplateId, systemPack]);

    // --- BOM Worker Integration (Phase 2) ---
    const { calculateBOM, isCalculating: isBOMCalculating } = useBOMCalculation();
    const [bomData, setBOMData] = useState<any>(null); // Type 'any' temporarily to match BOMData interface complexity
    const bomRequestKeyRef = useRef<string | null>(null);

    /**
     * FP-028 / D3: Depend on manufacturing identity string, not liveProject object
     * identity (updatedAt / new arrays must not clear or re-request BOM).
     */
    const bomRequestKey = useMemo(() => {
        if (!liveProject || !activeSystemPackId) return null;
        if (!liveProject.components || liveProject.components.length === 0) return null;
        return buildBomRequestKey(
            liveProject,
            activeSystemPackId,
            liveProject.grid ?? currentGrid
        );
    }, [liveProject, activeSystemPackId, currentGrid]);

    // Calculate BOM whenever manufacturing identity changes
    useEffect(() => {
        bomRequestKeyRef.current = bomRequestKey;

        if (!bomRequestKey || !liveProject || !activeSystemPackId) {
            setBOMData(null);
            return;
        }

        // Drop prior BOM immediately so a late A response cannot linger under B UI
        setBOMData(null);

        let cancelled = false;
        const requestKey = bomRequestKey;
        const requestSystemPackId = activeSystemPackId;
        const requestLiveProject = liveProject;
        const requestGrid = liveProject.grid ?? currentGrid;

        const runBOMCalculation = async () => {
            const currentSystemPack = systemPacks.find(p => p.meta.id === requestSystemPackId);
            const patternStub = {
                id: 'custom',
                name: 'Custom',
                gridSpec: requestGrid,
            } as any;

            try {
                const result = await calculateBOM(
                    requestLiveProject,
                    patternStub,
                    currentSystemPack as any
                );

                // FP-028 / D3: reject late commits after identity/system/grid changes
                if (cancelled || bomRequestKeyRef.current !== requestKey) {
                    return;
                }

                const transformed = transformWorkerResultToBOMData(
                    result,
                    currentSystemPack,
                    (key: string, defaultVal?: string) => t(key, defaultVal || '')
                );
                setBOMData(transformed);
            } catch (err) {
                if (cancelled || bomRequestKeyRef.current !== requestKey) {
                    return;
                }
                console.error('BOM Worker Error:', err);
            }
        };

        const timeoutId = setTimeout(() => {
            void runBOMCalculation();
        }, 50);

        return () => {
            cancelled = true;
            clearTimeout(timeoutId);
        };
        // liveProject/currentGrid captured when bomRequestKey changes; t used only for labels
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bomRequestKey, calculateBOM, systemPacks]);

    // --- Actions ---

    const updateGrid = useCallback((grid: WindowGrid) => {
        setPendingGeometryAction(null);
        // Manual canvas edits unbind the saved template identity
        setActiveTemplateId(null);
        setCurrentGrid(grid);
    }, []);

    /**
     * FP-028 / D2 + P5.2: System selection changes manufacturing identity only.
     * Never replace saved geometry with pack.defaultGrid.
     * When incompatible, queue an explicit conversion proposal.
     */
    const selectSystem = useCallback((systemId: string) => {
        setError(null);
        setActiveSystemPackId(systemId);

        const pack = systemPacks.find((p) => p.meta.id === systemId);
        if (!pack || !project) {
            setPendingGeometryAction(null);
            return;
        }

        const pending = createSystemConversionAction(
            pack,
            currentGrid,
            project.overallWidth,
            project.overallHeight
        );
        setPendingGeometryAction(pending);
        if (pending) {
            setError(pending.message);
        }
    }, [currentGrid, project, systemPacks]);

    const requestLayoutSuggestion = useCallback(() => {
        if (!project) {
            setError('Cannot suggest layout: project data is missing.');
            return;
        }
        const pending = createLayoutSuggestionAction(
            currentGrid,
            project.overallWidth,
            project.overallHeight,
            activeSystemPackId
        );
        if (!pending) {
            setError(null);
            setPendingGeometryAction(null);
            return;
        }
        setPendingGeometryAction(pending);
        setError(pending.message);
    }, [project, currentGrid, activeSystemPackId]);

    const applyPendingGeometryAction = useCallback(() => {
        if (!pendingGeometryAction?.canApply) {
            setPendingGeometryAction(null);
            setError(null);
            return;
        }
        setCurrentGrid(pendingGeometryAction.proposedGrid);
        setActiveTemplateId(null);
        setPendingGeometryAction(null);
        setError(null);
    }, [pendingGeometryAction]);

    const dismissPendingGeometryAction = useCallback(() => {
        setPendingGeometryAction(null);
        setError(null);
    }, []);

    const buildCompletionPayload = useCallback((options?: {
        closeAfterSave?: boolean;
        persistOnly?: boolean;
    }) => {
        if (!liveProject) {
            setError('Cannot complete design: project data is missing.');
            return null;
        }
        if (!activeSystemPackId) {
            setError('Cannot complete design: select a system pack first.');
            return null;
        }
        if (!currentGrid?.cells?.length) {
            setError('Cannot complete design: the grid has no cells. Apply a pattern or draw the layout.');
            return null;
        }
        if (selectedProfiles.length === 0 && effectiveProfiles.length === 0) {
            setError('Cannot complete design: no frame/sash profiles resolved for this system pack.');
            return null;
        }
        if (liveProject.components.length === 0) {
            setError(
                'Cannot complete design: no cut components were generated. Check system pack profiles and grid layout.',
            );
            return null;
        }

        const validation = validateDesign(
            liveProject.overallWidth,
            liveProject.overallHeight,
            currentGrid,
            activeSystemPackId || 'generic'
        );

        if (!validation.isValid) {
            setError(validation.errors.join(' '));
            return null;
        }

        setError(null);
        return {
            ...(options?.closeAfterSave ? { closeAfterSave: true as const } : {}),
            ...(options?.persistOnly ? { persistOnly: true as const } : {}),
            components: liveProject.components,
            grid: currentGrid,
            systemPackId: activeSystemPackId,
            presetId: activeTemplateId,
        };
    }, [
        liveProject,
        currentGrid,
        activeSystemPackId,
        activeTemplateId,
        selectedProfiles.length,
        effectiveProfiles.length,
    ]);

    const validate = useCallback((closeAfterSave?: unknown): boolean => {
        const payload = buildCompletionPayload({
            closeAfterSave: closeAfterSave === true,
        });
        if (!payload) return false;
        // FP-028 / P5.3: persist grid + system + template with components.
        // Fire-and-forget (Review BOM); swallow rejection so failed saves stay
        // toast-only and do not become unhandled promise rejections.
        void Promise.resolve(onDesignComplete(payload)).catch(() => {
            setError('Failed to save design.');
        });
        return true;
    }, [buildCompletionPayload, onDesignComplete]);

    /** Awaited persist for save-then-navigate (stays on design step when persistOnly). */
    const validateAsync = useCallback(async (options?: {
        closeAfterSave?: boolean;
        persistOnly?: boolean;
    }): Promise<boolean> => {
        const payload = buildCompletionPayload(options);
        if (!payload) return false;
        try {
            await Promise.resolve(onDesignComplete(payload));
            return true;
        } catch {
            setError('Failed to save design before navigating.');
            return false;
        }
    }, [buildCompletionPayload, onDesignComplete]);


    
    // For handling preset selection externally or other grid updates that shouldn't reset system pack
    const applyGrid = useCallback((grid: WindowGrid, templateId?: string) => {
         setPendingGeometryAction(null);
         setCurrentGrid(grid);
         setActiveTemplateId(templateId ?? null);
    }, []);

    // For updates that might come from drafting
    const updateFromDrafting = useCallback((
        grid: WindowGrid,
        systemId?: string | null,
        presetId?: string | null,
    ) => {
        setPendingGeometryAction(null);
        setCurrentGrid(grid);
        if (systemId !== undefined) {
            setActiveSystemPackId(systemId || null);
        }
        if (presetId !== undefined) {
            setActiveTemplateId(presetId);
        }
    }, []);

    /**
     * Persist an explicit drafting snapshot without relying on React state flush.
     * Resolves profiles from the snapshot pack and regenerates components from the
     * candidate grid/pack/dimensions. Syncs UI only after a successful save when
     * the pose identity is still current.
     */
    const persistDraftAsync = useCallback(async (
        snapshot: DraftingSaveSnapshot,
        options?: { persistOnly?: boolean },
    ): Promise<boolean> => {
        if (!project) {
            setError('Cannot complete design: project data is missing.');
            return false;
        }
        if (!snapshot?.positionId || snapshot.positionId !== project.id) {
            setError('Cannot complete design: drafting snapshot does not match the current position.');
            return false;
        }
        if (!snapshot.systemPackId) {
            setError('Cannot complete design: select a system pack first.');
            return false;
        }
        if (!snapshot.grid?.cells?.length) {
            setError('Cannot complete design: the grid has no cells. Apply a pattern or draw the layout.');
            return false;
        }

        const candidatePack =
            systemPacks.find((pack) => pack.meta.id === snapshot.systemPackId) || null;
        const packProfiles =
            candidatePack?.profiles && candidatePack.profiles.length > 0
                ? candidatePack.profiles
                : resolveSystemPackProfiles(candidatePack);
        const catalogProfiles = packProfiles.length > 0
            ? [
                ...packProfiles,
                ...profiles.filter((profile) => !packProfiles.some((packProfile) => packProfile.id === profile.id)),
              ]
            : profiles;

        if (catalogProfiles.length === 0) {
            setError('Cannot complete design: no frame/sash profiles resolved for this system pack.');
            return false;
        }

        const validation = validateDesign(
            snapshot.overallWidth || project.overallWidth,
            snapshot.overallHeight || project.overallHeight,
            snapshot.grid,
            snapshot.systemPackId || 'generic',
        );
        if (!validation.isValid) {
            setError(validation.errors.join(' '));
            return false;
        }

        const candidateProject: WindowUnit = {
            ...project,
            overallWidth: snapshot.overallWidth || project.overallWidth,
            overallHeight: snapshot.overallHeight || project.overallHeight,
            grid: snapshot.grid,
            systemPackId: snapshot.systemPackId,
            presetId: snapshot.presetId ?? undefined,
        };

        const { components } = generateComponentsFromGrid(
            candidateProject,
            snapshot.grid,
            catalogProfiles,
            snapshot.systemPackId,
            candidatePack,
        );

        if (!components.length) {
            setError(
                'Cannot complete design: no cut components were generated. Check system pack profiles and grid layout.',
            );
            return false;
        }

        setError(null);
        try {
            await Promise.resolve(onDesignComplete({
                ...(options?.persistOnly ? { persistOnly: true as const } : {}),
                components,
                grid: snapshot.grid,
                systemPackId: snapshot.systemPackId,
                presetId: snapshot.presetId,
            }));
        } catch {
            setError('Failed to save design before navigating.');
            return false;
        }

        // Race guard: do not apply position A's save onto position B's UI.
        if (projectIdRef.current !== snapshot.positionId) {
            return true;
        }

        updateFromDrafting(snapshot.grid, snapshot.systemPackId, snapshot.presetId);
        return true;
    }, [project, systemPacks, profiles, onDesignComplete, updateFromDrafting]);

    return {
        // Data
        liveProject,
        currentGrid,
        activeSystemPackId,
        activeTemplateId,
        pendingGeometryAction,
        bomData,
        error,
        isCalculating: isBOMCalculating,
        // Actions
        actions: {
            updateGrid,
            selectSystem,
            requestLayoutSuggestion,
            applyPendingGeometryAction,
            dismissPendingGeometryAction,
            validate,
            validateAsync,
            persistDraftAsync,
            setError,
            applyGrid,
            updateFromDrafting,
            setActiveSystemPackId
        }
    };
};
