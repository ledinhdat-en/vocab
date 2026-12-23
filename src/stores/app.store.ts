import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import { APP_CONFIG } from '@/app/app-config';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { PracticeLog, PracticeSession, UserProgress } from '@/core/domain/progress';
import { DEFAULT_SETTINGS, type AIProviderType, type UserSettings } from '@/core/domain/settings';
import type { SyncStateSnapshot } from '@/core/domain/sync';
import type { AIGenerationHistoryEntry } from '@/core/domain/ai';
import { STARTER_ITEMS, STARTER_SET, STARTER_SET_ITEMS } from '@/core/data/starter-pack';
import { db, isIndexedDBHealthy } from '@/infrastructure/database/local/db';
import { VocabularyRepository } from '@/infrastructure/database/local/vocabulary.repository';
import { ProgressRepository } from '@/infrastructure/database/local/progress.repository';
import { AIHistoryRepository } from '@/infrastructure/database/local/ai-history.repository';
import {
  detectLegacyPlaintextApiKeys,
  migrateLegacyAIPrefsFromLocalStorage,
  migrateLegacySettingsFromLocalStorage,
  purgeLegacyPlaintextApiKeys,
  runV1ToV2Migration,
  type LegacyKeyDetection,
} from '@/infrastructure/database/local/migration';
import { getSupabaseClient } from '@/infrastructure/database/remote/supabase';
import { syncService } from '@/core/services/SyncService';
import { createCollection } from '@/core/services/VocabularyService';
import { repairVocabularyItemLabels } from '@/core/services/VocabQualityService';
import { findDuplicateSetGroups, normalizeSetTitle } from '@/core/services/SmartCategoryService';
import { buildJsonBackup, type ParsedImportData } from '@/core/services/ExportService';
import { generateUuid } from '@/core/utils/id';
import { getErrorMessage } from '@/core/utils/errors';
import { cleanApiKey } from '@/infrastructure/ai/AIProvider';
import { aiService, type AIRuntimeConfig } from '@/infrastructure/ai/AIService';
import type { CustomSystemPrompts, EditablePromptTask } from '@/infrastructure/ai/prompts';

const vocabRepo = new VocabularyRepository();
const progressRepo = new ProgressRepository();
const aiHistoryRepo = new AIHistoryRepository();

function getOrCreateDeviceId(): string {
  if (typeof localStorage === 'undefined') return 'web_device';
  try {
    const existing = localStorage.getItem(APP_CONFIG.storageKeys.deviceId);
    if (existing) return existing;
    const created = generateUuid();
    localStorage.setItem(APP_CONFIG.storageKeys.deviceId, created);
    return created;
  } catch {
    return 'web_device';
  }
}

function loadSettings(): UserSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(APP_CONFIG.storageKeys.settings);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) };
    }
    const migrated = migrateLegacySettingsFromLocalStorage();
    if (migrated) {
      localStorage.setItem(APP_CONFIG.storageKeys.settings, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // ignore storage parse failure
  }
  return { ...DEFAULT_SETTINGS };
}

function loadAIPrefs(): { provider: AIProviderType; geminiModel: string; deepInfraModel: string } {
  const defaults = {
    provider: 'pool_gemini' as AIProviderType,
    geminiModel: APP_CONFIG.geminiDefaultModel as string,
    deepInfraModel: APP_CONFIG.deepInfraDefaultModel as string,
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(APP_CONFIG.storageKeys.aiPrefs);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      const rawGeminiModel = parsed.geminiModel || defaults.geminiModel;
      const geminiModel = /^gemini-2\./i.test(rawGeminiModel)
        ? defaults.geminiModel
        : rawGeminiModel;
      const prefs = {
        provider:
          parsed.provider === 'pool_gemini' ||
          parsed.provider === 'private_gemini' ||
          parsed.provider === 'private_deepinfra'
            ? parsed.provider
            : defaults.provider,
        geminiModel,
        deepInfraModel: parsed.deepInfraModel || defaults.deepInfraModel,
      };
      if (geminiModel !== rawGeminiModel) {
        localStorage.setItem(APP_CONFIG.storageKeys.aiPrefs, JSON.stringify(prefs));
      }
      return prefs;
    }
    const migrated = migrateLegacyAIPrefsFromLocalStorage();
    if (migrated) {
      localStorage.setItem(APP_CONFIG.storageKeys.aiPrefs, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // ignore
  }
  return defaults;
}

function loadCustomSystemPrompts(): CustomSystemPrompts {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(APP_CONFIG.storageKeys.customPrompts);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as CustomSystemPrompts;
    }
  } catch {
    // ignore corrupted custom prompt storage
  }
  return {};
}

