// Enhanced offline synchronization with push notifications
// Handles offline ticket storage and synchronization when connection is restored

import React from 'react';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

export interface OfflineTicket {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: 'emergency' | 'maintenance' | 'parts' | 'support';
  priority: 'low' | 'medium' | 'high' | 'critical';
  machine_id?: string;
  location?: {
    latitude: number;
    longitude: number;
    address?: string;
  };
  images?: File[];
  audio_notes?: File[];
  offline_timestamp: string;
  status: 'open';
  source: 'mobile';
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, unknown>;
}

class OfflineSyncService {
  private readonly LEGACY_STORAGE_KEY = 'offline_tickets';
  private readonly QUARANTINE_KEY = 'offline_tickets_quarantine';
  private readonly SYNC_INTERVAL = 30000; // 30 seconds
  private syncInterval: number | null = null;
  private isOnline = navigator.onLine;
  private registration: ServiceWorkerRegistration | null = null;
  private currentUid: string | null = null;

  constructor() {
    this.migrateLegacy();
    this.initializeService();
    this.setupEventListeners();
    void this.refreshCurrentUser();
  }

  private storageKeyFor(userId: string): string {
    return `offline_tickets:${userId}`;
  }

  private read(key: string): OfflineTicket[] {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as OfflineTicket[]) : [];
    } catch {
      return [];
    }
  }

  private write(key: string, list: OfflineTicket[]): void {
    localStorage.setItem(key, JSON.stringify(list));
  }

  private async refreshCurrentUser(): Promise<void> {
    try {
      const { data } = await supabase.auth.getUser();
      this.currentUid = data.user?.id ?? null;
    } catch {
      this.currentUid = null;
    }
  }

  private async currentUserId(): Promise<string | null> {
    await this.refreshCurrentUser();
    return this.currentUid;
  }

  // One-time migration of the legacy global queue: attribute each entry by its
  // STORED user_id (provable ownership), never by the currently signed-in user.
  // Entries without a provable user_id are quarantined, not replayed.
  private migrateLegacy(): void {
    try {
      const legacy = this.read(this.LEGACY_STORAGE_KEY);
      if (legacy.length === 0) return;
      const quarantine: OfflineTicket[] = [];
      const byUser = new Map<string, OfflineTicket[]>();
      for (const e of legacy) {
        if (e && e.user_id) {
          const list = byUser.get(e.user_id) ?? [];
          list.push(e);
          byUser.set(e.user_id, list);
        } else {
          quarantine.push(e);
        }
      }
      for (const [uid, list] of byUser) {
        this.write(this.storageKeyFor(uid), [...this.read(this.storageKeyFor(uid)), ...list]);
      }
      if (quarantine.length) {
        this.write(this.QUARANTINE_KEY, [...this.read(this.QUARANTINE_KEY), ...quarantine]);
      }
      localStorage.removeItem(this.LEGACY_STORAGE_KEY);
    } catch {
      // best-effort migration; never destroy pending service evidence
    }
  }

  private initializeService() {
    // Use existing service worker registration (from VitePWA or other registration)
    // Don't register a new one to avoid conflicts
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      // Wait for existing service worker to be ready
      navigator.serviceWorker.ready
        .then((registration) => {
          this.registration = registration;
          console.log('[OfflineSync] Service worker ready:', registration);
        })
        .catch((error) => {
          console.warn('[OfflineSync] Service worker not available:', error);
        });
    } else if (import.meta.env.DEV) {
      console.info('[OfflineSync] Service worker registration skipped in development mode');
    }

    // Start sync interval
    this.startSyncInterval();
  }

  private setupEventListeners() {
    // Online/offline status monitoring
    window.addEventListener('online', () => {
      this.isOnline = true;
      this.handleConnectionRestored();
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.showOfflineNotification();
    });

    // Background sync when app becomes visible
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.isOnline) {
        void this.syncOfflineTickets();
      }
    });
  }

  // Store ticket offline, bound to its authenticated creator's queue.
  public storeOfflineTicket(ticket: Omit<OfflineTicket, 'id' | 'offline_timestamp'>): Promise<string> {
    const uid = ticket.user_id;
    if (!uid) {
      return Promise.reject(new Error('فشل في حفظ الطلب محلياً: لا يوجد حساب'));
    }
    const offlineTicket: OfflineTicket = {
      ...ticket,
      user_id: uid,
      id: `offline_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      offline_timestamp: new Date().toISOString()
    };

    try {
      const key = this.storageKeyFor(uid);
      const stored = this.read(key);
      stored.push(offlineTicket);
      this.write(key, stored);

      // Show offline confirmation
      toast.info('تم حفظ الطلب محلياً - سيتم إرساله عند توفر الإنترنت', {
        duration: 5000,
        action: {
          label: 'عرض المحفوظة',
          onClick: () => this.showOfflineTickets()
        }
      });

      return Promise.resolve(offlineTicket.id);
    } catch (error) {
      console.error('Failed to store offline ticket:', error);
      return Promise.reject(new Error('فشل في حفظ الطلب محلياً'));
    }
  }

  // Get stored offline tickets for the current (or explicitly named) account.
  public getStoredTickets(userId?: string): OfflineTicket[] {
    const uid = userId ?? this.currentUid;
    if (!uid) return [];
    return this.read(this.storageKeyFor(uid));
  }

  // Sync offline tickets for the CURRENT authenticated account only.
  public async syncOfflineTickets(): Promise<void> {
    const uid = await this.currentUserId();
    if (!uid || !this.isOnline) return;

    const key = this.storageKeyFor(uid);
    const all = this.read(key);
    const mine = all.filter((t) => t.user_id === uid);
    const foreignOrOrphan = all.filter((t) => !t.user_id || t.user_id !== uid);
    if (foreignOrOrphan.length > 0) {
      this.write(this.QUARANTINE_KEY, [...this.read(this.QUARANTINE_KEY), ...foreignOrOrphan]);
      this.write(key, mine);
    }
    const offlineTickets = mine;

    if (offlineTickets.length === 0) {
      return;
    }

    console.log(`Syncing ${offlineTickets.length} offline tickets...`);
    
    let attachmentsUnsupported = false;
    const syncPromises = offlineTickets.map(async (ticket) => {
      try {
        // Canonical create_service_ticket RPC. The offline ticket id is the
        // durable, actor-scoped idempotency key, so replaying a sync never
        // creates a duplicate ticket.
        const { data, error } = await supabase.rpc('create_service_ticket', {
          p_title: ticket.title,
          p_description: ticket.description,
          p_type: 'general',
          p_priority: ticket.priority,
          p_category: ticket.category,
          p_preferred_contact_method: 'email',
          p_contact_phone: null,
          p_contact_email: null,
          p_site_location:
            ticket.location?.address ??
            (ticket.location ? `${ticket.location.latitude},${ticket.location.longitude}` : null),
          p_machine_id: ticket.machine_id ?? null,
          p_machine_serial_number: null,
          p_machine_model: null,
          p_source: ticket.source,
          p_context: null,
          p_related_product_id: null,
          p_related_quote_id: null,
          p_related_order_id: null,
          p_maintenance_type: null,
          p_idempotency_key: `offline:${ticket.id}`,
        });

        if (error) {
          throw error;
        }

        // Attachment upload is NOT implemented in this release. Do not claim
        // success; surface the unsupported operation explicitly rather than
        // silently discarding the captured media.
        const hasAttachments = (ticket.images?.length ?? 0) > 0 || (ticket.audio_notes?.length ?? 0) > 0;
        if (hasAttachments) {
          attachmentsUnsupported = true;
          console.warn(
            `[OfflineSync] ticket ${data.id} created; attachment upload unsupported ` +
            `(${ticket.images?.length ?? 0} images, ${ticket.audio_notes?.length ?? 0} audio)`,
          );
        }

        console.log(`Successfully synced offline ticket: ${ticket.id} -> ${data.id}`);
        return ticket.id;

      } catch (error) {
        console.error(`Failed to sync ticket ${ticket.id}:`, error);
        throw error;
      }
    });

    try {
      const syncedIds = await Promise.all(syncPromises);
      
      // Remove successfully synced tickets from the current account's queue
      const remaining = offlineTickets.filter(ticket => !syncedIds.includes(ticket.id));
      this.write(key, remaining);
      
      // Show success notification
      this.showSyncSuccessNotification(syncedIds.length);

      if (attachmentsUnsupported) {
        toast.warning('تم إنشاء الطلبات، لكن رفع المرفقات غير مدعوم في هذا الإصدار', { duration: 6000 });
      }
      
    } catch (error) {
      console.error('Sync failed for some tickets:', error);
      toast.error('فشل في مزامنة بعض الطلبات - سيتم المحاولة مرة أخرى');
    }
  }

  // Handle connection restored
  private handleConnectionRestored() {
    toast.success('تم استعادة الاتصال بالإنترنت');
    void this.syncOfflineTickets();
  }

  // Show offline notification
  private showOfflineNotification() {
    toast.warning('لا يوجد اتصال بالإنترنت - سيتم حفظ البيانات محلياً', {
      duration: 5000
    });
  }

  // Show sync success notification
  private showSyncSuccessNotification(count: number) {
    toast.success(`تم مزامنة ${count} طلب بنجاح ✅`);
  }

  // Show offline tickets count
  private showOfflineTickets() {
    const count = this.getStoredTickets().length;
    toast.info(`عدد الطلبات المحفوظة محلياً: ${count}`);
  }

  // Start sync interval
  private startSyncInterval() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
    }

    this.syncInterval = window.setInterval(() => {
      if (this.isOnline && this.getStoredTickets().length > 0) {
        void this.syncOfflineTickets();
      }
    }, this.SYNC_INTERVAL);
  }

  // Stop sync interval
  public stopSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  // Request notification permission
  public async requestNotificationPermission(): Promise<boolean> {
    if (!('Notification' in window)) {
      console.warn('This browser does not support notifications');
      return false;
    }

    if (Notification.permission === 'granted') {
      return true;
    }

    if (Notification.permission === 'denied') {
      return false;
    }

    const permission = await Notification.requestPermission();
    return permission === 'granted';
  }

  // Show push notification
  public async showNotification(payload: PushNotificationPayload): Promise<void> {
    const hasPermission = await this.requestNotificationPermission();
    
    if (!hasPermission) {
      console.warn('Notification permission not granted');
      return;
    }

    try {
      if (this.registration) {
        // Use service worker for better notification management
        // SW showNotification accepts `actions` at runtime; DOM NotificationOptions omits it here.
        type SwNotificationOptions = NotificationOptions & {
          actions?: ReadonlyArray<{ action: string; title: string; icon?: string }>;
        };
        const notificationOptions: SwNotificationOptions = {
          body: payload.body,
          icon: payload.icon || '/icons/pwa-192x192.png',
          badge: payload.badge || '/icons/pwa-192x192.png',
          tag: payload.tag || 'almona-notification',
          data: payload.data,
          requireInteraction: true,
          actions: [
            {
              action: 'view',
              title: 'عرض',
              icon: '/icons/view-icon.png'
            },
            {
              action: 'dismiss',
              title: 'إغلاق',
              icon: '/icons/dismiss-icon.png'
            }
          ]
        };
        await this.registration.showNotification(
          payload.title,
          notificationOptions as NotificationOptions
        );
      } else {
        // Fallback to basic notification
        new Notification(payload.title, {
          body: payload.body,
          icon: payload.icon || '/icons/pwa-192x192.png'
        });
      }
    } catch (error) {
      console.error('Failed to show notification:', error);
    }
  }

  // Get offline status
  public isOffline(): boolean {
    return !this.isOnline;
  }

  // Get pending sync count
  public getPendingSyncCount(): number {
    return this.getStoredTickets().length;
  }

  // Clear the CURRENT account's offline queue only (never another account's).
  public clearOfflineData(): void {
    const uid = this.currentUid;
    if (uid) {
      localStorage.removeItem(this.storageKeyFor(uid));
    }
    toast.info('تم مسح البيانات المحفوظة محلياً');
  }
}

// Singleton instance
export const offlineSyncService = new OfflineSyncService();

// Utility hooks and functions
export const useOfflineSync = () => {
  const [isOffline, setIsOffline] = React.useState(!navigator.onLine);
  const [pendingCount, setPendingCount] = React.useState(offlineSyncService.getPendingSyncCount());

  React.useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Update pending count periodically
    const interval = setInterval(() => {
      setPendingCount(offlineSyncService.getPendingSyncCount());
    }, 5000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, []);

  return {
    isOffline,
    pendingCount,
    syncNow: () => offlineSyncService.syncOfflineTickets(),
    clearOffline: () => offlineSyncService.clearOfflineData()
  };
};

export default offlineSyncService;
