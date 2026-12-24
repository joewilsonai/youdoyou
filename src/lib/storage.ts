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
    const raw = window.localStorage.getItem(MASTER_KEY);
    if (!raw) return fallback;
    return JSON.parse(raw) as MasterResume;
  } catch {
    return fallback;
  }
}

export function saveMasterResume(cv: MasterResume): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MASTER_KEY, JSON.stringify(cv));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWorkspaces(
  fallback: ApplicationWorkspace[]
): ApplicationWorkspace[] {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(WORKSPACES_KEY);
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
    window.localStorage.setItem(WORKSPACES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAiSettings(): StoredAiSettings {
  const defaults: StoredAiSettings = {
    mode: "free_hosted",
    provider: "openrouter",
    apiKey: "",
    model: "",
    reasoningEffort: "low",
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<StoredAiSettings>) };
  } catch {
    return defaults;
  }
}

export function saveAiSettings(settings: StoredAiSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLinkedInQueue(): SavedLinkedInJob[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LINKEDIN_QUEUE_KEY);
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
    window.localStorage.setItem(LINKEDIN_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadInboxCaptures(): CapturedInboxMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(INBOX_CAPTURES_KEY);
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
    window.localStorage.setItem(INBOX_CAPTURES_KEY, JSON.stringify(items));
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
    const raw = window.localStorage.getItem(lizMemoryKey(userId));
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
    window.localStorage.setItem(lizMemoryKey(userId), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLizMemory(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(lizMemoryKey(userId));
  } catch {
    // Ignore
  }
}