export interface AppState {
  initialized: boolean;
  initError: string | null;
  storageHealthy: boolean;
  deviceId: string;
  user: User | null;
  settings: UserSettings;

  // Data
  items: VocabularyItem[];
  sets: VocabularySet[];
  setLinks: VocabularySetItem[];
  progressMap: Record<string, UserProgress>;
  logs: PracticeLog[];
  sessions: PracticeSession[];
  aiHistory: AIGenerationHistoryEntry[];

  // Sync
  syncState: SyncStateSnapshot;
  isOnline: boolean;

  // AI prefs (non-secret) + session-only in-memory keys (PRD §29)
  aiProvider: AIProviderType;
  geminiModel: string;
  deepInfraModel: string;
  sessionGeminiKey: string;
  sessionDeepInfraKey: string;
  customSystemPrompts: CustomSystemPrompts;
  legacyKeysDetected: LegacyKeyDetection;
  lastAIUsage: string;
  migrationSummary: string | null;

  // Actions
  init: () => Promise<void>;
  refreshFromLocal: () => Promise<void>;
  updateSetting: <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => void;
  setAIPrefs: (prefs: Partial<{ provider: AIProviderType; geminiModel: string; deepInfraModel: string }>) => void;
  setSessionApiKey: (provider: 'gemini' | 'deepinfra', key: string) => void;
  clearSessionApiKeys: () => void;
  setCustomSystemPrompt: (task: EditablePromptTask, prompt: string) => void;
  resetCustomSystemPrompt: (task: EditablePromptTask) => void;
  resetAllCustomSystemPrompts: () => void;
  removeLegacyPlaintextKeys: () => void;
  getAIRuntimeConfig: () => AIRuntimeConfig;
  setLastAIUsage: (usage: string) => void;

  // Vocabulary CRUD (offline-first: Dexie -> sync queue)
  saveItem: (item: VocabularyItem, collectionIds?: string[]) => Promise<void>;
  saveBatchItems: (items: VocabularyItem[], collectionId?: string | null, newCollectionTitle?: string) => Promise<{ collectionId: string | null; saved: number }>;
  deleteItem: (itemId: string) => Promise<void>;
  createSet: (title: string, description?: string, source?: string) => Promise<VocabularySet>;
  updateSet: (set: VocabularySet) => Promise<void>;
  deleteSet: (setId: string) => Promise<void>;
  mergeDuplicateSets: () => Promise<{ mergedGroups: number; removedSets: number }>;
  toggleItemInSet: (setId: string, itemId: string, include: boolean) => Promise<void>;

  // Practice persistence
  recordPracticeAnswer: (progress: UserProgress, log: PracticeLog) => Promise<void>;
  savePracticeSession: (session: PracticeSession) => Promise<void>;

  // Auth & Sync
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, username: string) => Promise<void>;
  signOut: () => Promise<void>;
  getUsername: () => string;
  triggerSync: (forceFull?: boolean) => Promise<{ ok: boolean; error?: string }>;
  retrySync: () => Promise<{ ok: boolean; error?: string }>;

  // Data ownership
  exportFullBackupJson: () => string;
  applyImport: (data: ParsedImportData, targetCollectionId?: string | null) => Promise<{ addedItems: number; restoredProgress: number }>;
  clearLocalData: (includeStarter?: boolean) => Promise<void>;
  refreshAIHistory: () => Promise<void>;
}

