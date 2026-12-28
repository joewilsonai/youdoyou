import { defaultModel, PROVIDER_MODELS } from "./provider-models";
import type {
  AiMode,
  ApplicationWorkspace,
  ByokProvider,
  CapturedInboxMessage,
  LizMemoryEntry,
  MasterResume,
  ReasoningEffort,
  SavedLinkedInJob,
} from "./types";

const MASTER_KEY = "youdoyou.masterResume.v1";
const WORKSPACES_KEY = "youdoyou.workspaces.v1";
const SETTINGS_KEY = "youdoyou.aiSettings.v1";
const LINKEDIN_QUEUE_KEY = "youdoyou.linkedinQueue.v1";
const INBOX_CAPTURES_KEY = "youdoyou.inboxCaptures.v1";
const LIZ_MEMORY_PREFIX = "youdoyou.lizMemory.v1";
export const MAX_LIZ_MEMORY_ENTRIES = 40;
export const STUDIO_OWNER_KEY = "youdoyou.owner.v1";

// One Studio document has one owner. Undefined means auth is unresolved or
// this document has been retired. Guests only use this tab's session storage.
let owner: string | null | undefined;

function removeStudioKeys(storage: Storage) {
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith("youdoyou.")) storage.removeItem(key);
  }
}

function clearTabStorage() {
  try {
    removeStudioKeys(window.sessionStorage);
  } catch {
    // Browser storage may be blocked independently in either area.
  }
}

export function openStudioStorage(userId: string | null) {
  if (typeof window === "undefined") return;
  owner = undefined;
  try {
    const local = window.localStorage;
    const previous = local.getItem(STUDIO_OWNER_KEY);
    // Never assign legacy, unowned data to the first account to sign in.
    if (!previous || previous !== userId) removeStudioKeys(local);
    if (previous || userId) clearTabStorage();
    if (userId && userId !== previous) local.setItem(STUDIO_OWNER_KEY, userId);
    owner = userId;
  } catch {
    clearTabStorage();
  }
}

export function studioStorage(): Storage | null {
  if (owner === undefined || typeof window === "undefined") return null;
  try {
    const local = window.localStorage;
    if (local.getItem(STUDIO_OWNER_KEY) !== owner) return null;
    return owner ? local : window.sessionStorage;
  } catch {
    return null;
  }
}

export function clearStudioStorage() {
  const active = studioStorage();
  owner = undefined;
  if (typeof window === "undefined") return;
  try {
    // A stale tab must not erase the next account's data.
    if (active) removeStudioKeys(active);
  } catch {
    // Still clear this tab even if local storage has become unavailable.
  }
  clearTabStorage();
}

export interface StoredAiSettings {
  mode: AiMode;
  provider: ByokProvider;
  apiKey: string;
  model: string;
  reasoningEffort?: ReasoningEffort;
}

export function loadMasterResume(fallback: MasterResume): MasterResume {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = studioStorage()?.getItem(MASTER_KEY);
    if (!raw) return fallback;
    return JSON.parse(raw) as MasterResume;
  } catch {
    return fallback;
  }
}

export function saveMasterResume(cv: MasterResume): void {
  if (typeof window === "undefined") return;
  try {
    studioStorage()?.setItem(MASTER_KEY, JSON.stringify(cv));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWorkspaces(
  fallback: ApplicationWorkspace[]
): ApplicationWorkspace[] {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = studioStorage()?.getItem(WORKSPACES_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as ApplicationWorkspace[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function saveWorkspaces(items: ApplicationWorkspace[]): void {
  if (typeof window === "undefined") return;
  try {
    studioStorage()?.setItem(WORKSPACES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAiSettings(): StoredAiSettings {
  const defaults: StoredAiSettings = {
    mode: "free_hosted",
    provider: "openrouter",
    apiKey: "",
    model: defaultModel("openrouter"),
    reasoningEffort: "low",
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = studioStorage()?.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const stored = JSON.parse(raw) as Partial<StoredAiSettings>;
    const settings = { ...defaults, ...stored };
    if (!Object.hasOwn(PROVIDER_MODELS, settings.provider)) return defaults;
    const model = typeof stored.model === "string" ? stored.model.trim() : "";
    return { ...settings, model: model || defaultModel(settings.provider) };
  } catch {
    return defaults;
  }
}

export function saveAiSettings(settings: StoredAiSettings): void {
  if (typeof window === "undefined") return;
  try {
    studioStorage()?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLinkedInQueue(): SavedLinkedInJob[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = studioStorage()?.getItem(LINKEDIN_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedLinkedInJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLinkedInQueue(items: SavedLinkedInJob[]): void {
  if (typeof window === "undefined") return;
  try {
    studioStorage()?.setItem(LINKEDIN_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadInboxCaptures(): CapturedInboxMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = studioStorage()?.getItem(INBOX_CAPTURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CapturedInboxMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveInboxCaptures(items: CapturedInboxMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    if (items.length) studioStorage()?.setItem(INBOX_CAPTURES_KEY, JSON.stringify(items));
    else studioStorage()?.removeItem(INBOX_CAPTURES_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

function lizMemoryKey(userId?: string | null): string {
  return `${LIZ_MEMORY_PREFIX}.${userId ? userId : "demo"}`;
}

export function sanitizeLizMemory(
  entries: LizMemoryEntry[]
): LizMemoryEntry[] {
  const seen = new Map<string, LizMemoryEntry>();
  for (const raw of entries) {
    if (!raw || typeof raw.text !== "string") continue;
    const text = raw.text.trim();
    if (!text) continue;
    const id = raw.id || `${raw.source}-${raw.timestamp || text.slice(0, 24)}`;
    seen.set(id, {
      id,
      source: raw.source === "user" ? "user" : "model",
      text: text.slice(0, 1200),
      screen: raw.screen ? String(raw.screen).slice(0, 140) : undefined,
      timestamp: raw.timestamp || new Date().toISOString(),
    });
  }
  return Array.from(seen.values()).slice(-MAX_LIZ_MEMORY_ENTRIES);
}

export function loadLizMemory(userId?: string | null): LizMemoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = studioStorage()?.getItem(lizMemoryKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LizMemoryEntry[];
    return Array.isArray(parsed) ? sanitizeLizMemory(parsed) : [];
  } catch {
    return [];
  }
}

export function saveLizMemory(
  entries: LizMemoryEntry[],
  userId?: string | null
): void {
  if (typeof window === "undefined") return;
  try {
    const clean = sanitizeLizMemory(entries);
    studioStorage()?.setItem(lizMemoryKey(userId), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLizMemory(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    studioStorage()?.removeItem(lizMemoryKey(userId));
  } catch {
    // Ignore
  }
}
