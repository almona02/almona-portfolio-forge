import { WorkshopBOMRulesEditor } from './WorkshopBOMRulesEditor';
import { PackPatternAdvancedEditor } from './PackPatternAdvancedEditor';
import { Input } from '@/shared/ui/ui/input';
import { loadCustomSystemsFromSupabase } from '@/lib/fabricator/systemPackSupabase';
/**
 * System Pack Tuning Studio
 * 
 * Allows tuning multiple profiles within a system pack (Frame + Sash)
 * After tuning, mark as verified and proceed to design interface
 */

import { SYSTEM_PACKS } from '@/data/systemPacks';
import { EGYPTIAN_UPVC_SYSTEMS } from '@/data/upvc-systems';
import { addCustomSystemAsync, loadCustomSystems } from '@/lib/fabricator/customSystemStorage';
import { fabricatorRoutes } from '@/lib/fabricator/routes';
import { allProfilesExplicitlyTuned } from '@/lib/fabricator/tuningReadiness';
import {
  applyStudioSlidingTrackClearance,
  bindUnitToStudioEngineering,
  resolveFrameDepthMmForTrackClearance,
} from '@/lib/fabricator/studio/studioEngineeringBinding';
import { commitWorkshopEngineeringRevision } from '@/lib/fabricator/studio/workshopPackHistory';
import {
  computeSlidingTrackClearanceLimits,
  formatSlidingTrackClearanceError,
  validateSlidingTrackClearanceMm,
} from '@/lib/fabricator/studio/slidingTrackClearanceContract';
import { useWorkflowStore } from '@/store/workflowStore';
import { supabase } from '@/lib/supabase';
import { Alert, AlertDescription } from '@/shared/ui/ui/alert';
import { Label } from '@/shared/ui/ui/label';
import { useTranslation } from 'react-i18next';
import type { SystemPack as EngineeringSystemPack } from '@/types/fabricator';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/ui/alert-dialog';
import { Badge } from '@/shared/ui/ui/badge';
import { Button } from '@/shared/ui/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/ui/tabs';
import type { Profile } from '@/types/fabricator';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BoxSelect,
  CheckCircle2,
  Edit,
  Gauge,
  GaugeCircle,
  Layers,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Wrench,
  Zap
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CalibrationWizard } from './CalibrationWizard';
import { ProfileDefinitionWizard } from './ProfileDefinitionWizard';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { ProfileTuningStudio } from './tuning/ProfileTuningStudio';

interface SystemPackProfile {
  id: string;
  name: string;
  type: 'frame' | 'sash' | 'mullion' | 'transom' | 'bead' | 'interlock' | 'screen_track' | 'accessory';
  material: string;
  unitWeight?: number;
  barLength?: number;
  width?: number;
  height?: number;
  thickness?: number;
  micronConfig?: any;
  specifications?: any;
  tuningStatus?: 'untuned' | 'in_progress' | 'tuned';
}

interface SystemPack {
  id: string;
  name: string;
  manufacturer: string;
  region: string;
  profiles: SystemPackProfile[];
  isComplete: boolean;
  tuningStatus?: 'untuned' | 'in_progress' | 'tuned';
  createdAt: string;
  updatedAt?: string;
  /** FP-STUDIO-002R — geometric sliding track clearance (workshop draft). */
  studioAssemblyGeometry?: {
    slidingTrackClearanceMm?: number;
    synthetic?: boolean;
  };
}