let unsubSync: (() => void) | null = null;
let authListenerBound = false;
let windowListenersBound = false;
let hasRunLabelRepair = false;

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  initError: null,
  storageHealthy: true,
  deviceId: 'web_device',
  user: null,
  settings: { ...DEFAULT_SETTINGS },

  items: [],
  sets: [],
  setLinks: [],
  progressMap: {},
  logs: [],
  sessions: [],
  aiHistory: [],

  syncState: {
    status: 'local',
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
    lastError: null,
    schemaMode: 'unknown',
  },
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,

  aiProvider: 'pool_gemini',
  geminiModel: APP_CONFIG.geminiDefaultModel,
  deepInfraModel: APP_CONFIG.deepInfraDefaultModel,
  sessionGeminiKey: '',
  sessionDeepInfraKey: '',
  customSystemPrompts: loadCustomSystemPrompts(),
  legacyKeysDetected: { hasGeminiPrivateKey: false, hasDeepInfraKey: false },
  lastAIUsage: '',
  migrationSummary: null,

  init: async () => {
    try {
      const deviceId = getOrCreateDeviceId();
      const settings = loadSettings();
      const aiPrefs = loadAIPrefs();
      const storageHealthy = await isIndexedDBHealthy();

      let migrationSummary: string | null = null;
      let legacyKeysDetected = detectLegacyPlaintextApiKeys();

      if (storageHealthy) {
        const report = await runV1ToV2Migration(db, { deviceId });
        legacyKeysDetected = report.legacyKeysDetected;
        if (report.migrated) {
          migrationSummary = `Đã chuyển dữ liệu cũ: ${report.itemsCount} từ, ${report.setsCount} bộ từ, ${report.progressCount} tiến độ, ${report.logsCount} lượt học.`;
        }
      }

      set({
        deviceId,
        settings,
        storageHealthy,
        aiProvider: aiPrefs.provider,
        geminiModel: aiPrefs.geminiModel,
        deepInfraModel: aiPrefs.deepInfraModel,
        legacyKeysDetected,
        migrationSummary,
      });

      await get().refreshFromLocal();

      // Seed starter vocabulary only when truly empty (fresh install)
      if (get().items.length === 0 && storageHealthy) {
        await vocabRepo.putSet(STARTER_SET);
        await vocabRepo.putItems(STARTER_ITEMS);
        await vocabRepo.putSetLinks(STARTER_SET_ITEMS);
        await get().refreshFromLocal();
      }

      if (!unsubSync) {
        unsubSync = syncService.subscribe((syncState) => {
          set({ syncState });
        });
        syncService.setOnDataSynced(() => {
          void get().refreshFromLocal();
        });
      }

      // Render immediately from local IndexedDB (offline-first); run session & cloud sync in background
      set({ initialized: true, initError: null });

      const client = getSupabaseClient();
      if (client) {
        if (!authListenerBound) {
          authListenerBound = true;
          client.auth.onAuthStateChange((event, session) => {
            set({ user: session?.user ?? null });
            void syncService.getSnapshot().then((snap) => set({ syncState: snap }));
            if (event === 'SIGNED_IN' && session?.user) {
              syncService.scheduleAutoSync(250);
            }
          });
        }
        void client.auth.getSession().then(async ({ data }) => {
          if (data.session?.user) {
            set({ user: data.session.user });
            const snap = await syncService.getSnapshot();
            set({ syncState: snap });
            if (typeof navigator === 'undefined' || navigator.onLine) {
              if (snap.failedCount > 0) {
                void get().retrySync();
              } else {
                void get().triggerSync(false);
              }
            }
          }
        });
      }

      if (typeof window !== 'undefined' && !windowListenersBound) {
        windowListenersBound = true;
        window.addEventListener('online', () => {
          set({ isOnline: true });
          if (get().user) {
            void get().triggerSync(false);
          }
        });
        window.addEventListener('offline', () => set({ isOnline: false }));
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && get().user && get().isOnline) {
            syncService.scheduleAutoSync(1000);
          }
        });
        window.setInterval(() => {
          if (document.visibilityState === 'visible' && get().user && get().isOnline) {
            void get().triggerSync(false);
          }
        }, 180_000);
      }
    } catch (err) {
      set({
        initialized: true,
        initError: getErrorMessage(err, 'Không thể khởi tạo cơ sở dữ liệu cục bộ.'),
      });
    }
  },

  refreshFromLocal: async () => {
    const [rawItems, sets, setLinks, progressMap, logs, sessions, aiHistory] = await Promise.all([
      vocabRepo.getAllItems(false),
      vocabRepo.getAllSets(false),
      vocabRepo.getAllSetLinks(),
      progressRepo.getProgressMap(),
      progressRepo.getAllLogs(),
      progressRepo.getAllSessions(),
      aiHistoryRepo.list(50),
    ]);

    // Run deterministic auto-repair once per session instead of scanning 2,000+ items on every edit
    let items = rawItems;
    if (!hasRunLabelRepair) {
      hasRunLabelRepair = true;
      const repaired: VocabularyItem[] = [];
      items = rawItems.map((it) => {
        const fixed = repairVocabularyItemLabels(it);
        if (fixed) {
          repaired.push(fixed);
          return fixed;
        }
        return it;
      });
      if (repaired.length > 0) {
        await vocabRepo.putItems(repaired);
        void syncService.queueBatchUpserts(repaired);
      }
    }

    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    sets.sort((a, b) => b.created_at.localeCompare(a.created_at));
    set({ items, sets, setLinks, progressMap, logs, sessions, aiHistory });
  },

  updateSetting: (key, value) => {
    const next = { ...get().settings, [key]: value };
    set({ settings: next });
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.settings, JSON.stringify(next));
    } catch {
      // ignore
    }
  },

  setAIPrefs: (prefs) => {
    const next = {
      provider: prefs.provider ?? get().aiProvider,
      geminiModel: prefs.geminiModel ?? get().geminiModel,
      deepInfraModel: prefs.deepInfraModel ?? get().deepInfraModel,
    };
    set({
      aiProvider: next.provider,
      geminiModel: next.geminiModel,
      deepInfraModel: next.deepInfraModel,
    });
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.aiPrefs, JSON.stringify(next));
    } catch {
      // ignore
    }
  },

  setSessionApiKey: (provider, key) => {
    const clean = cleanApiKey(key);
    if (provider === 'gemini') set({ sessionGeminiKey: clean });
    else set({ sessionDeepInfraKey: clean });
  },

  clearSessionApiKeys: () => set({ sessionGeminiKey: '', sessionDeepInfraKey: '' }),

  setCustomSystemPrompt: (task, prompt) => {
    const next: CustomSystemPrompts = { ...get().customSystemPrompts, [task]: prompt.trim() };
    set({ customSystemPrompts: next });
    aiService.clearCache();
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.customPrompts, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  },

  resetCustomSystemPrompt: (task) => {
    const next: CustomSystemPrompts = { ...get().customSystemPrompts };
    delete next[task];
    set({ customSystemPrompts: next });
    aiService.clearCache();
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.customPrompts, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  },

  resetAllCustomSystemPrompts: () => {
    set({ customSystemPrompts: {} });
    aiService.clearCache();
    try {
      localStorage.removeItem(APP_CONFIG.storageKeys.customPrompts);
    } catch {
      // ignore storage errors
    }
  },

  removeLegacyPlaintextKeys: () => {
    purgeLegacyPlaintextApiKeys();
    set({ legacyKeysDetected: { hasGeminiPrivateKey: false, hasDeepInfraKey: false } });
  },

  getAIRuntimeConfig: () => {
    const s = get();
    return {
      provider: s.aiProvider,
      geminiModel: s.geminiModel,
      deepInfraModel: s.deepInfraModel,
      sessionGeminiKey: s.sessionGeminiKey,
      sessionDeepInfraKey: s.sessionDeepInfraKey,
      customSystemPrompts: s.customSystemPrompts,
      userScope: s.user?.id || 'local',
    };
  },

  setLastAIUsage: (usage) => set({ lastAIUsage: usage }),

  saveItem: async (item, collectionIds) => {
    const now = new Date().toISOString();
    const existing = get().items.find((i) => i.id === item.id);
    const updated: VocabularyItem = {
      ...item,
      owner_id: get().user?.id ?? item.owner_id ?? null,
      revision: existing ? (existing.revision || 1) + 1 : item.revision || 1,
      updated_at: now,
    };

    await vocabRepo.putItem(updated);
    await syncService.queueItemUpsert(updated);

    if (collectionIds) {
      const currentLinks = await vocabRepo.getLinksForItem(updated.id);
      const currentSetIds = new Set(currentLinks.map((l) => l.set_id));
      const targetSetIds = new Set(collectionIds);

      for (const sid of targetSetIds) {
        if (!currentSetIds.has(sid)) {
          const link = await vocabRepo.addItemToSet(sid, updated.id);
          await syncService.queueSetLink(link, 'upsert');
        }
      }
      for (const sid of currentSetIds) {
        if (!targetSetIds.has(sid)) {
          await vocabRepo.removeItemFromSet(sid, updated.id);
          await syncService.queueSetLink(
            { set_id: sid, item_id: updated.id, position: 0, added_at: now },
            'delete'
          );
        }
      }
    }

    await get().refreshFromLocal();
  },

  saveBatchItems: async (items, collectionId, newCollectionTitle) => {
    if (!items.length) return { collectionId: collectionId ?? null, saved: 0 };
    let targetSetId = collectionId ?? null;

    if (newCollectionTitle && newCollectionTitle.trim()) {
      const normalized = normalizeSetTitle(newCollectionTitle);
      const existingSet = get().sets.find(
        (s) => !s.deleted_at && normalizeSetTitle(s.title) === normalized
      );
      if (existingSet) {
        targetSetId = existingSet.id;
      } else {
        const created = await get().createSet(newCollectionTitle.trim(), '', 'AI Studio');
        targetSetId = created.id;
      }
    }

    const now = new Date().toISOString();
    const ownerId = get().user?.id ?? null;
    const existingById = new Map(get().items.map((i) => [i.id, i]));
    const dedupedById = new Map<string, VocabularyItem>();
    for (const it of items) {
      if (it?.id) dedupedById.set(it.id, it);
    }
    const prepared = Array.from(dedupedById.values()).map((it) => {
      const prev = existingById.get(it.id);
      return {
        ...it,
        owner_id: ownerId ?? prev?.owner_id ?? null,
        ai_explanation: it.ai_explanation ?? prev?.ai_explanation ?? null,
        revision: prev ? (prev.revision || 1) + 1 : it.revision || 1,
        created_at: prev ? prev.created_at : it.created_at || now,
        updated_at: now,
      };
    });

    await vocabRepo.putItems(prepared);
    const linksToPut = targetSetId
      ? prepared.map((it, idx) => ({
          set_id: targetSetId,
          item_id: it.id,
          position: idx,
          added_at: now,
        }))
      : [];
    if (linksToPut.length) {
      await vocabRepo.putSetLinks(linksToPut);
    }
    await syncService.queueBatchUpserts(prepared, linksToPut);

    await get().refreshFromLocal();
    return { collectionId: targetSetId, saved: prepared.length };
  },

  deleteItem: async (itemId) => {
    const tombstone = await vocabRepo.softDeleteItem(itemId);
    if (tombstone) {
      await syncService.queueItemDelete(tombstone);
    }
    await get().refreshFromLocal();
  },

  createSet: async (title, description = '', source = 'Personal') => {
    const newSet = createCollection(title, description, source);
    newSet.owner_id = get().user?.id ?? null;
    await vocabRepo.putSet(newSet);
    await syncService.queueSetUpsert(newSet);
    await get().refreshFromLocal();
    return newSet;
  },

  updateSet: async (s) => {
    const updated: VocabularySet = {
      ...s,
      updated_at: new Date().toISOString(),
    };
    await vocabRepo.putSet(updated);
    await syncService.queueSetUpsert(updated);
    await get().refreshFromLocal();
  },

  deleteSet: async (setId) => {
    const deleted = await vocabRepo.softDeleteSet(setId);
    if (deleted) {
      await syncService.queueSetUpsert(deleted);
    }
    await get().refreshFromLocal();
  },

  mergeDuplicateSets: async () => {
    const allSets = get().sets;
    const allLinks = get().setLinks;
    const groups = findDuplicateSetGroups(allSets);
    if (!groups.length) return { mergedGroups: 0, removedSets: 0 };

    const countBySet = new Map<string, number>();
    const linksBySet = new Map<string, Set<string>>();
    for (const l of allLinks) {
      countBySet.set(l.set_id, (countBySet.get(l.set_id) || 0) + 1);
      const bucket = linksBySet.get(l.set_id) || new Set<string>();
      bucket.add(l.item_id);
      linksBySet.set(l.set_id, bucket);
    }

    const now = new Date().toISOString();
    let removedSets = 0;

    for (const group of groups) {
      // Keep the largest set (tie-break by oldest created_at so canonical starter sets stay)
      const sorted = [...group].sort((a, b) => {
        const diff = (countBySet.get(b.id) || 0) - (countBySet.get(a.id) || 0);
        if (diff !== 0) return diff;
        return (a.created_at || '').localeCompare(b.created_at || '');
      });
      const keeper = sorted[0]!;
      const keeperItems = linksBySet.get(keeper.id) || new Set<string>();

      for (const dup of sorted.slice(1)) {
        const dupItems = linksBySet.get(dup.id) || new Set<string>();
        for (const itemId of dupItems) {
          if (!keeperItems.has(itemId)) {
            const addedLink = await vocabRepo.addItemToSet(keeper.id, itemId);
            await syncService.queueSetLink(addedLink, 'upsert');
            keeperItems.add(itemId);
          }
          await vocabRepo.removeItemFromSet(dup.id, itemId);
          await syncService.queueSetLink(
            { set_id: dup.id, item_id: itemId, position: 0, added_at: now },
            'delete'
          );
        }
        const deleted = await vocabRepo.softDeleteSet(dup.id);
        if (deleted) {
          await syncService.queueSetUpsert(deleted);
          removedSets += 1;
        }
      }
    }

    await get().refreshFromLocal();
    return { mergedGroups: groups.length, removedSets };
  },

  toggleItemInSet: async (setId, itemId, include) => {
    if (include) {
      const link = await vocabRepo.addItemToSet(setId, itemId);
      await syncService.queueSetLink(link, 'upsert');
    } else {
      await vocabRepo.removeItemFromSet(setId, itemId);
      await syncService.queueSetLink(
        { set_id: setId, item_id: itemId, position: 0, added_at: new Date().toISOString() },
        'delete'
      );
    }
    await get().refreshFromLocal();
  },

  recordPracticeAnswer: async (progress, log) => {
    const uid = get().user?.id ?? null;
    const p: UserProgress = { ...progress, user_id: uid };
    const l: PracticeLog = { ...log, user_id: uid };
    await progressRepo.recordAnswerTransaction(p, l);
    await syncService.queueProgressAndLog(p, l);

    set((state) => ({
      progressMap: { ...state.progressMap, [p.item_id]: p },
      logs: [...state.logs, l],
    }));
  },

  savePracticeSession: async (session) => {
    const s: PracticeSession = {
      ...session,
      user_id: get().user?.id ?? session.user_id ?? null,
      updated_at: new Date().toISOString(),
    };
    await progressRepo.saveSession(s);
    await syncService.queueSessionUpsert(s);
    set((state) => {
      const idx = state.sessions.findIndex((x) => x.id === s.id);
      const next = [...state.sessions];
      if (idx >= 0) next[idx] = s;
      else next.unshift(s);
      return { sessions: next };
    });
  },

  signIn: async (email, password) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase client chưa sẵn sàng.');
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    set({ user: data.user });
    await get().triggerSync(false);
  },

  signUp: async (email, password, username) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase client chưa sẵn sàng.');
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { username } },
    });
    if (error) throw error;
    if (data.user) {
      set({ user: data.user });
      await get().triggerSync(true);
    }
  },

  signOut: async () => {
    syncService.cancelAutoSync();
    const client = getSupabaseClient();
    if (client) await client.auth.signOut();
    // Clear session-only API keys on sign-out for privacy
    set({ user: null, sessionGeminiKey: '', sessionDeepInfraKey: '' });
    const snap = await syncService.getSnapshot();
    set({ syncState: snap });
  },

  getUsername: () => {
    const u = get().user;
    if (!u) return '';
    const meta = u.user_metadata?.username;
    if (typeof meta === 'string' && meta.trim()) return meta.trim();
    return String(u.email || '').replace(/@lexiflow\.local$/i, '');
  },

  triggerSync: async (forceFull = false) => {
    const result = await syncService.syncNow({ forceFullPush: forceFull });
    if (result.ok) {
      await get().refreshFromLocal();
    }
    return result;
  },

  retrySync: async () => {
    const result = await syncService.retryFailedAndSync();
    if (result.ok) {
      await get().refreshFromLocal();
    }
    return result;
  },

  exportFullBackupJson: () => {
    const s = get();
    return buildJsonBackup({
      sets: s.sets,
      items: s.items,
      set_items: s.setLinks,
      progress: Object.values(s.progressMap),
      logs: s.logs,
    });
  },

  applyImport: async (data, targetCollectionId) => {
    const existingIds = new Set(get().items.map((i) => i.id));
    const freshItems = data.items.filter((i) => !existingIds.has(i.id));

    if (data.sets.length) {
      await vocabRepo.putSets(data.sets);
      for (const s of data.sets) await syncService.queueSetUpsert(s);
    }
    if (freshItems.length) {
      await vocabRepo.putItems(freshItems);
      for (const it of freshItems) {
        await syncService.queueItemUpsert(it);
        if (targetCollectionId) {
          const link = await vocabRepo.addItemToSet(targetCollectionId, it.id);
          await syncService.queueSetLink(link, 'upsert');
        }
      }
    }
    if (data.setItems.length) {
      await vocabRepo.putSetLinks(data.setItems);
    }
    if (data.progress.length) {
      await progressRepo.putManyProgress(data.progress);
    }
    if (data.logs.length) {
      await progressRepo.appendManyLogs(data.logs);
    }

    await get().refreshFromLocal();
    return { addedItems: freshItems.length, restoredProgress: data.progress.length };
  },

  clearLocalData: async (includeStarter = true) => {
    await db.transaction(
      'rw',
      [
        db.vocabulary_sets,
        db.vocabulary_items,
        db.vocabulary_set_items,
        db.progress,
        db.practice_sessions,
        db.practice_logs,
        db.sources,
        db.pending_mutations,
        db.ai_history,
      ],
      async () => {
        await Promise.all([
          db.vocabulary_sets.clear(),
          db.vocabulary_items.clear(),
          db.vocabulary_set_items.clear(),
          db.progress.clear(),
          db.practice_sessions.clear(),
          db.practice_logs.clear(),
          db.sources.clear(),
          db.pending_mutations.clear(),
          db.ai_history.clear(),
        ]);
      }
    );
    if (includeStarter) {
      await vocabRepo.putSet(STARTER_SET);
      await vocabRepo.putItems(STARTER_ITEMS);
      await vocabRepo.putSetLinks(STARTER_SET_ITEMS);
    }
    await get().refreshFromLocal();
    const snap = await syncService.getSnapshot();
    set({ syncState: snap });
  },

  refreshAIHistory: async () => {
    const aiHistory = await aiHistoryRepo.list(50);
    set({ aiHistory });
  },
}));
