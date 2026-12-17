import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { QrCodeIcon, CheckCircle2, ChevronRight, Camera, Upload, Copy, Check } from "lucide-react";
import { LazyAnimatePresence, LazyMotion, LazyMotionDiv } from '@/utils/lazyMotion';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { withErrorBoundary } from "@/hocs/withErrorBoundary";
import { EnhancedOperatorTrainingDialog } from './EnhancedOperatorTrainingDialog';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { useClipboard } from '@/hooks/useClipboard';
import { useYilmazMachines } from '@/hooks/useYilmazMachines';
import { isWithinStandardWarranty } from '@/lib/machines/registrationWarranty';

interface MachineData {
  serialNumber: string;
  model: string;
  installationDate: string;
  warrantyValid: boolean;
  digitalTwinId?: string;
  photos?: string[];
}

interface WarrantyExtension {
  months: number;
  price: number;
  egyptOnly: boolean;
  features: string[];
}

export const MachineRegistrationEnhanced = withErrorBoundary(() => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const twinClipboard = useClipboard({ label: 'digital twin code' });
  const [machine, setMachine] = useState<MachineData>({
    serialNumber: "",
    model: "",
    installationDate: "",
    warrantyValid: false,
    photos: [],
  });
  const [qrScanning, setQrScanning] = useState(false);
  const [step, setStep] = useState<"scan" | "details" | "confirm">("scan");
  const [isProcessing, setIsProcessing] = useState(false);
  const [showTrainingDialog, setShowTrainingDialog] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  /** Stable across concurrent retries of the same registration attempt. */
  const idempotencyKeyRef = useRef<string | null>(null);
  const [modelQuery, setModelQuery] = useState('');
  const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null);
  const { data: catalogMachines = [] } = useYilmazMachines();
  const catalogMatches = catalogMachines
    .filter((item) => item.name.toLowerCase().includes(modelQuery.trim().toLowerCase()))
    .slice(0, 8);
  const warrantyActive = isWithinStandardWarranty(machine.installationDate);

  const warrantyExtensions: WarrantyExtension[] = [
    { months: 12, price: 15000, egyptOnly: true, features: ["Basic coverage", "Parts replacement", "Technical support"] },
    { months: 24, price: 25000, egyptOnly: true, features: ["Extended coverage", "Priority support", "Annual inspection"] },
    { months: 36, price: 35000, egyptOnly: false, features: ["Full coverage", "24/7 support", "Predictive maintenance", "Training included"] }
  ];

  const handleScanQR = () => {
    setQrScanning(true);
    setTimeout(() => {
      const serialNumber = "YM-5K-238492";
      setMachine((current) => ({ ...current, serialNumber, model: selectedCatalogId ? current.model : '' }));
      setQrScanning(false);
      toast.success("Serial captured", { description: `${serialNumber}. Choose the model from the product catalog.` });
    }, 1500);
  };

  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) {
      const fileArr = Array.from(files);
      const previews = fileArr.map(file => URL.createObjectURL(file));
      setRawFiles(prev => [...prev, ...fileArr]);
      setMachine({ ...machine, photos: [...(machine.photos || []), ...previews] });
    }
  };

  const checkWarranty = () => {
    if (!machine.installationDate) {
      toast.error("Missing installation date", { description: "Choose the installation date before checking warranty." });
      return;
    }
    const active = isWithinStandardWarranty(machine.installationDate);
    setMachine((current) => ({ ...current, warrantyValid: active }));
    if (active) {
      toast.success("Warranty active", { description: "Installation is within the past year." });
    } else {
      toast.error("Warranty not active", { description: "Standard warranty covers installation dates within the past year only." });
    }
  };

  const generateDigitalTwin = () => {
    if (!machine.installationDate) {
      toast.error("Missing Information", { description: "Please select an installation date to continue." });
      return;
    }
    setIsProcessing(true);
    setTimeout(() => {
      setMachine({ ...machine, digitalTwinId: `DT-${Math.random().toString(36).substring(2, 10).toUpperCase()}` });
      setStep("confirm");
      setIsProcessing(false);
      toast.success("Machine profile created", { description: "Your machine registration record is ready for review" });
    }, 2000);
  };

  const completeRegistration = async () => {
    if (!user) {
      toast.error('Not signed in', { description: 'Please log in again to register the machine.' });
      return;
    }
    if (savingRef.current) return;

    try {
      savingRef.current = true;
      setIsSaving(true);
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current =
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `reg-${user.id}-${Date.now()}`;
      }
      const derivedName = machine.model || `Machine ${machine.serialNumber || ''}`.trim();

      const missingSerial = !machine.serialNumber?.trim();
      if (missingSerial && rawFiles.length === 0) {
        toast.error('Plate-area photo required', {
          description: 'When the manufacturer serial is missing, a plate-area photo must be uploaded and saved before registration can complete.',
        });
        return;
      }

      // Persist photo evidence before registration. Upload failure keeps the draft recoverable.
      let uploadedUrls: string[] = [];
      if (rawFiles.length) {
        const uploads = await Promise.allSettled(
          rawFiles.map(f => api.uploadMachinePhoto(f, user.id, machine.serialNumber || 'unassigned'))
        );
        uploadedUrls = uploads
          .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
          .map(r => r.value);
        const failed = uploads.filter(r => r.status === 'rejected').length;
        if (failed || (missingSerial && uploadedUrls.length === 0)) {
          toast.error('Photo upload failed', {
            description: missingSerial
              ? 'Plate-area evidence could not be saved. Your draft is preserved — fix the upload and try again. Registration did not run.'
              : `${failed} photo(s) could not be saved. Your draft is preserved.`,
          });
          return;
        }
        if (failed) {
          toast.warning('Some photos failed to upload', { description: `${failed} photo(s) could not be saved.` });
        }
      }

      // Optimistic cache update: build new machine object
      const optimisticMachine = {
        id: `temp-${Date.now()}`,
        created_at: new Date().toISOString(),
        name: derivedName,
        model: machine.model || 'Unknown Model',
        serial_number: machine.serialNumber,
        owner_id: user.id,
        installation_date: machine.installationDate || null,
        warranty_valid: isWithinStandardWarranty(machine.installationDate),
        photo_urls: uploadedUrls.length ? uploadedUrls : null
      };

      const cacheKey = ['machines', user.id];
      const previous = queryClient.getQueryData(cacheKey);
      queryClient.setQueryData(cacheKey, (old: unknown[] | undefined) => [optimisticMachine, ...(old || [])]);

      let saved: Record<string, unknown>;
      try {
        saved = await api.registerMachine({
          name: derivedName,
          model: machine.model || 'Unknown Model',
          serial_number: machine.serialNumber || null,
          owner_id: user.id,
          installation_date: machine.installationDate || null,
          warranty_valid: isWithinStandardWarranty(machine.installationDate),
          photo_urls: uploadedUrls.length ? uploadedUrls : null,
          catalog_model_id: selectedCatalogId,
          catalog_link_status: selectedCatalogId ? 'linked' : 'uncatalogued',
          catalog_uncertain: false,
          idempotency_key: idempotencyKeyRef.current,
          missing_serial_reason: missingSerial ? 'plate_missing_or_illegible' : null,
        }) as Record<string, unknown>;
        // Replace optimistic entry
        queryClient.setQueryData(cacheKey, (current: unknown) => {
          const list = Array.isArray(current) ? current as Record<string, unknown>[] : [];
          if (!list.length) return [saved];
          return list.map(m => (m as { id?: string }).id === optimisticMachine.id ? saved : m);
        });
        // Force background fetch to ensure canonical state even if portal not open yet
        try {
          const fresh = await api.fetchUserMachines(user.id);
          if (Array.isArray(fresh)) {
            queryClient.setQueryData(cacheKey, fresh);
          }
        } catch (bgErr) {
          console.warn('[MachineRegistration] background fetch failed', bgErr);
          // silent fail; optimistic data remains
        }
      } catch (persistErr) {
        // Rollback optimistic item — keep local draft (form + rawFiles) for recovery
        queryClient.setQueryData(cacheKey, previous);
        throw persistErr;
      }
      const reg = saved as {
        _registration?: { provisional_asset_ref?: string | null; identity_confidence?: string };
        provisional_asset_ref?: string | null;
        identity_confidence?: string;
        serial_number?: string | null;
      };
      const alm = reg._registration?.provisional_asset_ref || reg.provisional_asset_ref;
      const provisional = (reg._registration?.identity_confidence || reg.identity_confidence) === 'provisional'
        || (missingSerial && Boolean(alm));
      toast.success('Registration Complete', {
        description: provisional
          ? `Provisional record created. Internal reference ${alm || '(assigned)'} is not a manufacturer serial.`
          : 'Machine successfully registered and synced.',
      });
      setStep("scan");
      setMachine({ serialNumber: "", model: "", installationDate: "", warrantyValid: false, photos: [] });
      setModelQuery('');
      setSelectedCatalogId(null);
      setRawFiles([]);
      idempotencyKeyRef.current = null;
    } catch (err) {
      const message = (err as { message?: string }).message || 'Failed to save machine to backend';
      // Never surface cross-account ownership hints from legacy paths.
      const safe = /already registered|another (customer|account|owner)|owned by/i.test(message)
        ? 'Registration could not be completed. Please try again or contact support.'
        : /plate_area_photo_evidence_required/i.test(message)
          ? 'Plate-area photo evidence must be uploaded and saved before missing-serial registration can complete.'
          : message;
      toast.error('Save Failed', { description: safe });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

   return (
    <div className="max-w-4xl mx-auto">
      <LazyAnimatePresence mode="wait">
        {step === "scan" && (
          <LazyMotionDiv key="scan" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="space-y-6">
            <Card className="bg-card/50 border-border/20">
              <CardHeader>
                <CardTitle className="text-2xl font-bold">Register New Machine</CardTitle>
                <p className="text-muted-foreground">Scan the QR code or enter details manually</p>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <LazyMotionDiv className="space-y-4" whileHover={{ scale: 1.02 }} transition={{ type: "spring", stiffness: 300 }}>
                    <div className="h-64 bg-gradient-to-br from-background to-almona-darker rounded-lg flex flex-col items-center justify-center border border-border/20">
                      {qrScanning ? (
                        <LazyMotionDiv animate={{ rotate: 360 }} transition={{ duration: 2, repeat: Infinity, ease: "linear" }}>
                          <QrCodeIcon className="w-16 h-16 text-amber-500" />
                        </LazyMotionDiv>
                      ) : (
                        <Camera className="w-16 h-16 text-muted-foreground mb-2" />
                      )}
                      <p className="text-muted-foreground text-center">{qrScanning ? "Scanning QR code..." : "Point camera at machine QR code"}</p>
                    </div>
                    <Button className="w-full bg-gradient-to-r from-amber-500 to-red-500" onClick={handleScanQR} disabled={qrScanning}>
                      {qrScanning ? "Scanning..." : "Scan QR Code"}
                    </Button>
                  </LazyMotionDiv>

                  <div className="space-y-4">
                    <div>
                      <Label htmlFor="serialNumber" className="typography-label">Serial Number</Label>
                      <Input id="serialNumber" placeholder="Enter machine serial number" value={machine.serialNumber} onChange={(e) => setMachine({ ...machine, serialNumber: e.target.value })} className="bg-card/50 border-border/20" />
                    </div>
                    <div className="relative">
                      <Label htmlFor="model" className="typography-label">Model</Label>
                      <Input
                        id="model"
                        placeholder="Select a catalog model"
                        value={modelQuery}
                        autoComplete="off"
                        onChange={(e) => {
                          setModelQuery(e.target.value);
                          setSelectedCatalogId(null);
                          setMachine((current) => ({ ...current, model: '' }));
                        }}
                        className="bg-card/50 border-border/20"
                      />
                      {modelQuery.trim() && !selectedCatalogId && (
                        <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-md border border-border/20 bg-card shadow-lg">
                          {catalogMatches.length === 0 ? (
                            <li className="px-3 py-2 text-sm text-muted-foreground">No catalog model matches.</li>
                          ) : catalogMatches.map((item) => (
                            <li key={item.id}>
                              <button
                                type="button"
                                className="w-full px-3 py-2 text-left text-sm hover:bg-almona-light/10"
                                onClick={() => {
                                  setSelectedCatalogId(item.id);
                                  setModelQuery(item.name);
                                  setMachine((current) => ({ ...current, model: item.name }));
                                }}
                              >
                                {item.name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        Prefer a catalog model. Uncatalogued text is allowed and marked uncertain.
                      </p>
                      {modelQuery.trim() && !selectedCatalogId && (
                        <Button
                          type="button"
                          variant="outline"
                          className="mt-2 w-full"
                          onClick={() => {
                            setSelectedCatalogId(null);
                            setMachine((current) => ({ ...current, model: modelQuery.trim() }));
                          }}
                        >
                          Use uncatalogued model “{modelQuery.trim()}”
                        </Button>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="photos" className="typography-label">
                        {machine.serialNumber?.trim() ? 'Upload Photos' : 'Plate-area photo (required)'}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input id="photos" type="file" multiple accept="image/*" onChange={handleFileUpload} className="hidden" />
                        <Button onClick={() => document.getElementById('photos')?.click()} className="w-full border border-border">
                          <Upload className="mr-2 h-4 w-4" />
                          Upload Photos
                        </Button>
                      </div>
                      {machine.photos && machine.photos.length > 0 && (
                        <div className="mt-2 text-sm text-muted-foreground">{machine.photos.length} photo(s) selected — must save successfully on submit</div>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Serial may be left blank when the plate is missing or illegible (provisional ALM internal ref). Missing-serial registration requires a successfully saved plate-area photo; the ALM reference is not a manufacturer serial.
                    </p>
                    <Button
                      className="w-full"
                      onClick={() => {
                        if (!machine.serialNumber?.trim() && rawFiles.length === 0) {
                          toast.error('Plate-area photo required', {
                            description: 'Select at least one plate-area photo before continuing without a serial.',
                          });
                          return;
                        }
                        setStep("details");
                      }}
                      disabled={!machine.model}
                    >
                      Continue <ChevronRight className="ml-2 h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </LazyMotionDiv>
        )}

        {step === "details" && (
          <LazyMotionDiv key="details" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
            <Card className="bg-card/50 border-border/20">
              <CardHeader>
                <CardTitle className="text-2xl font-bold">Machine Details</CardTitle>
                <p className="text-muted-foreground">Complete your machine registration</p>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <Label htmlFor="serialNumber" className="typography-label">Manufacturer serial (read-only)</Label>
                    <Input
                      id="serialNumber"
                      value={machine.serialNumber || '(none — provisional registration)'}
                      readOnly
                      className="bg-card/30 border-border/20"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Identity fields cannot be edited after save in PR1. Catalog: {selectedCatalogId ? 'linked' : 'uncatalogued'}.
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="model" className="typography-label">Model (read-only)</Label>
                    <Input id="model" value={machine.model} readOnly className="bg-card/30 border-border/20" />
                  </div>
                  <div>
                    <Label htmlFor="installationDate" className="typography-label">Installation Date</Label>
                    <Input id="installationDate" type="date" value={machine.installationDate} onChange={(e) => {
                      const installationDate = e.target.value;
                      setMachine((current) => ({
                        ...current,
                        installationDate,
                        warrantyValid: isWithinStandardWarranty(installationDate),
                      }));
                    }} className="bg-card/50 border-border/20" />
                  </div>
                  <div>
                    <Label>Warranty Status</Label>
                    <div className="flex items-center gap-2">
                      <Button onClick={checkWarranty} disabled={!machine.installationDate} className="flex-1 border border-border">
                        Check Warranty
                      </Button>
                      {warrantyActive ? (
                        <Badge className="flex items-center gap-1 bg-green-500/20 text-success"><CheckCircle2 className="h-4 w-4" /> Active</Badge>
                      ) : (
                        <Badge className="flex items-center gap-1 bg-red-500/20 text-destructive">{machine.installationDate ? 'Expired' : 'Not Verified'}</Badge>
                      )}
                    </div>
                  </div>
                </div>

                <LazyMotionDiv className="mt-6" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
                  <h3 className="typography-h3 mb-4">Warranty Extension Options</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {warrantyExtensions.map((option, index) => (
                      <LazyMotionDiv key={option.months} className="border border-border/20 rounded-lg p-4 hover:border-amber-500/50 transition-colors" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.1 }} whileHover={{ scale: 1.02 }}>
                        <h4 className="typography-h4">{option.months} Months</h4>
                        <p className="text-2xl font-bold text-amber-500">{option.price} EGP</p>
                        {option.egyptOnly && <Badge className="mb-2 bg-blue-500/20 text-info">Egypt Only</Badge>}
                        <ul className="text-sm text-muted-foreground space-y-1 mt-2">
                          {option.features.map((feature, i) => (
                            <li key={i} className="flex items-start">
                              <CheckCircle2 className="h-3 w-3  mr-1 mt-0.5 status-valid" />
                              {feature}
                            </li>
                          ))}
                        </ul>
                        <Button className="w-full mt-3 border border-border" size="sm">Add to Contract</Button>
                      </LazyMotionDiv>
                    ))}
                  </div>
                </LazyMotionDiv>

                <div className="flex justify-between mt-6">
                  <Button onClick={() => setStep("scan")} className="border border-border">Back</Button>
                  <Button onClick={generateDigitalTwin} disabled={!machine.installationDate || isProcessing} className="bg-gradient-to-r from-amber-500 to-red-500">
                    {isProcessing ? "Processing..." : "Create machine profile"}
                    <ChevronRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </LazyMotionDiv>
        )}

        {step === "confirm" && (
          <LazyMotionDiv key="confirm" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="space-y-6">
            <Card className="bg-card/50 border-border/20">
              <CardHeader>
                <CardTitle className="text-2xl font-bold">Registration Complete</CardTitle>
                <p className="text-muted-foreground">Your machine is now registered in our system</p>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-background/50 border-border/20">
                    <CardHeader><CardTitle className="text-lg">Machine Information</CardTitle></CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        <div><p className="text-sm text-muted-foreground">Serial Number</p><p className="font-mono text-amber-500">{machine.serialNumber}</p></div>
                        <div><p className="text-sm text-muted-foreground">Model</p><p className="font-bold">{machine.model}</p></div>
                        <div><p className="text-sm text-muted-foreground">Installation Date</p><p>{machine.installationDate ? new Date(machine.installationDate).toLocaleDateString() : 'N/A'}</p></div>
                        {machine.digitalTwinId && (
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-sm text-muted-foreground">Machine profile ID</p>
                              <p className="font-mono  status-valid">{machine.digitalTwinId}</p>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0"
                              onClick={() => void twinClipboard.copyToClipboard(machine.digitalTwinId!, 'digital twin code')}
                            >
                              {twinClipboard.copiedText === machine.digitalTwinId ? (
                                <Check className="h-4 w-4  status-valid" />
                              ) : (
                                <Copy className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-background/50 border-border/20">
                    <CardHeader><CardTitle className="text-lg">Next Steps</CardTitle></CardHeader>
                    <CardContent>
                      <ul className="space-y-3">
                        <LazyMotion component="li" className="flex items-start" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }}>
                          <CheckCircle2 className="h-5 w-5  mr-2 mt-0.5 status-valid" />
                          <div><p className="font-medium">Machine Registered</p><p className="text-sm text-muted-foreground">Added to your fleet</p></div>
                        </LazyMotion>
                        <LazyMotion component="li" className="flex items-start" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }}>
                          <CheckCircle2 className="h-5 w-5  mr-2 mt-0.5 status-valid" />
                          <div><p className="font-medium">Machine profile created</p><p className="text-sm text-muted-foreground">Registration record ready</p></div>
                        </LazyMotion>
                        <LazyMotion component="li" className="flex items-start" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 }}>
                          <CheckCircle2 className="h-5 w-5  mr-2 mt-0.5 status-valid" />
                          <div>
                            <p className="font-medium">{warrantyActive ? 'Warranty Active' : 'Warranty Not Active'}</p>
                            <p className="text-sm text-muted-foreground">{warrantyActive ? 'Installation is within the past year' : 'Installation is outside the one-year warranty window'}</p>
                          </div>
                        </LazyMotion>
                      </ul>
                    </CardContent>
                  </Card>
                </div>

                <div className="flex gap-4 mt-6">
                  <Button className="flex-1 border border-border" onClick={() => window.open('/shop?tab=reports', '_blank')}>
                    Generate Report
                  </Button>
                  <Button className="flex-1 bg-gradient-to-r from-green-500 to-blue-500" onClick={() => void completeRegistration()} disabled={isSaving}>
                    {isSaving ? 'Saving...' : 'Complete Registration'}
                  </Button>
                  <Button className="flex-1 border border-border" onClick={() => setShowTrainingDialog(true)}>
                    Operator Training
                  </Button>
                </div>
              </CardContent>
            </Card>
          </LazyMotionDiv>
        )}
      </LazyAnimatePresence>
      <EnhancedOperatorTrainingDialog open={showTrainingDialog} onOpenChange={setShowTrainingDialog} />
    </div>
  );
});