export const SystemPackTuningStudio: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslation('fabricator');
  const systemPackId = searchParams.get('systemPackId');

  const [systemPack, setSystemPack] = useState<SystemPack | null>(null);
  const [selectedProfileIndex, setSelectedProfileIndex] = useState<number>(0);
  const [tunedProfiles, setTunedProfiles] = useState<Set<string>>(new Set());
  const [tuningProfile, setTuningProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [viewMode, setViewMode] = useState<'tabs' | 'cards'>('cards');
  const [showProfileWizard, setShowProfileWizard] = useState(false);
  const [editingProfile, setEditingProfile] = useState<SystemPackProfile | null>(null);
  const [deletingProfile, setDeletingProfile] = useState<SystemPackProfile | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingWizardOpen, setPendingWizardOpen] = useState(false);
  const [calibrationProfile, setCalibrationProfile] = useState<SystemPackProfile | null>(null);
  const [showCalibrationDialog, setShowCalibrationDialog] = useState(false);
  /** FP-STUDIO-002R operator draft for sliding track Z clearance (mm). */
  const [trackClearanceDraft, setTrackClearanceDraft] = useState<string>('');
  const [trackClearanceError, setTrackClearanceError] = useState<string | null>(null);

  // Get user ID from auth
  useEffect(() => {
    const getUserId = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      setUserId(session?.user?.id || null);
    };
    void getUserId();
  }, []);

  // Open wizard when userId becomes available and we're pending
  useEffect(() => {
    if (userId && pendingWizardOpen) {
      setPendingWizardOpen(false);
      setShowProfileWizard(true);
    }
  }, [userId, pendingWizardOpen]);

  // Load system pack from localStorage or original systems
  useEffect(() => {
    if (!systemPackId) {
      return;
    }

    try {
      const roleOf = (p: any): SystemPackProfile['type'] => {
        const role = p.profileRole || p.type || p.role;
        if (role === 'glazing_bead' || role === 'bead') return 'bead';
        if (String(role).startsWith('sash')) return 'sash';
        if (role === 'mullion' || role === 'transom' || role === 'frame' || role === 'interlock' || role === 'screen_track' || role === 'accessory') return role;
        return 'frame';
      };

      const normalizePack = (raw: any, fallbackMaterial: 'aluminum' | 'upvc' = 'aluminum'): SystemPack => {
        const packMeta = raw.meta || {};
        const listed = raw.profiles;
        const profiles = Array.isArray(listed) && listed.length
          ? listed
          : (raw.windowSystemSpec?.profiles_cutting_list || []);
        const systemPackProfiles: SystemPackProfile[] = profiles.map((p: any) => ({
          id: p.id,
          name: p.name || p.profile || 'Profile',
          type: roleOf(p),
          material: p.material || fallbackMaterial,
          unitWeight: p.weightPerMeter || p.weightKgPerM || p.unitWeight,
          barLength: p.specifications?.barLength || p.barLength || 6000,
          width: p.width || p.width_mm || p.widthMm,
          height: p.height || p.height_mm || p.heightMm,
          thickness: p.thickness,
          micronConfig: p.micronConfig || p.specifications,
          tuningStatus: p.tuningStatus || 'untuned',
        }));

        return {
          id: raw.id || packMeta.id || systemPackId,
          name: raw.name || packMeta.name || 'Unknown System',
          manufacturer: raw.manufacturer || packMeta.brands?.[0] || 'Unknown',
          region: raw.region || packMeta.regions?.[0] || 'global',
          profiles: systemPackProfiles,
          tuningStatus: raw.tuningStatus || 'untuned',
          createdAt: raw.createdAt || new Date().toISOString(),
          isComplete: Boolean(raw.isComplete),
          studioAssemblyGeometry: raw.studioAssemblyGeometry,
        };
      };

      // First try custom/tuned version (may be meta-shaped or studio-shaped)
      const stored = localStorage.getItem(`custom-profile-${systemPackId}`);
      if (stored) {
        const pack = normalizePack(JSON.parse(stored));
        setSystemPack(pack);
        const tuned = new Set<string>();
        pack.profiles?.forEach((p: SystemPackProfile) => {
          if (p.tuningStatus === 'tuned') tuned.add(p.id);
        });
        setTunedProfiles(tuned);
        const existingMm = pack.studioAssemblyGeometry?.slidingTrackClearanceMm;
        const frameDepth =
          typeof pack.profiles.find((p) => p.type === 'frame')?.height === 'number'
            ? (pack.profiles.find((p) => p.type === 'frame')!.height as number)
            : 60;
        const defaults = computeSlidingTrackClearanceLimits(frameDepth);
        setTrackClearanceDraft(
          typeof existingMm === 'number' && Number.isFinite(existingMm)
            ? String(existingMm)
            : String(Number(defaults.defaultClearanceMm.toFixed(3))),
        );
        setTrackClearanceError(null);
        return;
      }

      const customPack = loadCustomSystems().find((p) => p.meta?.id === systemPackId);
      const originalPack = customPack ||
        SYSTEM_PACKS.find((p: any) => p.meta?.id === systemPackId) ||
        EGYPTIAN_UPVC_SYSTEMS.find((p: any) => p.meta?.id === systemPackId);

      if (originalPack) {
        const pack = normalizePack(
          originalPack,
          (originalPack as any).upvcSpec ? 'upvc' : 'aluminum',
        );
        setSystemPack(pack);
        setTunedProfiles(new Set());
        const existingMm = pack.studioAssemblyGeometry?.slidingTrackClearanceMm
          ?? (originalPack as EngineeringSystemPack).studioAssemblyGeometry?.slidingTrackClearanceMm;
        const frameDepth =
          typeof pack.profiles.find((p) => p.type === 'frame')?.height === 'number'
            ? (pack.profiles.find((p) => p.type === 'frame')!.height as number)
            : 60;
        const defaults = computeSlidingTrackClearanceLimits(frameDepth);
        setTrackClearanceDraft(
          typeof existingMm === 'number' && Number.isFinite(existingMm)
            ? String(existingMm)
            : String(Number(defaults.defaultClearanceMm.toFixed(3))),
        );
        setTrackClearanceError(null);
        return;
      }

      // Pack not found, redirect back
      void navigate(fabricatorRoutes.studioData());
    } catch (error) {
      console.error('Error loading system pack:', error);
      void navigate(fabricatorRoutes.studioData());
    }
  }, [systemPackId, navigate]);

  const allProfilesTuned = allProfilesExplicitlyTuned(systemPack?.profiles, tunedProfiles);

  // Convert SystemPackProfile to Profile type for ProfileTuningStudio
  const convertToProfile = (packProfile: SystemPackProfile): Profile => {
    // Map material types - Profile only supports 'aluminum' | 'upvc' | 'wood'
    let material: 'aluminum' | 'upvc' | 'wood' = 'aluminum';
    if (packProfile.material === 'upvc') {
      material = 'upvc';
    } else if (packProfile.material === 'wood') {
      material = 'wood';
    }

    // Map profile type to Profile's profileRole
    const typeMap: Record<string, Profile['profileRole']> = {
      'frame': 'frame',
      'sash': 'sash',
      'mullion': 'mullion',
      'transom': 'transom',
      'bead': 'glazing_bead',
    };
    const profileRole = typeMap[packProfile.type] || 'frame';

    return {
      id: packProfile.id,
      name: packProfile.name,
      material,
      width: packProfile.width || 50,
      height: packProfile.height || 50,
      thickness: packProfile.thickness || 1.5,
      color: '#cccccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: systemPack?.manufacturer || '',
      profileRole,
      weightPerMeter: packProfile.unitWeight,
      barLength: packProfile.barLength,
      systemBrand: systemPack?.manufacturer,
      systemPackIds: systemPack ? [systemPack.id] : [],
      specifications: {
        ...packProfile.micronConfig,
        tuningStatus: packProfile.tuningStatus || 'untuned',
        unitWeight: packProfile.unitWeight,
        barLength: packProfile.barLength,
      },
      calibrations: [],
      machiningMacros: [],
    };
  };

  const [showSwitchProfileDialog, setShowSwitchProfileDialog] = useState(false);
  const [pendingProfile, setPendingProfile] = useState<SystemPackProfile | null>(null);

  const handleOpenTuning = (profile: SystemPackProfile) => {
    // Check for unsaved changes before opening new profile
    if (hasUnsavedChanges && tuningProfile) {
      setPendingProfile(profile);
      setShowSwitchProfileDialog(true);
      return;
    }

    const profileForTuning = convertToProfile(profile);
    setTuningProfile(profileForTuning);
    setHasUnsavedChanges(false); // Reset for new profile
  };

  const handleConfirmSwitchProfile = () => {
    if (pendingProfile) {
      const profileForTuning = convertToProfile(pendingProfile);
      setTuningProfile(profileForTuning);
      setHasUnsavedChanges(false);
      setPendingProfile(null);
      setShowSwitchProfileDialog(false);
    }
  };

  const handleTuningClose = async (hasChanges: boolean = false) => {
    if (hasChanges) {
      setHasUnsavedChanges(true);
    }

    // If profile was updated, refresh the system pack data
    if (tuningProfile && userId) {
      try {
        // Fetch the latest profile data from database
        const { data: updatedProfileData, error } = await supabase
          .from('fabricator_profiles')
          .select('*')
          .eq('id', tuningProfile.id)
          .eq('user_id', userId)
          .single();

        if (!error && updatedProfileData && systemPack) {
          // Type guard: ensure updatedProfileData has the expected structure
          const profileData = updatedProfileData as {
            id: string;
            width?: number;
            height?: number;
            thickness?: number;
            specifications?: any;
          };

          // Update the system pack with fresh database data
          const updatedProfiles = systemPack.profiles.map(p => {
            if (p.id === tuningProfile.id) {
              return {
                ...p,
                width: profileData.width ?? p.width,
                height: profileData.height ?? p.height,
                thickness: profileData.thickness ?? p.thickness,
                specifications: profileData.specifications ?? p.specifications,
                tuningStatus: (profileData.specifications)?.tuningStatus ?? p.tuningStatus,
              };
            }
            return p;
          });

          const updatedPack = {
            ...systemPack,
            profiles: updatedProfiles,
          };

          localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
          setSystemPack(updatedPack);

          const tuned = new Set<string>();
          updatedPack.profiles?.forEach((p: SystemPackProfile) => {
            if (p.tuningStatus === 'tuned') {
              tuned.add(p.id);
            }
          });
          setTunedProfiles(tuned);
        }
      } catch (err) {
        console.error('Error refreshing system pack after tuning close:', err);
      }
    }

    setTuningProfile(null);

    // Always navigate back to system packs gallery after closing
    void navigate(fabricatorRoutes.studioData());
  };

  const handleExit = () => {
    if (hasUnsavedChanges) {
      setShowExitConfirm(true);
    } else {
      handleConfirmExit();
    }
  };

  const handleConfirmExit = () => {
    // Get return URL or default to System Packs Gallery
    const returnUrl = sessionStorage.getItem('tuning_return_url');
    if (returnUrl) {
      try {
        const data = JSON.parse(returnUrl);
        sessionStorage.removeItem('tuning_return_url');
        void navigate(data.url, { state: data.params || {} });
      } catch {
        void navigate(fabricatorRoutes.studioData());
      }
    } else {
      void navigate(fabricatorRoutes.studioData());
    }
  };

  const handleCancelExit = () => {
    setShowExitConfirm(false);
  };

  const handleAddProfile = (profile: Profile) => {
    if (!systemPack || !systemPackId) return;

    const newProfile: SystemPackProfile = {
      id: profile.id || `profile_${Date.now()}`,
      name: profile.name,
      type: (profile.profileRole || profile.specifications?.role || profile.type || 'frame') as SystemPackProfile['type'],
      material: profile.material || 'aluminum',
      unitWeight: profile.weightPerMeter ?? profile.unitWeight,
      barLength: profile.barLength,
      width: profile.width,
      height: profile.height,
      thickness: profile.thickness,
      micronConfig: profile.specifications,
      tuningStatus: 'untuned',
    };

    const updatedPack: SystemPack = {
      ...systemPack,
      profiles: [...systemPack.profiles, newProfile],
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
    setSystemPack(updatedPack);
    setShowProfileWizard(false);
    setHasUnsavedChanges(true);
  };

  const handleEditProfile = (profile: Profile) => {
    if (!systemPack || !systemPackId || !editingProfile) return;

    const updatedProfiles = systemPack.profiles.map(p =>
      p.id === editingProfile.id
        ? {
          ...p,
          name: profile.name,
          type: (profile.profileRole || profile.type || p.type) as SystemPackProfile['type'],
          material: profile.material || p.material,
          unitWeight: profile.weightPerMeter ?? profile.unitWeight ?? p.unitWeight,
          barLength: profile.barLength ?? p.barLength,
          width: profile.width ?? p.width,
          height: profile.height ?? p.height,
          thickness: profile.thickness ?? p.thickness,
          micronConfig: profile.specifications || p.micronConfig,
        }
        : p
    );

    const updatedPack: SystemPack = {
      ...systemPack,
      profiles: updatedProfiles,
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
    setSystemPack(updatedPack);
    setEditingProfile(null);
    setShowProfileWizard(false);
    setHasUnsavedChanges(true);
  };

  const handleDeleteProfile = () => {
    if (!systemPack || !systemPackId || !deletingProfile) return;

    const updatedProfiles = systemPack.profiles.filter(p => p.id !== deletingProfile.id);
    const updatedPack: SystemPack = {
      ...systemPack,
      profiles: updatedProfiles,
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
    setSystemPack(updatedPack);
    setDeletingProfile(null);
    setShowDeleteConfirm(false);
    setHasUnsavedChanges(true);

    // Remove from tuned profiles if it was tuned
    setTunedProfiles(prev => {
      const next = new Set(prev);
      next.delete(deletingProfile.id);
      return next;
    });
  };

  const handleProfileTuned = (profileId: string) => {
    setTunedProfiles(prev => new Set([...prev, profileId]));

    // Update system pack in localStorage
    if (systemPack) {
      const updatedProfiles = systemPack.profiles.map(p =>
        p.id === profileId ? { ...p, tuningStatus: 'tuned' as const } : p
      );
      const allTuned = updatedProfiles.every(p => p.tuningStatus === 'tuned');
      const updatedPack: SystemPack = {
        ...systemPack,
        profiles: updatedProfiles,
        tuningStatus: allTuned ? 'tuned' : 'in_progress',
      };

      localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
      setSystemPack(updatedPack);

      // Dispatch event for other components
      window.dispatchEvent(new CustomEvent('customProfileAdded', { detail: updatedPack }));
    }
  };

  const handleMarkAllTuned = () => {
    if (!systemPack?.profiles.length) return;

    const updatedProfiles = systemPack.profiles.map(p => ({
      ...p,
      tuningStatus: 'tuned' as const,
    }));

    const updatedPack = {
      ...systemPack,
      profiles: updatedProfiles,
      tuningStatus: 'tuned' as const,
      tunedAt: new Date().toISOString(),
    };

    localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
    localStorage.setItem(`system-pack-${systemPackId}`, JSON.stringify(updatedPack));
    setSystemPack(updatedPack);
    setTunedProfiles(new Set(updatedProfiles.map(p => p.id)));

    window.dispatchEvent(new CustomEvent('customProfileAdded', { detail: updatedPack }));
    window.dispatchEvent(new CustomEvent('systemPackTuned', {
      detail: {
        systemPackId: systemPackId,
        systemPackName: systemPack.name,
        tuned: true
      }
    }));
  };

  const saveProfileNames = async () => {
    if (!systemPack || !systemPackId || !userId) return;
    try {
      const existing = (await loadCustomSystemsFromSupabase(userId)).find(p=>p.meta.id===systemPackId);
      if (!existing) throw new Error('Create an owned workshop copy before changing catalogue profiles.');
      if (systemPack.profiles.some(p=>!p.name.trim())) throw new Error('Profile names cannot be empty.');
      await addCustomSystemAsync({...existing,profiles:systemPack.profiles.map(profile=>{
        const previous=existing.profiles?.find(p=>p.id===profile.id),converted=convertToProfile(profile);
        return {...previous,...converted,costPerMeter:previous?.costPerMeter??converted.costPerMeter,cuttingAllowance:previous?.cuttingAllowance??converted.cuttingAllowance,specifications:{...previous?.specifications,...converted.specifications},calibrations:previous?.calibrations??converted.calibrations};
      })},userId);
      setHasUnsavedChanges(false);window.dispatchEvent(new Event('customProfileAdded'));toast.success('Profile changes saved.');
    } catch(error) { toast.error(error instanceof Error?error.message:'Unable to save profile names.'); }
  };

  const frameDepthMmForTrack = (() => {
    const frame = systemPack?.profiles.find((p) => p.type === 'frame');
    if (typeof frame?.height === 'number' && frame.height > 0) return frame.height;
    if (typeof frame?.width === 'number' && frame.width > 0) return frame.width;
    return 60;
  })();
  const trackLimits = computeSlidingTrackClearanceLimits(frameDepthMmForTrack);

  const syncOpenPoseBindingFromEngineeringPack = (
    engineeringPack: EngineeringSystemPack,
    ownerUserId: string | null = userId,
  ) => {
    const state = useWorkflowStore.getState();
    const project = state.currentProject;
    if (!project?.systemPackId || project.systemPackId !== engineeringPack.meta?.id) return;
    // Only refresh draft/open poses — never mutate a catalog-bound historical revision silently.
    const existingBinding = project.positionMeta?.studioEngineeringBinding;
    if (existingBinding?.packSource === 'catalog') return;
    const next = bindUnitToStudioEngineering(project, engineeringPack, 'custom', {
      synthetic: engineeringPack.studioAssemblyGeometry?.synthetic === true,
      slidingTrackClearanceMm: engineeringPack.studioAssemblyGeometry?.slidingTrackClearanceMm ?? null,
      ownerUserId: ownerUserId ?? null,
    });
    state.setDesignData(next);
  };

  const saveSlidingTrackClearance = async () => {
    if (!systemPack || !systemPackId) return;
    const validated = validateSlidingTrackClearanceMm(trackClearanceDraft, frameDepthMmForTrack);
    if (!validated.ok) {
      const msg = formatSlidingTrackClearanceError(validated);
      setTrackClearanceError(msg);
      toast.error(msg);
      return;
    }
    setTrackClearanceError(null);

    try {
      const { addCustomSystem } = await import('@/lib/fabricator/customSystemStorage');
      let existing = loadCustomSystems().find((p) => p.meta.id === systemPackId);
      if (!existing) {
        // Local workshop draft is allowed without sign-in; Supabase sync still requires userId.
        const fromCatalog =
          SYSTEM_PACKS.find((p) => p.meta?.id === systemPackId) ||
          EGYPTIAN_UPVC_SYSTEMS.find((p) => p.meta?.id === systemPackId);
        if (!fromCatalog) throw new Error('System pack not found for workshop copy.');
        if (userId) {
          await addCustomSystemAsync(fromCatalog as EngineeringSystemPack, userId);
        } else {
          addCustomSystem(fromCatalog as EngineeringSystemPack);
        }
        existing = loadCustomSystems().find((p) => p.meta.id === systemPackId);
      }
      if (!existing) throw new Error('Workshop pack unavailable after copy.');

      const withClearance = applyStudioSlidingTrackClearance(existing, validated.valueMm, {
        synthetic: true,
        frameDepthMm: resolveFrameDepthMmForTrackClearance(existing),
      });

      // FP-STUDIO-003 — versioned immutable revision + live overlay update.
      const committed = await commitWorkshopEngineeringRevision(withClearance, {
        ownerUserId: userId,
        changeNote: `slidingTrackClearanceMm=${validated.valueMm}`,
        source: 'tuning_studio',
        persistRemote: Boolean(userId),
      });

      setSystemPack((prev) =>
        prev
          ? {
              ...prev,
              studioAssemblyGeometry: committed.pack.studioAssemblyGeometry,
            }
          : prev,
      );
      setTrackClearanceDraft(String(validated.valueMm));
      setHasUnsavedChanges(false);
      window.dispatchEvent(new CustomEvent('customProfileAdded', { detail: committed.pack }));
      window.dispatchEvent(
        new CustomEvent('systemPackTuned', {
          detail: {
            systemPackId,
            slidingTrackClearanceMm: validated.valueMm,
            packVersion: committed.history.version,
          },
        }),
      );
      syncOpenPoseBindingFromEngineeringPack(committed.pack, userId);
      toast.success(
        t(
          'studio.sliding_track_clearance_saved',
          'Sliding track clearance saved as workshop revision (design/simulation only — not a manufacturer certificate).',
        ),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save track clearance.');
    }
  };

  const resetSlidingTrackClearanceToDefault = () => {
    setTrackClearanceDraft(String(Number(trackLimits.defaultClearanceMm.toFixed(3))));
    setTrackClearanceError(null);
    setHasUnsavedChanges(true);
  };

  const handleSaveAndReturn = async () => {
    if (!systemPack || !allProfilesTuned) return;

    if (systemPackId?.startsWith('custom-pack-')) {
      try {
        if (!userId) throw new Error('Sign in before saving workshop tuning.');
        const existing = loadCustomSystems().find(pack => pack.meta.id === systemPackId);
        if (!existing) throw new Error('Saved system pack not found.');
        await addCustomSystemAsync({
          ...existing,
          profiles: systemPack.profiles.map(profile => {
            const previous = existing.profiles?.find(p => p.id === profile.id);
            const converted = convertToProfile(profile);
            return { ...previous, ...converted,
              costPerMeter: previous?.costPerMeter ?? converted.costPerMeter,
              cuttingAllowance: previous?.cuttingAllowance ?? converted.cuttingAllowance,
              specifications: { ...previous?.specifications, ...converted.specifications },
              calibrations: previous?.calibrations || converted.calibrations,
            };
          }),
        }, userId);
        setHasUnsavedChanges(false);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Workshop tuning save failed.');
        return;
      }
    }

    // Get return URL
    const returnUrl = sessionStorage.getItem('tuning_return_url');
    if (returnUrl) {
      try {
        const data = JSON.parse(returnUrl);
        sessionStorage.removeItem('tuning_return_url');
        void navigate(data.url, {
          state: {
            systemPackId: systemPackId,
            systemTuned: true,
            systemTunedMessage: `System "${systemPack.name}" has saved tuning. Manufacturing approval is separate.`,
            ...data.params
          }
        });
      } catch {
        void navigate(fabricatorRoutes.studioData(), {
          state: {
            systemPackId: systemPackId,
            systemTuned: true,
            systemTunedMessage: `System "${systemPack.name}" has saved tuning. Manufacturing approval is separate.`,
          }
        });
      }
    } else {
      void navigate(fabricatorRoutes.studioData(), {
        state: {
          systemPackId: systemPackId,
          systemTuned: true,
          systemTunedMessage: `System "${systemPack.name}" has saved tuning. Manufacturing approval is separate.`,
        }
      });
    }
  };

  const handleGoToDesign = () => {
    void navigate(fabricatorRoutes.studioProjects());
  };

  if (!systemPackId) {
    const custom = loadCustomSystems();
    const packs = [
      ...SYSTEM_PACKS.map((p) => ({ id: p.meta.id, name: p.meta.name || p.meta.id })),
      ...custom.map((p) => ({ id: p.meta.id, name: p.meta.name || p.meta.id })),
    ];
    return (
      <div
        className="min-h-screen bg-gradient-to-br from-background via-background to-background p-8 text-white"
        data-testid="tuning-pack-picker"
      >
        <h1 className="text-xl font-semibold text-warning mb-2">Select a system pack to tune</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Operation templates need a pack. Choose one below or open the system library.
        </p>
        <Button
          variant="outline"
          className="mb-6 border-border text-foreground"
          onClick={() => void navigate(fabricatorRoutes.studioData())}
        >
          Open system library
        </Button>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-w-4xl">
          {packs.map((pack) => (
            <li key={pack.id}>
              <button
                type="button"
                className="w-full text-left px-4 py-3 rounded border border-border hover:border-amber-600/50 bg-background/60 truncate"
                onClick={() => {
                  void navigate(`${fabricatorRoutes.studioData('tuning')}?systemPackId=${encodeURIComponent(pack.id)}`);
                }}
              >
                <span className="block text-sm text-warning truncate">{pack.name}</span>
                <span className="block text-[10px] text-muted-foreground font-mono truncate" dir="ltr">
                  {pack.id}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (!systemPack) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-background via-background to-background flex items-center justify-center">
        <div className="text-center text-foreground">
          <p>Loading system pack...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-background">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="bg-gradient-to-br from-background/95 via-card/90 to-background/95 border-border/50 shadow-2xl shadow-amber-500/5">
            <CardHeader className="pb-4">
              <div className="flex items-start justify-between">
                <div className="space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="btn-primary-gradient">
                      <Settings className="h-6 w-6 text-foreground" />
                    </div>
                    <div>
                      <div className="flex items-center gap-3 mb-1">
                        <CardTitle className="text-3xl font-bold bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 bg-clip-text text-transparent">
                          System Pack Tuning Studio
                        </CardTitle>
                        <Badge className="bg-gradient-to-r from-amber-500/20 to-amber-500/20 border-amber-500/40 text-warning px-3 py-1">
                          <Sparkles className="h-3 w-3 mr-1" />
                          PRO
                        </Badge>
                      </div>
                      <CardDescription className="text-base text-foreground max-w-2xl leading-relaxed">
                        Tune and verify all profiles in your system pack. Complete tuning for Frame and Sash to proceed to design.
                      </CardDescription>
                    </div>
                  </div>
                </div>
                <Button
                  variant="outline"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleExit();
                  }}
                  className="btn-secondary"
                  data-testid="system-pack-tuning-back-button"
                  type="button"
                >
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  {hasUnsavedChanges ? 'Exit (Unsaved Changes)' : 'Back to System Packs Gallery'}
                </Button>
              </div>
            </CardHeader>
          </Card>
        </motion.div>

        {/* FP-STUDIO-002R — Sliding track Z clearance (geometric; not cut-length calibration). */}
        {systemPack ? (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
          <Card
            className="bg-card/50 border-border/50"
            data-testid="studio-sliding-track-clearance-card"
            dir="auto"
          >
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">
                {t('studio.sliding_track_clearance_title', 'Sliding track clearance (depth axis)')}
              </CardTitle>
              <CardDescription>
                {t(
                  'studio.sliding_track_clearance_help',
                  'Inward clearance from each face of the frame depth before track rail centers (mm). Affects 3D track Z spacing for sliding layouts. Not a manufacturer-certified physical clearance. Not CuttingCalibration assemblyClearance (cut length).',
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="sliding-track-clearance-mm">
                    {t('studio.sliding_track_clearance_label', 'Track clearance (mm)')}
                  </Label>
                  <Input
                    id="sliding-track-clearance-mm"
                    data-testid="studio-sliding-track-clearance-input"
                    inputMode="decimal"
                    value={trackClearanceDraft}
                    onChange={(e) => {
                      setTrackClearanceDraft(e.target.value);
                      setTrackClearanceError(null);
                      setHasUnsavedChanges(true);
                    }}
                    aria-invalid={Boolean(trackClearanceError)}
                    aria-describedby="sliding-track-clearance-hint"
                  />
                </div>
                <div className="text-sm text-muted-foreground space-y-1" id="sliding-track-clearance-hint">
                  <div>
                    {t('studio.sliding_track_clearance_baseline', 'System default')}:{' '}
                    {trackLimits.defaultClearanceMm.toFixed(2)} mm
                  </div>
                  <div>
                    {t('studio.sliding_track_clearance_range', 'Functional two-track range')}:{' '}
                    {trackLimits.minClearanceMm.toFixed(1)} – {trackLimits.maxFunctionalClearanceMm.toFixed(1)} mm
                    {' '}({t('studio.feasibility_not_certificate', 'feasibility — not a supplier certificate')})
                  </div>
                  <div>
                    {t(
                      'studio.sliding_track_ordering_note',
                      'Ordering limit (coincident rails at Z=0)',
                    )}
                    : {trackLimits.maxOrderingClearanceMm.toFixed(1)} mm —{' '}
                    {t('studio.not_functional_assembly', 'not a valid functional sliding assembly')}
                  </div>
                  <div>
                    {t('studio.frame_depth_datum', 'Frame depth datum')}: {frameDepthMmForTrack} mm
                  </div>
                </div>
              </div>
              {trackClearanceError ? (
                <Alert variant="destructive" data-testid="studio-sliding-track-clearance-error">
                  <AlertDescription>{trackClearanceError}</AlertDescription>
                </Alert>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  data-testid="studio-sliding-track-clearance-save"
                  onClick={() => void saveSlidingTrackClearance()}
                >
                  {t('studio.save_track_clearance', 'Save workshop draft')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="studio-sliding-track-clearance-reset"
                  onClick={resetSlidingTrackClearanceToDefault}
                >
                  {t('studio.reset_track_clearance', 'Reset to system default')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>
        ) : null}

        {/* Prestige Exit Confirmation Dialog */}
        <UnsavedChangesDialog
          open={showExitConfirm}
          onOpenChange={setShowExitConfirm}
          onConfirm={handleConfirmExit}
          onCancel={handleCancelExit}
          context={`System Pack Tuning Studio - ${systemPack?.name || 'Custom System'}`}
          title="Unsaved Changes in System Pack Tuning"
          description="You have unsaved tuning changes that will be lost if you exit."
        />

        {/* Prestige Switch Profile Confirmation Dialog */}
        <UnsavedChangesDialog
          open={showSwitchProfileDialog}
          onOpenChange={setShowSwitchProfileDialog}
          onConfirm={handleConfirmSwitchProfile}
          onCancel={() => {
            setPendingProfile(null);
            setShowSwitchProfileDialog(false);
          }}
          context={`System Pack Tuning Studio - ${systemPack?.name || 'Custom System'}`}
          title="Switch Profile with Unsaved Changes?"
          description="You have unsaved changes in the current profile tuning. Opening a different profile will discard these changes."
        />

        {/* System Pack Overview */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <Card className="bg-card/50 border-border /50 card-dark">
            <CardContent className="pt-6">
              {systemPackId && userId && <PackPatternAdvancedEditor packId={systemPackId} ownerId={userId} />}
              {systemPackId && userId && <WorkshopBOMRulesEditor packId={systemPackId} ownerId={userId} />}
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="typography-h3 text-foreground mb-1">{systemPack.name}</h3>
                  {systemPackId?.startsWith('custom-pack-')&&<Button variant="outline" onClick={()=>void saveProfileNames()}>Save profile changes</Button>}
                  <p className="text-muted-foreground text-sm">{systemPack.manufacturer} • {systemPack.region.toUpperCase()}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge className={allProfilesTuned ? 'bg-green-500/20 text-success border-green-500/40' : 'bg-amber-500/20 text-warning border-amber-500/40'}>
                    {allProfilesTuned ? 'All Tuned' : `${tunedProfiles.size}/${systemPack.profiles.length} Tuned`}
                  </Badge>
                  <Button
                    onClick={(e) => {
                      void (async (e) => {
                        e.preventDefault();
                        e.stopPropagation();

                        try {
                        // Clear editing profile first
                        setEditingProfile(null);

                        // Ensure userId is available before opening wizard
                        if (!userId) {
                          const { data: { session }, error } = await supabase.auth.getSession();
                          if (error) {
                            console.error('Auth error:', error);
                            toast.error('Authentication error. Please log in again.');
                            return;
                          }
                          if (session?.user?.id) {
                            // Set userId and mark that we want to open the wizard
                            setUserId(session.user.id);
                            setPendingWizardOpen(true);
                            // The useEffect will handle opening the wizard once userId is set
                          } else {
                            toast.error('Please log in to add profiles');
                            return;
                          }
                        } else {
                          // userId is available, open wizard immediately
                          setShowProfileWizard(true);
                        }
                      } catch (error) {
                        console.error('Error opening profile wizard:', error);
                        toast.error('Failed to open profile wizard');
                      }
                    })(e);
                    }}
                    size="sm"
                    className="bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 relative z-10"
                    type="button"
                    data-testid="add-profile-button"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Add Profile
                  </Button>
                  <div className="flex gap-2">
                    <Button
                      variant={viewMode === 'cards' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setViewMode('cards')}
                      className={viewMode === 'cards' ? 'bg-amber-600' : ''}
                    >
                      <Layers className="h-4 w-4 mr-2" />
                      Cards
                    </Button>
                    <Button
                      variant={viewMode === 'tabs' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setViewMode('tabs')}
                      className={viewMode === 'tabs' ? 'bg-amber-600' : ''}
                    >
                      <Settings className="h-4 w-4 mr-2" />
                      Tabs
                    </Button>
                  </div>
                </div>
              </div>

              {/* Profile Cards View */}
              {viewMode === 'cards' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                  {systemPack.profiles.map((profile) => {
                    const isTuned = tunedProfiles.has(profile.id);
                    const profileIcon = profile.type === 'frame' ? Layers : BoxSelect;
                    const IconComponent = profileIcon;

                    return (
                      <Card
                        key={profile.id}
                        className={`bg-background/50 border-border/50 hover:border-amber-500/50 transition-colors ${isTuned ? 'ring-2 ring-green-500/30' : ''
                          }`}
                      >
                        <CardHeader>
                          <div className="flex items-start justify-between">
                            <div className="flex items-center gap-3">
                              <div className={`p-2 rounded-lg ${profile.type === 'frame' ? 'bg-blue-500/20' :
                                profile.type === 'sash' ? 'bg-green-500/20' :
                                  'bg-amber-500/20'
                                }`}>
                                <IconComponent className={`h-5 w-5 ${profile.type === 'frame' ? 'text-info' :
                                  profile.type === 'sash' ? 'text-success' :
                                    'text-warning'
                                  }`} />
                              </div>
                              <div>
                                <CardTitle className="text-base text-foreground capitalize">
                                  <Input aria-label={'Profile name '+profile.id} value={profile.name} disabled={!systemPackId?.startsWith('custom-pack-')} onChange={event=>{setSystemPack(previous=>previous?{...previous,profiles:previous.profiles.map(p=>p.id===profile.id?{...p,name:event.target.value}:p)}:previous);setHasUnsavedChanges(true);}} />
                                </CardTitle>
                                <CardDescription className="text-xs text-muted-foreground">
                                  {profile.type} • {profile.material}
                                </CardDescription>
                              </div>
                            </div>
                            {isTuned && (
                              <Badge className="bg-green-500/20 text-success border-green-500/40">
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Tuned
                              </Badge>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <div className="text-xs text-muted-foreground space-y-1">
                            {profile.width && profile.height && (
                              <div>Dimensions: {profile.width} × {profile.height} mm</div>
                            )}
                            {profile.unitWeight && (
                              <div>Weight: {profile.unitWeight} kg/m</div>
                            )}
                            {profile.barLength && (
                              <div>Bar Length: {profile.barLength} mm</div>
                            )}
                          </div>

                          <div className="flex gap-2">
                            <Button
                              onClick={() => handleOpenTuning(profile)}
                              className="flex-1 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700"
                              size="sm"
                              data-testid="open-tuning-studio"
                              aria-label={`Tune profile ${profile.name ?? profile.id}`}
                            >
                              <Wrench className="h-4 w-4 mr-2" />
                              Tune
                            </Button>
                            <Button
                              onClick={() => {
                                setCalibrationProfile(profile);
                                setShowCalibrationDialog(true);
                              }}
                              variant="outline"
                              size="sm"
                              className="btn-primary"
                              title="Calibrate cutting parameters"
                            >
                              <GaugeCircle className="h-4 w-4" />
                            </Button>
                            <Button
                              onClick={() => {
                                setEditingProfile(profile);
                                setShowProfileWizard(true);
                              }}
                              variant="outline"
                              size="sm"
                              className="btn-secondary"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              onClick={() => {
                                setDeletingProfile(profile);
                                setShowDeleteConfirm(true);
                              }}
                              variant="outline"
                              size="sm"
                              className="border-red-600/50 text-destructive hover:bg-red-500/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>

                          {!isTuned && (
                            <Button
                              onClick={() => handleProfileTuned(profile.id)}
                              variant="outline"
                              className="w-full border-green-500/40 text-success hover:bg-green-500/10"
                              size="sm"
                            >
                              <Zap className="h-4 w-4 mr-2" />
                              Mark as Tuned
                            </Button>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}

              {/* Profile Tabs View (Existing) */}
              {viewMode === 'tabs' && (
                <Tabs value={selectedProfileIndex.toString()} onValueChange={(v) => setSelectedProfileIndex(Number(v))}>
                  <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4 gap-2 bg-background/50">
                    {systemPack.profiles.map((profile, index) => (
                      <TabsTrigger
                        key={profile.id}
                        value={index.toString()}
                        className="btn-primary"
                      >
                        <div className="flex items-center gap-2">
                          <span className="capitalize">{profile.type}</span>
                          {tunedProfiles.has(profile.id) && (
                            <CheckCircle2 className="h-4 w-4 text-success" />
                          )}
                        </div>
                      </TabsTrigger>
                    ))}
                  </TabsList>

                  {systemPack.profiles.map((profile, index) => (
                    <TabsContent key={profile.id} value={index.toString()} className="mt-6">
                      <Card className="bg-background/50 border-border/50">
                        <CardHeader>
                          <div className="flex items-center justify-between">
                            <div>
                              <CardTitle className="text-xl text-foreground capitalize">
                                {profile.type} Profile: {profile.name}
                              </CardTitle>
                              <CardDescription className="text-muted-foreground mt-1">
                                {profile.material} • {profile.unitWeight ? `${profile.unitWeight} kg/m` : 'Weight not set'}
                                {profile.width && profile.height && ` • ${profile.width} × ${profile.height} mm`}
                              </CardDescription>
                            </div>
                            {tunedProfiles.has(profile.id) ? (
                              <Badge className="bg-green-500/20 text-success border-green-500/40">
                                <CheckCircle2 className="h-4 w-4 mr-1" />
                                Tuned
                              </Badge>
                            ) : (
                              <Badge className="btn-primary">
                                Needs Tuning
                              </Badge>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-4">
                            <Alert className="bg-blue-500/10 border-blue-500/30">
                              <Gauge className="h-4 w-4 text-info" />
                              <AlertDescription className="text-info">
                                Configure cutting rules, machining zones, and calibration for this profile.
                                Mark as "Tuned" when ready.
                              </AlertDescription>
                            </Alert>

                            {/* Profile Tuning Interface */}
                            <div className="space-y-4">
                              <div className="border border-border/50 rounded-lg p-4 bg-card /30 card-dark">
                                <p className="text-sm text-muted-foreground mb-4">
                                  Configure cutting rules, machining zones, and calibration for this profile:
                                </p>
                                <ul className="text-sm text-foreground space-y-2 mb-4">
                                  <li className="flex items-center gap-2">
                                    <span className="text-warning">•</span>
                                    <span>Cutting rules (kerf: {profile.micronConfig?.sawKerf || 4.5}mm, bar length: {profile.barLength || 6500}mm)</span>
                                  </li>
                                  <li className="flex items-center gap-2">
                                    <span className="text-warning">•</span>
                                    <span>Machining zones (slots, holes, milling operations)</span>
                                  </li>
                                  <li className="flex items-center gap-2">
                                    <span className="text-warning">•</span>
                                    <span>Calibration data (cut tolerances, assembly tolerances)</span>
                                  </li>
                                </ul>

                                <div className="flex gap-2">
                                  <Button
                                    onClick={() => handleOpenTuning(profile)}
                                    className="flex-1 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700"
                                    data-testid="open-tuning-studio"
                                    aria-label={`Open Tuning Studio for ${profile.name ?? profile.id}`}
                                  >
                                    <Wrench className="h-4 w-4 mr-2" />
                                    Open Tuning Studio
                                  </Button>
                                  <Button
                                    onClick={() => handleProfileTuned(profile.id)}
                                    disabled={tunedProfiles.has(profile.id)}
                                    variant="outline"
                                    className="border-green-500/40 text-success hover:bg-green-500/10"
                                  >
                                    {tunedProfiles.has(profile.id) ? (
                                      <>
                                        <CheckCircle2 className="h-4 w-4 mr-2" />
                                        Tuned
                                      </>
                                    ) : (
                                      <>
                                        <Zap className="h-4 w-4 mr-2" />
                                        Mark as Tuned
                                      </>
                                    )}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </TabsContent>
                  ))}
                </Tabs>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Actions */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="flex items-center justify-between pt-4 border-t border-border/50"
        >
          <div className="flex-1">
            {allProfilesTuned ? (
              <Alert className="bg-green-500/10 border-green-500/30">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <AlertDescription className="text-success">
                  All profiles tuned. Manufacturing still requires approved rules and a qualified BOM.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert className="btn-primary">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <AlertDescription className="text-warning">
                  {systemPack.profiles.length === 0 ? 'Add and tune the required profiles before continuing.' : `Tune all profiles (${tunedProfiles.size}/${systemPack.profiles.length} complete) before proceeding to design.`}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={handleMarkAllTuned}
              disabled={allProfilesTuned || systemPack.profiles.length === 0}
              className="btn-secondary"
            >
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Mark All as Tuned
            </Button>
            <Button
              onClick={() => void handleSaveAndReturn()}
              disabled={!allProfilesTuned}
              size="lg"
              className="h-12 px-8 text-base bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-semibold shadow-lg shadow-green-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="h-5 w-5 mr-2" />
              Save & Return to Workflow
              <ArrowRight className="h-5 w-5 ml-2" />
            </Button>
            <Button
              onClick={handleGoToDesign}
              disabled={!allProfilesTuned}
              variant="outline"
              size="lg"
              className="btn-secondary"
            >
              Start New Measurement
              <ArrowRight className="h-5 w-5 ml-2" />
            </Button>
          </div>
        </motion.div>
      </div>

      {/* Profile Tuning Studio Overlay */}
      {tuningProfile && userId && (
        <ProfileTuningStudio
          profile={tuningProfile}
          userId={userId}
          onClose={() => void handleTuningClose()}
          onProfileUpdated={() => {
            void (async () => {
            // When profile is updated in tuning studio, fetch updated data from database
            if (systemPack && tuningProfile && userId) {
              try {
                // The tuningProfile.id may have been updated to a UUID in ProfileTuningStudio
                const profileIdToFetch = tuningProfile.id;
                console.log('🔄 Fetching updated profile data for ID:', profileIdToFetch);

                // Fetch the updated profile from database
                const { data, error } = await supabase
                  .from('fabricator_profiles')
                  .select('*')
                  .eq('id', profileIdToFetch)
                  .eq('user_id', userId)
                  .single();

                // Type definition for profile data from database
                type ProfileData = {
                  id: string;
                  name: string;
                  width?: number;
                  height?: number;
                  thickness?: number;
                  specifications?: any;
                } | null;

                let updatedProfileData: ProfileData = data;

                if (error) {
                  console.error('❌ Error fetching updated profile:', error, { profileId: profileIdToFetch, tuningProfileId: tuningProfile.id });
                  // If the profile ID changed, try to find it by name
                  if (error.code === 'PGRST116') { // Not found
                    console.log('🔍 Profile not found by ID, trying to find by name...');
                    const { data: profilesByName, error: nameError } = await supabase
                      .from('fabricator_profiles')
                      .select('*')
                      .eq('name', tuningProfile.name)
                      .eq('user_id', userId)
                      .order('created_at', { ascending: false })
                      .limit(1);

                    if (nameError) {
                      console.error('❌ Error fetching by name:', nameError);
                      return;
                    }

                    if (profilesByName && profilesByName.length > 0 && profilesByName[0] && profilesByName[0].id) {
                      updatedProfileData = profilesByName[0];
                      console.log('✅ Found profile by name:', (updatedProfileData as any).id);
                    } else {
                      console.error('❌ Profile not found by name either');
                      return;
                    }
                  } else {
                    return;
                  }
                }

                // Ensure we have valid profile data before updating
                if (!updatedProfileData) {
                  console.error('❌ No profile data available to update system pack');
                  return;
                }

                // Type assertion: we've confirmed updatedProfileData is not null
                const profileData = updatedProfileData as any;

                // Update the system pack with the fresh database data
                // Note: The profile ID may have changed from a static ID (like "KATRA-S120-FRAME") to a UUID
                const updatedProfiles = systemPack.profiles.map(p => {
                  // Match by the original tuningProfile ID or by name if ID changed
                  if (p.id === tuningProfile.id || (p.name === tuningProfile.name && p.id !== profileData?.id)) {
                    console.log('🔄 Updating system pack profile:', { oldId: p.id, newId: profileData?.id, name: p.name });
                    return {
                      ...p,
                      // Update the ID to the database UUID
                      id: profileData?.id || p.id,
                      // Update basic properties
                      width: profileData.width ?? p.width,
                      height: profileData.height ?? p.height,
                      thickness: profileData.thickness ?? p.thickness,
                      // Update specifications
                      specifications: profileData.specifications ?? p.specifications,
                      // Update tuning status from specs
                      tuningStatus: (profileData.specifications)?.tuningStatus ?? p.tuningStatus,
                    };
                  }
                  return p;
                });

                const updatedPack = {
                  ...systemPack,
                  profiles: updatedProfiles,
                };

                // Save to localStorage and update state
                localStorage.setItem(`custom-profile-${systemPackId}`, JSON.stringify(updatedPack));
                setSystemPack(updatedPack);

                // Update tuned profiles set
                const tuned = new Set<string>();
                updatedPack.profiles?.forEach((p: SystemPackProfile) => {
                  if (p.tuningStatus === 'tuned') {
                    tuned.add(p.id);
                  }
                });
                setTunedProfiles(tuned);

                console.log('✅ System pack updated with database changes');
              } catch (err) {
                console.error('Error updating system pack after profile save:', err);
              }
            }
            })();
          }}
        />
      )}

      {/* Profile Definition Wizard */}
      {userId && (
        <ProfileDefinitionWizard
          open={showProfileWizard}
          onOpenChange={(open) => {
            setShowProfileWizard(open);
            if (!open) {
              setEditingProfile(null);
            }
          }}
          userId={userId}
          initialData={editingProfile ? {
            profileCode: editingProfile.name,
            systemName: systemPack?.name,
            width: editingProfile.width,
            height: editingProfile.height,
            materialThickness: editingProfile.thickness,
            weightPerMeter: editingProfile.unitWeight,
            role: editingProfile.type === 'bead' ? 'glazing_bead' : editingProfile.type,
            material: editingProfile.material as 'aluminum' | 'upvc' | 'wood',
          } : {
            systemName: systemPack?.name,
            role: 'frame',
            material: 'aluminum',
          }}
          onProfileCreated={(profile) => {
            if (editingProfile) {
              handleEditProfile(profile);
            } else {
              handleAddProfile(profile);
            }
          }}
        />
      )}

      {/* Delete Profile Confirmation Dialog */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent className="bg-background border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete Profile</AlertDialogTitle>
            <AlertDialogDescription className="text-foreground">
              Are you sure you want to delete the profile "{deletingProfile?.name}"? This action cannot be undone and will remove all tuning data associated with this profile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="btn-secondary">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteProfile}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Delete Profile
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Calibration Wizard Dialog */}
      {calibrationProfile && systemPack && (
        <AlertDialog open={showCalibrationDialog} onOpenChange={setShowCalibrationDialog}>
          <AlertDialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-background border-border">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-foreground">
                Calibration: {calibrationProfile.name}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-foreground">
                Configure cutting parameters for this profile. Changes will apply immediately to all windows using this profile.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="mt-4">
              <CalibrationWizard
                profile={convertToProfile(calibrationProfile)}
                systemPackId={systemPack.id}
                userId={userId || undefined}
                onCalibrationComplete={(calibration) => {
                  void (async (calibration) => {
                  // Update profile immediately with calibration data
                  try {
                    // Update the profile in the system pack
                    const updatedProfiles = systemPack.profiles.map(p =>
                      p.id === calibrationProfile.id
                        ? {
                          ...p,
                          specifications: {
                            ...p.specifications,
                            calibration: calibration,
                            lastCalibrated: new Date().toISOString(),
                          }
                        }
                        : p
                    );

                    const updatedPack = {
                      ...systemPack,
                      profiles: updatedProfiles,
                    };

                    setSystemPack(updatedPack);

                    // Save to localStorage
                    localStorage.setItem(`custom-profile-${systemPack.id}`, JSON.stringify(updatedPack));

                    // Update Supabase if profile exists there
                    if (userId) {
                      const profileToUpdate = convertToProfile(calibrationProfile);
                      const { error } = await (supabase as any)
                        .from('fabricator_profiles')
                        .update({
                          specifications: {
                            ...(profileToUpdate.specifications || {}),
                            calibration: calibration,
                            lastCalibrated: new Date().toISOString(),
                          }
                        })
                        .eq('id', calibrationProfile.id);

                      if (error) {
                        console.error('Error updating profile calibration:', error);
                      }
                    }

                    toast.success('Calibration saved and applied immediately');
                    setShowCalibrationDialog(false);
                    setCalibrationProfile(null);
                  } catch (error) {
                    console.error('Error saving calibration:', error);
                    toast.error('Failed to save calibration');
                  }
                })(calibration);
                }}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel className="btn-secondary">
                Close
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
};

