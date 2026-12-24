import type {
  AiMode,
  ApplicationWorkspace,
  ByokProvider,
  MasterResume,
  SavedLinkedInJob,
} from "./types";

const MASTER_KEY = "youdoyou.masterResume.v1";
const WORKSPACES_KEY = "youdoyou.workspaces.v1";
const SETTINGS_KEY = "youdoyou.aiSettings.v1";
const LINKEDIN_QUEUE_KEY = "youdoyou.linkedinQueue.v1";

export interface StoredAiSettings {
  mode: AiMode;
  provider: ByokProvider;
  apiKey: string;
  model: string;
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
