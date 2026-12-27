"use client";

import { newAlertJobs } from "@/lib/morning-jobs";
import { AI_USAGE_CHANGED, requestAi } from "@/lib/ai-request-client";

import { confirmationOptions, confirmFacts } from "@/lib/confirm-facts";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  CloudCheck,
  Kanban,
  Layers,
  Loader2,
  Plus,
  Puzzle,
  FileJson,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { runAtsLint } from "@/lib/ats-lint";
import {
  buildDemoBoardCards,
  findNonOverlappingSlot,
  getUnfoldedCanvasNotes,
  isVoiceTranscriptCard,
  markCanvasNotesFolded,
  masterResumeToBoardCards,
  serializeCardsForMasterFold,
  serializeLiveBoardNotes,
  type BrainDumpCard,
} from "@/lib/board-sync";
import {
  masterResumeToMarkdown,
  renderAtsCvHtml,
} from "@/lib/cv-renderer";
import {
  linkedInJobKey,
  MAX_JOBS_PER_SYNC,
  mergeLinkedInQueues,
} from "@/lib/linkedin-queue";
import {
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import {scoreBatch} from "@/lib/score-batch";
import { PREVIEW_DEMOS } from "@/lib/preview-demos";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "@/lib/demo-data";
import { EXTENSION_ENABLED, EXTENSION_VERSION } from "@/lib/extension-version";
import {
  clearStudioStorage,
  loadAiSettings,
  loadInboxCaptures,
  loadLinkedInQueue,
  loadLizMemory,
  loadMasterResume,
  loadWorkspaces,
  openStudioStorage,
  sanitizeLizMemory,
  saveAiSettings,
  saveInboxCaptures,
  saveLinkedInQueue,
  saveLizMemory,
  saveMasterResume,
  saveWorkspaces,
  STUDIO_OWNER_KEY,
  studioStorage,
  type StoredAiSettings,
} from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { loadVaultJobs, VaultError, VaultSync } from "@/lib/vault-sync";
import { keepTrackerRecord } from "@/lib/tracker-import";
import {
  appendStatusHistory,
  computeMasterFingerprint,
  formatFitScore,
  hasFitScore,
  recordWorkspaceChange,
  TRACKER_STATUS_LABELS,
  WARMTH_META,
} from "@/lib/workspace-utils";
import type {
  ApplicationWorkspace,
  ByokProvider,
  CapturedInboxMessage,
  CvTemplateId,
  EvaluationReport,
  InboxParsedItem,
  JobActivityEntry,
  JobContact,
  JobPosting,
  JobRelationship,
  LizMemoryEntry,
  MasterResume,
  RelationshipWarmth,
  SavedLinkedInJob,
  TailoredResumeResult,
  WorkspaceRefreshScope,
} from "@/lib/types";
import {
  AccountPrivacyModal,
  type AuthUserInfo,
} from "./AccountPrivacyModal";
import { AddJobHubModal } from "./AddJobHubModal";
import { ApplicationBridge } from "./ApplicationBridge";
import { clearApplicationData, type Review } from "@/lib/application-handoff";
import { ApplyPrepTab } from "./ApplyPrepTab";
import {
  EvaluationProgressCard,
  type EvalProgressMode,
} from "./EvaluationProgressCard";
import { ImportedJobPanel } from "./ImportedJobPanel";
import { InboxAgentModal } from "./InboxAgentModal";
import { JobSearchModal } from "./JobSearchModal";
import { LinkedInImportModal } from "./LinkedInImportModal";
import { MasterResumeTab } from "./MasterResumeTab";
import { OnboardingWizard, StudioDialog } from "./OnboardingWizard";
import { ScorecardTab } from "./ScorecardTab";
import {
  TailorDiffTab,
  type LiveEditMasterSyncPayload,
} from "./TailorDiffTab";
import { TrackerImportModal } from "./TrackerImportModal";
import { TrackerTab } from "./TrackerTab";
import { ExtensionTour } from "./ExtensionTour";
import { WelcomeGate } from "./WelcomeGate";
import { GlassStudioControl } from "./GlassStudioControl";

type PrimaryRoom = "jobs" | "board" | "pipeline";
type JobStage = "scorecard" | "tailor" | "apply";

const BOARD_STORAGE_KEY = "youdoyou.canvas.v3";
const DEMO_BYPASS_KEY = "youdoyou.demoBypass.v1";
const PENDING_LINKEDIN_IMPORT_KEY = "youdoyou.pendingLinkedInImport.v1";
const PENDING_INBOX_IMPORT_KEY = "youdoyou.pendingInboxImport.v1";

function disconnectExtension(ownerId: string | null) {
  window.dispatchEvent(new CustomEvent("youdoyou:disconnect", { detail: ownerId }));
  // Older installations only understand the individual cleanup messages.
  const installed = document.documentElement.dataset.youdoyouExtension;
  if (!installed || installed === EXTENSION_VERSION) return;
  for (const type of [
    "YOUDOYOU_WEB_CLEAR_ALL", "YOUDOYOU_WEB_CLEAR_INBOX", "YOUDOYOU_WEB_CLEAR_PENDING",
    "YOUDOYOU_WEB_CLEAR_PENDING_INBOX", "YOUDOYOU_WEB_SET_APPLY_PACKET",
  ]) {
    window.postMessage({ source: "youdoyou-web", type, ownerId, packet: null }, window.location.origin);
  }
}

function sessionFlag(key: string, value?: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else if (value !== undefined) window.sessionStorage.setItem(key, value);
    else return window.sessionStorage.getItem(key);
  } catch {
    // Private browsing may disable storage.
  }
  return null;
}

const WARMTH_RANK: Record<RelationshipWarmth, number> = {
  cold: 0,
  warm_contact: 1,
  referral_requested: 2,
  referral_submitted: 3,
  recruiter_active: 4,
  hiring_manager_direct: 5,
};

type QueueRequest = (init: RequestInit) => Promise<Response>;

/** Puts jobs in the signed-in user's account. False when any of them did not arrive. */
async function saveJobsToAccount(jobs: SavedLinkedInJob[], request: QueueRequest): Promise<boolean> {
  try {
    for (let i = 0; i < jobs.length; i += MAX_JOBS_PER_SYNC) {
      const res = await request({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobs: jobs.slice(i, i + MAX_JOBS_PER_SYNC) }),
      });
      if (!res.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function removeJobsFromAccount(keys: string[], request: QueueRequest): Promise<boolean> {
  try {
    const res = await request({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keys }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function mergeInboxCaptures(
  existing: CapturedInboxMessage[],
  incoming: CapturedInboxMessage[]
): CapturedInboxMessage[] {
  const byId = new Map<string, CapturedInboxMessage>();
  for (const item of existing) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of incoming) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    byId.set(item.id, prev ? { ...prev, ...item, processed: prev.processed || item.processed } : item);
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.capturedAt || "").localeCompare(a.capturedAt || ""))
    .slice(0, 60);
}

function createBlankMaster(user?: AuthUserInfo | null): MasterResume {
  return {
    fullName: user?.name || "",
    headline: "",
    email: user?.email || "",
    phone: "",
    location: "",
    targetRoles: [],
    summary: "",
    coreCompetencies: [],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
  };
}

export function YouDoYouStudio() {
  const [morningIds, setMorningIds] = useState<string[]>([]);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [demoBypass, setDemoBypass] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountLoadFailed, setAccountLoadFailed] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const [signOutStep, setSignOutStep] = useState<"saving" | "unsaved" | null>(null);

  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(true);
  const [cloudSavedAt, setCloudSavedAt] = useState<string | null>(null);

  const [room, setRoom] = useState<PrimaryRoom>("jobs");
  const [jobStage, setJobStage] = useState<JobStage>("scorecard");
  useEffect(() => {
    window.scrollTo?.({top:0,behavior:"instant"});
  }, [room, jobStage]);

  const [master, setMaster] = useState<MasterResume>(DEMO_MASTER_RESUME);
  const [boardCards, setBoardCards] = useState<BrainDumpCard[]>(() =>
    buildDemoBoardCards(DEMO_MASTER_RESUME)
  );
  const [workspaces, setWorkspaces] =
    useState<ApplicationWorkspace[]>(DEMO_WORKSPACES);
  const [activeId, setActiveId] = useState<string>(DEMO_WORKSPACES[0].id);
  const [template, setTemplate] = useState<CvTemplateId>("modern");
  const [aiSettings, setAiSettings] = useState<StoredAiSettings>({
    mode: "free_hosted",
    provider: "openrouter",
    apiKey: "",
    model: "",
    reasoningEffort: "low",
  });

  const [newJobOpen, setNewJobOpen] = useState(false);
  const [jobSearchOpen, setJobSearchOpen] = useState(false);
  const [linkedInModalOpen, setLinkedInModalOpen] = useState(false);
  const [inboxModalOpen, setInboxModalOpen] = useState(false);
  const [trackerImportOpen, setTrackerImportOpen] = useState(false);
  const [linkedInQueue, setLinkedInQueue] = useState<SavedLinkedInJob[]>([]);
  const [capturedInbox, setCapturedInbox] = useState<CapturedInboxMessage[]>([]);
  const [extensionAllowed, setExtensionAllowed] = useState(false);
  const extensionOwnerRef = useRef<string | null>(null);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [applicationReview, setApplicationReview] = useState<Review | null>(null);
  const [highlightedLinkedInId, setHighlightedLinkedInId] = useState<string | null>(
    null
  );
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"privacy" | "ai">(
    "privacy"
  );
  const [lizMemory, setLizMemory] = useState<LizMemoryEntry[]>([]);
  const [batchProgress,setBatchProgress] = useState<string>("");
  const batchId=useRef<AbortController|null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [evalProgressMode, setEvalProgressMode] =
    useState<EvalProgressMode>("evaluate");
  const [evalProgressJobLabel, setEvalProgressJobLabel] = useState<string>("");
  const [autoDirectLookupId] = useState<string | null>(
    null
  );
  const [isBuildingMaster, setIsBuildingMaster] = useState(false);
  const [vaultSaveStatus, setVaultSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [lastFoldSummary, setLastFoldSummary] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [quota, setQuota] = useState<{
    hostedKeyAvailable: boolean;
    hostedProvider?: ByokProvider | null;
    remaining: number;
    dailyLimit: number;
    globalRemaining: number;

  } | null>(null);

  const cloudReadyRef = useRef(false);
  const vaultSyncRef = useRef<VaultSync | null>(null);
  const [vaultProblem, setVaultProblem] = useState<{ conflict: boolean; message: string } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownerRef = useRef<string | null>(null);
  const leavingRef = useRef(false);

  const stopSaving = useCallback(() => {
    cloudReadyRef.current = false;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
  }, []);

  // Keep old state out of the guest autosave path. A new document starts
  // with clean React state, including child forms, voice and modal drafts.
  const endSession = useCallback((navigate = true) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    extensionOwnerRef.current = null;
    batchId.current?.abort();
    stopSaving();
    setAuthLoaded(false);
    clearStudioStorage();
    if (ownerRef.current) disconnectExtension(ownerRef.current);
    if (navigate) window.location.replace("/");
  }, [stopSaving]);

  useEffect(() => {
    if (!authLoaded) return;
    const owner = ownerRef.current;
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || (event.key === STUDIO_OWNER_KEY && event.newValue !== owner)) {
        endSession();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        stopSaving();
        setAuthLoaded(false);
        window.location.reload();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    const client = getSupabaseBrowserClient();
    const subscription = client?.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        // A stale browser cookie cannot override the server's signed-out result.
        if (event === "INITIAL_SESSION" && !owner) return;
        const nextOwner = event === "SIGNED_OUT" ? null : session?.user.id ?? null;
        if (nextOwner !== owner) endSession();
      }
    ).data.subscription;
    return () => {
      subscription?.unsubscribe();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [authLoaded, endSession, stopSaving]);

  const queueRequest = useCallback(async (init: RequestInit) => {
    const owner = ownerRef.current;
    if (!cloudReadyRef.current || !owner) throw new Error("Studio session ended.");
    const headers = new Headers(init.headers);
    headers.set("X-YouDoYou-Owner", owner);
    const response = await fetch("/api/linkedin-queue", { ...init, headers });
    if (response.status === 401 || response.status === 409) endSession();
    return response;
  }, [endSession]);

  const postToExtension = useCallback(
    (type: string, payload: Record<string, unknown> = {}) => {
      if (!ownerRef.current || extensionOwnerRef.current !== ownerRef.current || !cloudReadyRef.current || leavingRef.current) return;
      window.postMessage(
        {
          source: "youdoyou-web",
          ownerId: ownerRef.current,
          type,
          ...payload,
        },
        window.location.origin
      );
    },
    []
  );

  const showToast = useCallback((kind: "ok" | "error", text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, kind === "error" ? 9000 : 4500);
  }, []);

  const quotaRead = useRef(0);
  const refreshQuota = useCallback(async () => {
    const version = ++quotaRead.current;
    const account = ownerRef.current;
    if (!account || leavingRef.current) return;
    let next: typeof quota = null;
    try {
      const res = await fetch("/api/quota", {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) next = await res.json();
    } catch {
      // A lost response leaves the current balance unknown.
    }
    if (version === quotaRead.current && ownerRef.current === account && !leavingRef.current) {
      setQuota(next);
    }
  }, []);

  useEffect(() => {
    const refresh = () => { void refreshQuota(); };
    window.addEventListener(AI_USAGE_CHANGED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(AI_USAGE_CHANGED, refresh);
      window.removeEventListener("focus", refresh);
      quotaRead.current += 1;
    };
  }, [refreshQuota]);

  useEffect(() => {
    if (accountModalOpen) void refreshQuota();
  }, [accountModalOpen, refreshQuota]);

  const consumePendingLinkedInImport = useCallback(() => {
    if (!ownerRef.current || extensionOwnerRef.current !== ownerRef.current) return;
    const pendingInbox = sessionFlag(PENDING_INBOX_IMPORT_KEY);
    if (pendingInbox) {
      sessionFlag(PENDING_INBOX_IMPORT_KEY, null);
      setRoom("pipeline");
      setInboxModalOpen(true);
      postToExtension("YOUDOYOU_WEB_PING");
    }
    const pending = sessionFlag(PENDING_LINKEDIN_IMPORT_KEY);
    if (!pending) return;
    sessionFlag(PENDING_LINKEDIN_IMPORT_KEY, null);
    if (pending !== "1") setHighlightedLinkedInId(pending);
    setRoom("jobs");
    setLinkedInModalOpen(true);
    postToExtension("YOUDOYOU_WEB_PING");
  }, [postToExtension]);

  const knownLinkedInKeysRef = useRef<Set<string>>(new Set());

  // Signed in, the account holds the saved jobs and this browser only keeps the ones
  // that have not arrived there yet. Not signed in, this browser is all there is.
  const storeSavedJobs = useCallback(async (changed: SavedLinkedInJob[]) => {
    if (leavingRef.current || changed.length === 0) return;
    saveLinkedInQueue(mergeLinkedInQueues(loadLinkedInQueue(), changed));
    if (!cloudReadyRef.current) return;
    if (!(await saveJobsToAccount(changed, queueRequest)) || !cloudReadyRef.current) return;
    const arrived = new Set(changed.map(linkedInJobKey));
    saveLinkedInQueue(
      loadLinkedInQueue().filter((j) => !arrived.has(linkedInJobKey(j)))
    );
  }, [queueRequest]);

  const loadAccountJobs = useCallback(async () => {
    if (!cloudReadyRef.current) return;
    await storeSavedJobs(loadLinkedInQueue());
    try {
      const res = await queueRequest({ cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: SavedLinkedInJob[] };
      if (!cloudReadyRef.current) return;
      const accountJobs = data.jobs || [];
      for (const item of accountJobs) {
        knownLinkedInKeysRef.current.add(linkedInJobKey(item));
      }
      setLinkedInQueue((prev) => mergeLinkedInQueues(accountJobs, prev));
    } catch {
      // Offline: what this browser has stays on screen
    }
  }, [storeSavedJobs, queueRequest]);
  const knownInboxIdsRef = useRef<Set<string>>(new Set());

  // Only the signed-in owner can exchange data with a private Sidekick build.
  useEffect(() => {
    if (EXTENSION_ENABLED && !authLoaded && !accountLoadFailed) return;
    if (!extensionAllowed || !user || accountLoadFailed) {
      const disconnect = () => disconnectExtension(null);
      const onLegacyReady = (event: MessageEvent) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        if (event.data?.source === "youdoyou-extension" && event.data.type === "YOUDOYOU_EXT_READY") {
          disconnect();
        }
      };
      disconnect();
      window.addEventListener("youdoyou:available", disconnect);
      window.addEventListener("message", onLegacyReady);
      return () => {
        window.removeEventListener("youdoyou:available", disconnect);
        window.removeEventListener("message", onLegacyReady);
      };
    }
    const handleExtensionMessage = (event: MessageEvent) => {
      if (!cloudReadyRef.current || leavingRef.current || extensionOwnerRef.current !== user.id) return;
      if (event.source !== window) return;
      if (event.origin !== window.location.origin) return;
      const msg = event.data as {
        source?: string;
        ownerId?: string;
        type?: string;
        version?: string;
        jobs?: SavedLinkedInJob[];
        inboxItems?: CapturedInboxMessage[];
        pendingEvaluateId?: string | null;
        evaluateJobId?: string | null;
      };
      if (msg?.source !== "youdoyou-extension" || msg.ownerId !== user.id || msg.version !== EXTENSION_VERSION) return;

      if (
        msg.type === "YOUDOYOU_EXT_READY" ||
        msg.type === "YOUDOYOU_EXT_JOBS" ||
        msg.type === "YOUDOYOU_EXT_OPEN_IMPORT" ||
        msg.type === "YOUDOYOU_EXT_INBOX" ||
        msg.type === "YOUDOYOU_EXT_OPEN_INBOX"
      ) {
        setExtensionConnected(true);

        if (Array.isArray(msg.jobs)) {
          const incomingList = msg.jobs;
          const newlyAdded = incomingList.filter(
            (item) => !knownLinkedInKeysRef.current.has(linkedInJobKey(item))
          );
          for (const item of incomingList) {
            knownLinkedInKeysRef.current.add(linkedInJobKey(item));
          }

          setLinkedInQueue((prev) => mergeLinkedInQueues(prev, incomingList));
          void storeSavedJobs(newlyAdded);
          // A job that left the extension while this page was opening is in the account
          if (msg.type === "YOUDOYOU_EXT_READY") void loadAccountJobs();

          if (msg.type === "YOUDOYOU_EXT_JOBS" && newlyAdded.length > 0) {
            const first = newlyAdded[0];
            const connHint =
              first.contacts?.length
                ? ` (${first.contacts.length} inside contact${first.contacts.length === 1 ? "" : "s"} captured!)`
                : first.connectionsCount
                ? ` (${first.connectionsCount} connections here!)`
                : "";
            showToast(
              "ok",
              newlyAdded.length === 1
                ? `Saved "${first.title}" at ${first.company} from LinkedIn${connHint}.`
                : `Synced ${newlyAdded.length} new LinkedIn jobs into your queue.`
            );
          }
        }

        if (Array.isArray(msg.inboxItems)) {
          const incomingInbox = msg.inboxItems;
          const newlyCaptured = incomingInbox.filter(
            (item) => item?.id && !knownInboxIdsRef.current.has(item.id)
          );
          for (const item of incomingInbox) {
            if (item?.id) knownInboxIdsRef.current.add(item.id);
          }
          setCapturedInbox((prev) => {
            const merged = mergeInboxCaptures(prev, incomingInbox);
            saveInboxCaptures(merged);
            return merged;
          });
          if (msg.type === "YOUDOYOU_EXT_INBOX" && newlyCaptured.length > 0) {
            showToast(
              "ok",
              `Captured ${newlyCaptured.length} new LinkedIn message/alert for Inbox Agent.`
            );
          }
        }

        const focusId = msg.evaluateJobId || msg.pendingEvaluateId || null;
        if (focusId) {
          setHighlightedLinkedInId(focusId);
          postToExtension("YOUDOYOU_WEB_CLEAR_PENDING");
        }

        if (msg.type === "YOUDOYOU_EXT_OPEN_IMPORT") {
          setRoom("jobs");
          setLinkedInModalOpen(true);
        }

        if (msg.type === "YOUDOYOU_EXT_OPEN_INBOX") {
          setRoom("pipeline");
          setInboxModalOpen(true);
        }
      }
    };

    window.addEventListener("message", handleExtensionMessage);
    const connect = () => postToExtension("YOUDOYOU_WEB_PING");
    window.addEventListener("youdoyou:available", connect);
    connect();
    const retryTimer = setTimeout(connect, 600);

    return () => {
      window.removeEventListener("message", handleExtensionMessage);
      window.removeEventListener("youdoyou:available", connect);
      clearTimeout(retryTimer);
    };
  }, [authLoaded, accountLoadFailed, extensionAllowed, user, postToExtension, showToast, storeSavedJobs, loadAccountJobs]);

  // Boot: Check Supabase session + cloud vault OR demo state
  useEffect(() => {
    let active = true;
    const loadBrowserData = (userId: string | null, privateAccess = false) => {
      ownerRef.current = userId;
      openStudioStorage(userId);
      setAiSettings(loadAiSettings());
      const storedLinkedIn = loadLinkedInQueue();
      for (const item of storedLinkedIn) {
        knownLinkedInKeysRef.current.add(linkedInJobKey(item));
      }
      setLinkedInQueue((prev) => mergeLinkedInQueues(prev, storedLinkedIn));

      const storedInbox = privateAccess ? loadInboxCaptures() : [];
      if (!privateAccess) {
        saveInboxCaptures([]);
        clearApplicationData();
        sessionFlag(PENDING_LINKEDIN_IMPORT_KEY, null);
        sessionFlag(PENDING_INBOX_IMPORT_KEY, null);
      }
      for (const item of storedInbox) {
        if (item?.id) knownInboxIdsRef.current.add(item.id);
      }
      setCapturedInbox((prev) => mergeInboxCaptures(prev, storedInbox));

      const urlParams = new URLSearchParams(window.location.search);
      const urlAuthErr = urlParams.get("auth_error");
      let urlMutated = false;
      if (urlAuthErr) {
        setAuthError(urlAuthErr);
        urlParams.delete("auth_error");
        urlMutated = true;
      }
      if (urlParams.get("import") === "linkedin") {
        const jobId = urlParams.get("jobId") || "";
        if (privateAccess) {
          sessionFlag(PENDING_LINKEDIN_IMPORT_KEY, jobId || "1");
        }
        urlParams.delete("import");
        urlParams.delete("jobId");
        urlMutated = true;
      } else if (urlParams.get("import") === "inbox") {
        if (privateAccess) sessionFlag(PENDING_INBOX_IMPORT_KEY, "1");
        urlParams.delete("import");
        urlMutated = true;
      }
      if (urlMutated) {
        const nextSearch = urlParams.toString();
        window.history.replaceState(
          {},
          "",
          nextSearch ? `/?${nextSearch}` : "/"
        );
      }

      setDemoBypass(!userId && sessionFlag(DEMO_BYPASS_KEY) === "1");
    };

    const init = async () => {
      let loadFailed = false;
      try {
        const res = await fetch("/api/vault", { cache: "no-store" });
        if (!res.ok) {
          if (!active) return;
          if (res.status === 401) loadBrowserData(null);
          else loadFailed = true;
        } else {
          const data = (await res.json()) as {
            authenticated: boolean;
            extensionAllowed?: boolean;
            morning?: { ready?: ApplicationWorkspace[]; recent?: string[]; unavailable?: boolean };
            user: AuthUserInfo | null;
            vault?: {
              onboardingCompleted: boolean;
              masterResume: MasterResume | null;
              boardCards: BrainDumpCard[];
              updatedAt: string | null;
            };
            version: string;
            nextOffset: number | null;
            workspaces: ApplicationWorkspace[];
            lizMemory?: LizMemoryEntry[];
          };

          if (!active) return;

          if (data.authenticated && data.user?.id) {
            const privateAccess = EXTENSION_ENABLED && data.extensionAllowed === true;
            loadBrowserData(data.user.id, privateAccess);
            const realJobs = await loadVaultJobs({ ...data, user: data.user });
            if (!active) return;
            if (!data.vault || !Array.isArray(data.lizMemory)) throw new Error("Incomplete vault.");
            const completed = Boolean(data.vault.onboardingCompleted);
            const resume = data.vault.masterResume ?? createBlankMaster(data.user);
            const cards = data.vault.boardCards.length || !data.vault.masterResume
              ? data.vault.boardCards
              : masterResumeToBoardCards(resume);
            const memory = sanitizeLizMemory(data.lizMemory);
            vaultSyncRef.current = new VaultSync(data.user.id, data.version, {
              onboardingCompleted: completed,
              masterResume: resume,
              boardCards: cards,
              workspaces: realJobs,
              lizMemory: memory,
            });
            // Only the server can grant private access. Never infer it from a local owner or installation.
            extensionOwnerRef.current = privateAccess ? data.user.id : null;
            setExtensionAllowed(privateAccess);
            setUser(data.user);
            setDemoBypass(false);
            setOnboardingCompleted(completed);
            setCloudSavedAt(data.vault.updatedAt);
            setMaster(resume);
            setBoardCards(cards);
            const fresh = newAlertJobs(realJobs, data.morning?.ready, data.morning?.recent);
            const jobs = fresh.length ? [...fresh, ...realJobs] : realJobs;
            setMorningIds(fresh.map(job => job.id));
            setWorkspaces(jobs);
            setActiveId(jobs[0]?.id || "");
            setRoom(jobs.length > 0 ? "jobs" : "board");
            setLizMemory(memory);

            if (!completed) {
              setOnboardingOpen(true);
            }
            cloudReadyRef.current = true;
            void loadAccountJobs();
            consumePendingLinkedInImport();
          } else if (data.authenticated === false) {
            loadBrowserData(null);
            // INTERACTIVE DEMO MODE: Keeps Maya Chen + 3 rich sample jobs for LinkedIn browsers
            const loadedMaster = loadMasterResume(DEMO_MASTER_RESUME);
            const loadedWs = loadWorkspaces(DEMO_WORKSPACES);
            setMaster(loadedMaster);
            setWorkspaces(loadedWs);
            setActiveId(loadedWs[0]?.id || DEMO_WORKSPACES[0].id);
            setLizMemory(loadLizMemory(null));
            try {
              const savedBoard = studioStorage()?.getItem(BOARD_STORAGE_KEY);
              if (savedBoard) {
                const parsed = JSON.parse(savedBoard) as BrainDumpCard[];
                if (Array.isArray(parsed) && parsed.length > 0) {
                  setBoardCards(parsed);
                }
              }
            } catch {
              // keep demo cards
            }
          } else loadFailed = true;
        }
      } catch {
        loadFailed = true;
      } finally {
        if (active && !leavingRef.current && loadFailed) {
          setAccountLoadFailed(true);
        } else if (active && !leavingRef.current) {
          setAuthLoaded(true);
          void refreshQuota();
        }
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, [refreshQuota, consumePendingLinkedInImport, loadAccountJobs]);

  useEffect(() => {
    if (!authLoaded || leavingRef.current || (!user && !demoBypass)) return;
    saveAiSettings(aiSettings);
  }, [aiSettings, authLoaded, demoBypass, user]);

  const latestVaultRef = useRef({
    onboardingCompleted,
    master,
    boardCards,
    workspaces,
    lizMemory,
    user,
  });
  useEffect(() => {
    latestVaultRef.current = {
      onboardingCompleted,
      master,
      boardCards,
      workspaces,
      lizMemory,
      user,
    };
  }, [onboardingCompleted, master, boardCards, workspaces, lizMemory, user]);

  const reportVaultError = useCallback((err: unknown) => {
    const conflict = err instanceof VaultError && (err.status === 409 || err.status === 401);
    setVaultSaveStatus("error");
    setVaultProblem({
      conflict,
      message: conflict
        ? "The account or saved version changed. Saving is paused. Reloading discards this tab’s unsaved edits."
        : err instanceof VaultError ? err.message : "Couldn’t save your edits. Check your connection and retry.",
    });
  }, []);

  const flushVaultSave = useCallback(
    async (
      override?: {
        masterResume?: MasterResume;
        boardCards?: BrainDumpCard[];
        onboardingCompleted?: boolean;
      },
      options?: { keepalive?: boolean }
    ) => {
      if (leavingRef.current) return;
      const snap = latestVaultRef.current;
      const nextMaster = override?.masterResume ?? snap.master;
      const nextCards = override?.boardCards ?? snap.boardCards;
      const nextOnboard =
        override?.onboardingCompleted ?? snap.onboardingCompleted;

      if (!snap.user) {
        saveMasterResume(nextMaster);
        saveWorkspaces(snap.workspaces);
        try {
          studioStorage()?.setItem(
            BOARD_STORAGE_KEY,
            JSON.stringify(nextCards)
          );
        } catch {
          // ignore
        }
        setVaultSaveStatus("saved");
        return;
      }

      const sync = vaultSyncRef.current;
      if (!cloudReadyRef.current || sync?.ownerId !== snap.user.id) return;
      if (!options?.keepalive) setVaultSaveStatus("saving");
      try {
        const savedAt = await sync.save({
          onboardingCompleted: nextOnboard,
          masterResume: nextMaster,
          boardCards: nextCards,
          workspaces: snap.workspaces,
          lizMemory: snap.lizMemory,
        }, options?.keepalive);
        if (!cloudReadyRef.current || sync !== vaultSyncRef.current) return;
        if (savedAt) setCloudSavedAt(savedAt);
        setVaultProblem(null);
        setVaultSaveStatus("saved");
      } catch (err) {
        if (err instanceof VaultError && err.status === 401) return endSession();
        if (cloudReadyRef.current && sync === vaultSyncRef.current) reportVaultError(err);
      }
    },
    [reportVaultError, endSession]
  );

  // Flush pending edits cleanly if user closes tab or refreshes within debounce window
  useEffect(() => {
    const handleHide = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void flushVaultSave(undefined, { keepalive: true });
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") handleHide();
    };
    const warnOnExit = (event: BeforeUnloadEvent) => {
      const snap = latestVaultRef.current;
      if (cloudReadyRef.current && vaultSyncRef.current?.hasChanges({ ...snap, masterResume: snap.master })) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warnOnExit);
    window.addEventListener("pagehide", handleHide);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("beforeunload", warnOnExit);
      window.removeEventListener("pagehide", handleHide);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [flushVaultSave]);

  // Keep guest demo edits in this tab.
  useEffect(() => {
    if (!authLoaded || leavingRef.current || (!user && !demoBypass)) return;

    saveLizMemory(lizMemory, user?.id || null);

    if (!user) {
      saveMasterResume(master);
      saveWorkspaces(workspaces);
      try {
        studioStorage()?.setItem(
          BOARD_STORAGE_KEY,
          JSON.stringify(boardCards)
        );
      } catch {
        // ignore
      }
      const frame = window.requestAnimationFrame(() =>
        setVaultSaveStatus("saved")
      );
      return () => window.cancelAnimationFrame(frame);
    }

    if (!cloudReadyRef.current || vaultProblem?.conflict) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void flushVaultSave();
    }, 700);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [
    authLoaded,
    demoBypass,
    user,
    onboardingCompleted,
    master,
    boardCards,
    workspaces,
    lizMemory,
    vaultProblem?.conflict,
    flushVaultSave,
  ]);

  const handleSignInGoogle = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAuthError("Google Auth is not configured in this environment.");
      return;
    }
    setSigningIn(true);
    setAuthError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setAuthError(error.message);
      setSigningIn(false);
    }
  };

  const finishSignOut = async () => {
    setSignOutStep(null);
    endSession(false);
    setSignOutFailed(false);
    try {
      const client = getSupabaseBrowserClient();
      if (!client || (await client.auth.signOut()).error) {
        setSignOutFailed(true);
        return;
      }
      window.location.replace("/");
    } catch {
      setSignOutFailed(true);
    }
  };

  const handleSignOut = async () => {
    if (leavingRef.current || signOutStep) return;
    const sync = vaultSyncRef.current;
    const dirty = () => {
      const snapshot = latestVaultRef.current;
      return sync?.hasChanges({ ...snapshot, masterResume: snapshot.master });
    };
    // Only an intentional sign-out can wait. Auth loss or an account switch
    // must still retire the previous session immediately.
    if (sync && cloudReadyRef.current && dirty()) {
      setAccountModalOpen(false);
      setSignOutStep("saving");
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          flushVaultSave(),
          new Promise<void>(resolve => { timer = setTimeout(resolve, 8000); }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (leavingRef.current || vaultSyncRef.current !== sync) return;
      if (dirty()) {
        setSignOutStep("unsaved");
        return;
      }
    }
    await finishSignOut();
  };

  const handleExportAllData = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      app: "YouDoYou",
      userEmail: user?.email || "demo",
      masterResume: master,
      masterResumeMarkdown: masterResumeToMarkdown(master),
      youDoYouCanvasCards: boardCards,
      workspaces,
      savedLinkedInJobs: linkedInQueue,
      realTalkLizMemory: lizMemory,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `youdoyou-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("ok", "Exported all your career data as JSON.");
  };

  const removeAccountData = async (deleteLogin: boolean) => {
    if (!cloudReadyRef.current || leavingRef.current) return;
    stopSaving();
    try {
      const sync = vaultSyncRef.current;
      if (!user || !sync || sync.ownerId !== user.id) throw new Error("Reload your account first.");
      if (!deleteLogin) {
        await sync.wipe();
        vaultSyncRef.current = null;
        endSession();
        return;
      }
      const res = await fetch("/api/account/delete", { method: "POST", headers: { "X-YouDoYou-Owner": user.id } });
      if (res.status === 401) return endSession();
      const result = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !result.ok) throw new Error(result.error);
      endSession();
    } catch (error) {
      if (leavingRef.current) return;
      cloudReadyRef.current = true;
      showToast("error", error instanceof Error && error.message
        ? error.message
        : "Could not confirm deletion. Please try again.");
    }
  };

  const handleWipeData = async () => {
    if (user) return removeAccountData(false);
    clearStudioStorage();
    disconnectExtension(null);
    openStudioStorage(null);
    setAiSettings(loadAiSettings());
    setMaster(createBlankMaster());
    setBoardCards([]);
    setWorkspaces([]);
    setLinkedInQueue([]);
    setCapturedInbox([]);
    setLastFoldSummary(null);
    setLizMemory([]);
    setActiveId("");
    setOnboardingCompleted(false);
    setAccountModalOpen(false);
    setRoom("board");
    setOnboardingOpen(true);
    showToast(
      "ok",
      "Wiped clean—you are starting from a true blank slate."
    );
  };

  const handleDeleteAccount = () => removeAccountData(true);

  const activeWorkspace =
    workspaces.find((w) => w.id === activeId) || workspaces[0] || null;

  const liveBoardNotes = useMemo(
    () => serializeLiveBoardNotes(boardCards),
    [boardCards]
  );

  const hasScoringEvidence = Boolean(
    liveBoardNotes.length || master.experience.length || master.projects?.length ||
    master.coreCompetencies?.length || master.education?.length ||
    master.certifications?.length || master.summary?.trim()
  );

  const currentMasterHash = useMemo(
    () => computeMasterFingerprint(master, liveBoardNotes),
    [master, liveBoardNotes]
  );

  const activeFlaggedCount = useMemo(() => {
    if (!activeWorkspace) return 0;
    const html = renderAtsCvHtml(master, activeWorkspace.tailored, template, {
      title: activeWorkspace.job.title,
      company: activeWorkspace.job.company,
    });
    const lint = runAtsLint(
      master,
      activeWorkspace.tailored,
      html,
      []
    );
    return lint.flaggedItems?.length || 0;
  }, [activeWorkspace, master, template]);

  const handleUpdateWorkspace = useCallback((next: ApplicationWorkspace) => {
    setWorkspaces((prev) =>
      prev.map((w) => (w.id === next.id ? recordWorkspaceChange(w, next) : w))
    );
  }, []);

  const handleFindDirectLink = async (
    ws: ApplicationWorkspace,
    options?: { silentNoMatch?: boolean }
  ): Promise<DirectApplySearchResult | null> => {
    try {
      const res = await requestAi("find-direct-link", aiSettings, {
        title: ws.job.title,
        company: ws.job.company,
        location: ws.job.location,
        salaryRange: ws.job.salaryRange,
        rawText: ws.job.rawText,
        existingUrl: ws.job.url,
      });

      const json = (await res.json()) as DirectApplySearchResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Could not search for direct apply link.");
      }

      if (json.bestMatch) {
        const now = new Date().toISOString();
        setWorkspaces((prev) =>
          prev.map((item) =>
            item.id === ws.id
              ? recordWorkspaceChange(item, {
                  ...item,
                  job: {
                    ...item.job,
                    directApplyUrl: json.bestMatch?.url,
                    directApplySource: json.bestMatch?.domain,
                    directApplyCheckedAt: now,
                    ...json.facts,
                  },
                  updatedAt: now,
                })
              : item
          )
        );
        showToast(
          "ok",
          options?.silentNoMatch
            ? `Direct company apply link found automatically on ${json.bestMatch.domain} — ready in Step 3.`
            : `Found direct apply link on ${json.bestMatch.domain} — ready to submit directly.`
        );
      } else if (!options?.silentNoMatch) {
        showToast(
          "ok",
          `No indexed direct posting found for ${ws.job.company}—use the Google Search link in the Submit panel.`
        );
      }

      return json;
    } catch (err) {
      if (!options?.silentNoMatch) {
        showToast(
          "error",
          err instanceof Error
            ? err.message
            : "Could not search for direct apply link."
        );
      }
      return null;
    }
  };

  const handleDeleteWorkspace = (id: string) => {
    setWorkspaces((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (activeId === id) setActiveId(next[0]?.id || "");
      return next;
    });
  };

  const handleEvaluateJob = async (
    job: JobPosting,
    initialRelationship?: JobRelationship,
    importedWs?: ApplicationWorkspace,
    background=false
  ): Promise<string | null> => {
    if (!hasScoringEvidence) {
      showToast(
        "error",
        "Upload your resume or add notes to the Notes board first so we can score honestly against your background."
      );
      if(!background) setOnboardingOpen(true);
      return null;
    }

    if(!background){
    setEvalProgressMode("evaluate");
    setEvalProgressJobLabel(
      job.company && job.company !== "Target Company"
        ? `${job.company} · ${job.title}`
        : job.title && job.title !== "Evaluated Role"
        ? job.title
        : "Job Posting"
    );
    setIsEvaluating(true);
    }
    try {
      const res = await requestAi("evaluate", aiSettings, {
        scoreOnly:true,
        masterResume: master,
        liveBoardNotes,
        job,
      });

      const rawBody = await res.text();
      let json: {
        resumePending?: boolean;
        jobParsed?: Partial<JobPosting>;
        evaluation?: EvaluationReport;
        tailored?: TailoredResumeResult;
        modelUsed?: string;
        providerUsed?: string;
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "The evaluation timed out. Try a shorter job description."
            : `Evaluation failed (HTTP ${res.status}): ${rawBody.slice(0, 180)}`
        );
      }

      if (!res.ok || !json.evaluation || !json.tailored) {
        if (!background && (res.status === 429 || res.status === 503)) {
          setAccountInitialTab("ai");
          setAccountModalOpen(true);
        }
        throw new Error(json.error || `Evaluation failed (HTTP ${res.status}).`);
      }

      if (leavingRef.current) return null;
      const mergedJob: JobPosting = {
        ...job,
        title: json.jobParsed?.title || job.title,
        company: json.jobParsed?.company || job.company,
        location: json.jobParsed?.location || job.location,
        salaryRange: json.jobParsed?.salaryRange || job.salaryRange,
      };

      const evaluatedAt = new Date().toISOString();
      let history = appendStatusHistory([], {
        type: "evaluated",
        label: `Evaluated ${json.evaluation.overallScore.toFixed(1)}/5 (${json.evaluation.verdict.replaceAll("_", " ")})`,
        timestamp: evaluatedAt,
      });

      if (initialRelationship) {
        const contactNames = initialRelationship.contacts
          .map((c) => c.name)
          .filter(Boolean)
          .slice(0, 3);
        const detail =
          contactNames.length > 0
            ? `${contactNames.join(", ")}${
                initialRelationship.routingNote
                  ? ` · ${initialRelationship.routingNote}`
                  : ""
              }`
            : initialRelationship.routingNote;
        history = appendStatusHistory(history, {
          type: "contact_added",
          label:
            initialRelationship.contacts.length > 0
              ? `Auto-captured ${initialRelationship.contacts.length} LinkedIn contact${
                  initialRelationship.contacts.length === 1 ? "" : "s"
                }`
              : "Auto-captured LinkedIn network path",
          detail,
          timestamp: evaluatedAt,
        });
      }

      const scoredWs: ApplicationWorkspace = {
        id: "ws-" + crypto.randomUUID(),
        resumePending: json.resumePending === true,
        isDemo: false,
        job: mergedJob,
        evaluation: json.evaluation,
        tailored: json.tailored,
        trackerStatus:
          json.evaluation.verdict === "skip" ? "skipped" : "evaluated",
        checklist: {
          reviewedScorecard: false,
          verifiedZeroFabrications: false,
          checkedAtsLint: false,
          reviewedCoverNote: false,
          readyToPressSubmitMyself: false,
        },
        notes: "",
        createdAt: evaluatedAt,
        updatedAt: evaluatedAt,
        evaluatedMasterHash: currentMasterHash,
        ...(initialRelationship ? { relationship: initialRelationship } : {}),
        statusHistory: history,
        aiMeta: json.providerUsed && json.modelUsed
          ? { provider: json.providerUsed, model: json.modelUsed, mode: aiSettings.mode }
          : undefined,
      };

      const newWs = importedWs
        ? keepTrackerRecord(scoredWs, importedWs)
        : scoredWs;

      setWorkspaces((prev) =>
        importedWs
          ? prev.map((w) =>
              w.id === importedWs.id ? keepTrackerRecord(scoredWs, w) : w
            )
          : [newWs, ...prev]
      );
      if(background) return newWs.id;
      setActiveId(newWs.id);
      setRoom("jobs");
      setJobStage("scorecard");
      showToast(
        "ok",
        initialRelationship
          ? `Scored ${mergedJob.company} ${json.evaluation.overallScore.toFixed(1)}/5 · Warm LinkedIn path pre-loaded.`
          : `Scored ${mergedJob.company} ${json.evaluation.overallScore.toFixed(1)}/5.`
      );

      // A second hosted action requires an explicit request.
      return newWs.id;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not evaluate posting."
      );
      return null;
    } finally {
      if(!background) setIsEvaluating(false);
    }
  };

  const handleRefreshWorkspace = async (
    ws: ApplicationWorkspace,
    scope: WorkspaceRefreshScope,
    userNote?: string,
    overrideMaster?: MasterResume,
    overrideLiveBoardNotes?: string[],
    openDraft = false
  ): Promise<void> => {
    const masterToUse = overrideMaster || master;
    const notesToUse = overrideLiveBoardNotes || liveBoardNotes;
    const hashAfter = computeMasterFingerprint(masterToUse, notesToUse);

    setEvalProgressMode(scope);
    setEvalProgressJobLabel(`${ws.job.company} · ${ws.job.title}`);
    setIsRefreshingWorkspace(true);
    try {
      const res = await requestAi("refresh-workspace", aiSettings, {
        scope,
        scoreOnly:ws.resumePending===true && scope==="delta_rescore",
        masterResume: masterToUse,
        liveBoardNotes: notesToUse,
        job: ws.job,
        existingEvaluation: ws.evaluation,
        existingTailored: ws.tailored,
        userNote,
      });

      const rawBody = await res.text();
      let json: {
        evaluation?: EvaluationReport;
        tailored?: TailoredResumeResult;
        changeSummary?: string;
        modelUsed?: string;
        providerUsed?: string;
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "Refresh timed out (504). Please try again with a shorter posting."
            : `Refresh failed (HTTP ${res.status}): ${rawBody.slice(0, 180)}`
        );
      }


      if (!res.ok || !json.evaluation || !json.tailored) {
        if (res.status === 429 || res.status === 503) {
          setAccountInitialTab("ai");
          setAccountModalOpen(true);
        }
        throw new Error(json.error || `Refresh failed (HTTP ${res.status}).`);
      }

      const prevScore = ws.evaluation.overallScore;
      const nextScore = json.evaluation.overallScore;
      const nowIso = new Date().toISOString();
      const refreshDelta = Math.round((nextScore - prevScore) * 10) / 10;
      const refreshLabel =
        scope === "delta_rescore"
          ? refreshDelta === 0
            ? `Updated score (${nextScore.toFixed(1)}/5) & rewrote resume`
            : `Updated score ${prevScore.toFixed(1)} → ${nextScore.toFixed(1)}/5 (${
                refreshDelta > 0
                  ? `+${refreshDelta.toFixed(1)}`
                  : refreshDelta.toFixed(1)
              })`
          : "Rewrote tailored resume from updated résumé";

      const updatedWs: ApplicationWorkspace = {
        ...ws,
        resumePending:ws.resumePending===true && scope==="delta_rescore",
        evaluation: json.evaluation,
        tailored: json.tailored,
        previousOverallScore:
          scope === "delta_rescore" ? prevScore : ws.previousOverallScore,
        evaluatedMasterHash: hashAfter,
        lastRefreshedAt: nowIso,
        updatedAt: nowIso,
        statusHistory: appendStatusHistory(ws.statusHistory, {
          type: scope === "delta_rescore" ? "rescored" : "resume_rewritten",
          label: refreshLabel,
          detail: json.changeSummary,
          timestamp: nowIso,
        }),
        aiMeta: scope === "resume_only" ? ws.aiMeta
          : json.providerUsed && json.modelUsed
            ? { provider: json.providerUsed, model: json.modelUsed, mode: aiSettings.mode }
            : undefined,
      };

      setWorkspaces((prev) =>
        prev.map((item) => (item.id === ws.id ? updatedWs : item))
      );

      if (openDraft && !leavingRef.current) { setActiveId(ws.id); setJobStage("tailor"); }
      if (scope === "delta_rescore") {
        const delta = Math.round((nextScore - prevScore) * 10) / 10;
        const deltaText =
          delta === 0
            ? `${nextScore.toFixed(1)}/5`
            : `${prevScore.toFixed(1)} → ${nextScore.toFixed(1)}/5 (${
                delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)
              })`;
        showToast(
          "ok",
          `Updated score (${deltaText}): ${json.changeSummary || "Resume & gaps updated."}`
        );
      } else {
        showToast(
          "ok",
          json.changeSummary || "Tailored resume rewritten from your updated résumé."
        );
      }
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not refresh workspace."
      );
    } finally {
      setIsRefreshingWorkspace(false);
    }
  };

  const makeResume = async (ws: ApplicationWorkspace) => {
    if (isRefreshingWorkspace) return;
    if (!ws.resumePending) {
      setJobStage("tailor");
      return;
    }
    await handleRefreshWorkspace(ws,"resume_only",undefined,master,liveBoardNotes,true);
  };

  const handleAddProofAndRescore = async (
    ws: ApplicationWorkspace,
    proofText: string
  ): Promise<void> => {
    const cleanProof = proofText.trim();
    if (!cleanProof) return;

    const draftCard: Partial<BrainDumpCard> = {
      tag: "win",
      title: "Applicant clarification",
      text: cleanProof,
    };
    const slot = findNonOverlappingSlot(boardCards, draftCard, 2);

    const newCard: BrainDumpCard = {
      id: `proof-${Date.now()}`,
      tag: "win",
      title: "Applicant clarification",
      text: cleanProof,
      x: slot.x,
      y: slot.y,
      z: boardCards.reduce((acc, c) => Math.max(acc, c.z || 1), 1) + 1,
      createdAt: new Date().toISOString(),
      source: "user_note",
      folded: false,
    };

    const nextCards = [...boardCards, newCard];
    setBoardCards(nextCards);

    const nextMaster = master;
    const nextLiveBoardNotes = serializeLiveBoardNotes(nextCards);
    await handleRefreshWorkspace(
      ws,
      "delta_rescore",
      cleanProof,
      nextMaster,
      nextLiveBoardNotes
    );
  };

  const appendVerifiedCanvasNote = (
    cards: BrainDumpCard[],
    line: string
  ): BrainDumpCard[] => {
    const clean = line.trim();
    if (!clean) return cards;
    const CARD_TITLE = "Verified Skills & Live Resume Edits";
    const existingIdx = cards.findIndex((c) => !isVoiceTranscriptCard(c) && c.title === CARD_TITLE);
    if (existingIdx !== -1) {
      const existing = cards[existingIdx];
      if (existing.text.toLowerCase().includes(clean.toLowerCase())) {
        return cards;
      }
      return cards.map((c, idx) =>
        idx === existingIdx
          ? {
              ...c,
              text: c.text.trim() ? `${c.text.trim()}\n• ${clean}` : `• ${clean}`,
            }
          : c
      );
    }

    const draft: Partial<BrainDumpCard> = {
      tag: "win",
      title: CARD_TITLE,
      text: `• ${clean}`,
    };
    const slot = findNonOverlappingSlot(cards, draft, 2);
    return [
      ...cards,
      {
        id: `verified-edits-${Date.now()}`,
        tag: "win",
        title: CARD_TITLE,
        text: `• ${clean}`,
        x: slot.x,
        y: slot.y,
        z: cards.reduce((acc, c) => Math.max(acc, c.z || 1), 1) + 1,
        createdAt: new Date().toISOString(),
        source: "user_note",
        folded: false,
      },
    ];
  };

  const handleSaveLiveEditToMaster = (
    ws: ApplicationWorkspace,
    payload: LiveEditMasterSyncPayload
  ) => {
    const draft=payload.tailored;
    const selected = confirmationOptions(master, draft).filter(option =>
      payload.section === "all"
        ? payload.confirmedKeys?.includes(option.key)
        : option.kind === payload.section && option.text === payload.text?.trim() &&
          option.roleId === payload.expId
    );
    if (!selected.length) {
      showToast("error", "No matching edits. Review this role in your master résumé first.");
      return;
    }
    const nextMaster = confirmFacts(master, draft, selected.map(s => s.key));
    const nextCards = selected.reduce((cards, entry) =>
      appendVerifiedCanvasNote(cards, entry.label + " — " + entry.text), boardCards);
    setMaster(nextMaster);
    setBoardCards(nextCards);
    handleUpdateWorkspace({
      ...ws,
      tailored:draft,
      evaluatedMasterHash: computeMasterFingerprint(nextMaster, serializeLiveBoardNotes(nextCards)),
      updatedAt: new Date().toISOString(),
    });
    showToast("ok", "Saved your confirmed edits to the master résumé and canvas.");
  };

  const pendingLinkedInCount = useMemo(
    () => linkedInQueue.filter((j) => !j.evaluatedWorkspaceId).length,
    [linkedInQueue]
  );

  const pendingInboxCount = useMemo(
    () => capturedInbox.filter((m) => !m.processed).length,
    [capturedInbox]
  );

  const handleEvaluateSavedLinkedInJob = async (
    saved: SavedLinkedInJob,
    background=false
  ): Promise<boolean> => {
    let initialRelationship: JobRelationship | undefined;
    const rawContacts = saved.contacts || [];
    const hasNetwork =
      rawContacts.length > 0 ||
      (saved.connectionsCount || 0) > 0 ||
      (saved.alumniCount || 0) > 0 ||
      Boolean(saved.connectionsSummary?.trim());

    if (hasNetwork) {
      const nowMs = Date.now();
      const mappedContacts: JobContact[] = rawContacts
        .filter((c) => c?.name?.trim())
        .map((c, idx) => ({
          id: `li-c-${nowMs}-${idx}`,
          name: c.name.trim(),
          role: (c.role || "Team member").trim(),
          relationship: (
            c.relationship ||
            (c.degree ? `${c.degree} LinkedIn connection` : "LinkedIn Hiring Team")
          ).trim(),
          ...(c.linkedinUrl?.trim() ? { linkedinUrl: c.linkedinUrl.trim() } : {}),
          ...(c.isRecruiter ? { isRecruiter: true } : {}),
        }));

      const hasDirectRecruiter = rawContacts.some(
        (c) => c.isRecruiter && c.degree === "1st"
      );
      const summaryParts: string[] = [];
      if (saved.connectionsSummary?.trim()) {
        summaryParts.push(saved.connectionsSummary.trim());
      } else {
        if ((saved.connectionsCount || 0) > 0) {
          summaryParts.push(
            `${saved.connectionsCount} LinkedIn connection${
              saved.connectionsCount === 1 ? "" : "s"
            } at ${saved.company}`
          );
        }
        if ((saved.alumniCount || 0) > 0) {
          summaryParts.push(
            `${saved.alumniCount} school/company alumni`
          );
        }
      }

      initialRelationship = {
        warmth: hasDirectRecruiter ? "recruiter_active" : "warm_contact",
        contacts: mappedContacts,
        routingNote:
          summaryParts.join(" · ") ||
          `Captured from LinkedIn job page at ${saved.company}.`,
      };
    }

    const workspaceId = await handleEvaluateJob(
      {
        id: saved.id,
        title: saved.title,
        company: saved.company,
        location: saved.location,
        salaryRange: saved.salaryRange || "Not listed",
        url: saved.url || undefined,
        sourceAts: "linkedin",
        rawText:
          saved.rawText ||
          `${saved.title} at ${saved.company}\nLocation: ${saved.location}\nURL: ${saved.url}`,
        fetchedAt: saved.savedAt || new Date().toISOString(),
        livenessStatus: "active",
      },
      initialRelationship,undefined,background
    );

    if (workspaceId) {
      const now = new Date().toISOString();
      setLinkedInQueue((prev) =>
        prev.map((item) =>
          item.id === saved.id
            ? { ...item, importedAt: item.importedAt || now, evaluatedWorkspaceId: workspaceId }
            : item
        )
      );
      void storeSavedJobs([
        {
          ...saved,
          importedAt: saved.importedAt || now,
          evaluatedWorkspaceId: workspaceId,
        },
      ]);
      postToExtension("YOUDOYOU_WEB_MARK_IMPORTED", {
        ids: [saved.id],
        workspaceMap: { [saved.id]: workspaceId },
      });
      if (highlightedLinkedInId === saved.id) {
        setHighlightedLinkedInId(null);
      }
      return true;
    }
    return false;
  };

  const scoreSavedJobs = async () => {
    if (batchId.current || !user || !cloudReadyRef.current || !pendingLinkedInCount) return;
    if (!hasScoringEvidence) {
      showToast("error","Add your résumé before scoring saved jobs.");
      return;
    }
    const controller=new AbortController();
    batchId.current=controller;
    setLinkedInModalOpen(false);
    const active=()=>!controller.signal.aborted && !leavingRef.current &&
      ownerRef.current===user.id && cloudReadyRef.current;
    setBatchProgress("Checking today's allowance…");
    try {
      let allowance=30;
      if(aiSettings.mode!=="byok") {
        const res=await fetch("/api/quota",{cache:"no-store",signal:AbortSignal.timeout(8000)});
        if(!res.ok) throw new Error();
        const info=await res.json();
        if(!info.hostedKeyAvailable) {
          showToast("error","Hosted AI is unavailable. No new scores were started.");
          return;
        }
        allowance=Math.min(info.remaining,info.globalRemaining);
      }
      const update=(n:number)=>setBatchProgress(n+" of "+pendingLinkedInCount+" saved jobs scored");
      update(0);
      const {reason,complete}=await scoreBatch(linkedInQueue,allowance,
        job=>handleEvaluateSavedLinkedInJob(job,true),active,update);
      if(leavingRef.current||reason==="refused") return;
      const detail=reason==="limit"?" Today’s allowance is used up. The rest are still saved.":
        reason==="stopped"?" Stopped. Remaining jobs are still saved.":"";
      showToast("ok",complete+" saved jobs scored."+detail);
    } catch {
      showToast("error","Could not check your allowance. Your jobs are still saved.");
    } finally {
      batchId.current=null;
      setBatchProgress("");
    }
  };

  const dropSavedJobs = async (gone: SavedLinkedInJob[]) => {
    const keys = new Set(gone.map(linkedInJobKey));
    const keep = (item: SavedLinkedInJob) => !keys.has(linkedInJobKey(item));
    setLinkedInQueue((prev) => prev.filter(keep));
    saveLinkedInQueue(loadLinkedInQueue().filter(keep));
    if (!cloudReadyRef.current || keys.size === 0) return;
    if (!(await removeJobsFromAccount([...keys], queueRequest))) {
      showToast("error", "Could not remove that from your account. Try again.");
      void loadAccountJobs();
    }
  };

  const handleRemoveSavedLinkedInJob = (id: string) => {
    const gone = linkedInQueue.filter((item) => item.id === id);
    void dropSavedJobs(gone);
    postToExtension("YOUDOYOU_WEB_REMOVE_JOB", {
      id,
      key: gone[0] ? linkedInJobKey(gone[0]) : undefined,
    });
  };

  const handleClearEvaluatedLinkedIn = () => {
    void dropSavedJobs(linkedInQueue.filter((item) => item.evaluatedWorkspaceId));
    postToExtension("YOUDOYOU_WEB_CLEAR_IMPORTED");
  };

  const handleImportLinkedInJson = (incoming: SavedLinkedInJob[]): number => {
    const existingKeys = new Set(linkedInQueue.map(linkedInJobKey));
    const addedCount = incoming.filter(
      (j) => !existingKeys.has(linkedInJobKey(j))
    ).length;
    setLinkedInQueue((prev) => mergeLinkedInQueues(prev, incoming));
    void storeSavedJobs(incoming);
    return addedCount || incoming.length;
  };

  const handleFileInboxComms = useCallback(
    (workspaceId: string, item: InboxParsedItem) => {
      const target = workspaces.find((w) => w.id === workspaceId);
      if (!target) {
        showToast("error", "Could not find the selected workspace in your Pipeline.");
        return;
      }

      const now = new Date().toISOString();
      const entry: JobActivityEntry = {
        id: `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: now,
        channel: item.channel,
        ...(item.contact?.name ? { contactName: item.contact.name } : {}),
        summary: item.summary,
        rawContent: item.rawExcerpt,
      };

      const existingRel: JobRelationship = target.relationship || {
        warmth: "cold",
        contacts: [],
      };
      let nextContacts = [...existingRel.contacts];
      if (item.contact?.name?.trim()) {
        const needle = item.contact.name.trim().toLowerCase();
        const emailNeedle = item.contact.email?.trim().toLowerCase();
        const already = nextContacts.some(
          (c) =>
            c.name.trim().toLowerCase() === needle ||
            (emailNeedle && c.email?.trim().toLowerCase() === emailNeedle)
        );
        if (!already) {
          nextContacts = [
            ...nextContacts,
            {
              id: `inbox-c-${Date.now()}`,
              name: item.contact.name.trim(),
              role: (item.contact.role || "Recruiter / Contact").trim(),
              relationship: (
                item.contact.relationship || "Logged via Inbox Agent"
              ).trim(),
              ...(item.contact.email?.trim()
                ? { email: item.contact.email.trim() }
                : {}),
              ...(item.contact.linkedinUrl?.trim()
                ? { linkedinUrl: item.contact.linkedinUrl.trim() }
                : {}),
              ...(item.contact.isRecruiter ? { isRecruiter: true } : {}),
            },
          ];
        }
      }

      const nextWarmth: RelationshipWarmth =
        item.suggestedWarmth &&
        WARMTH_RANK[item.suggestedWarmth] > WARMTH_RANK[existingRel.warmth]
          ? item.suggestedWarmth
          : existingRel.warmth;

      const nextTrackerStatus = item.suggestedStatus || target.trackerStatus;

      handleUpdateWorkspace({
        ...target,
        trackerStatus: nextTrackerStatus,
        relationship: {
          ...existingRel,
          warmth: nextWarmth,
          contacts: nextContacts,
        },
        activityLog: [entry, ...(target.activityLog || [])],
        updatedAt: now,
      });

      showToast(
        "ok",
        `Filed ${item.company || target.job.company} update into Comms Journal${
          item.suggestedStatus && item.suggestedStatus !== target.trackerStatus
            ? ` · Status → ${TRACKER_STATUS_LABELS[item.suggestedStatus]}`
            : ""
        }.`
      );
    },
    [workspaces, handleUpdateWorkspace, showToast]
  );

  const handleEvaluateJobLead = async (
    lead: NonNullable<InboxParsedItem["jobLead"]>
  ): Promise<boolean> => {
    const wsId = await handleEvaluateJob({
      id: `inbox-lead-${Date.now()}`,
      title: lead.title,
      company: lead.company,
      location: lead.location || "See posting",
      salaryRange: lead.salaryRange || "Not listed",
      url: lead.url || undefined,
      sourceAts: lead.url?.includes("linkedin.com") ? "linkedin" : "pasted",
      rawText: lead.rawText,
      fetchedAt: new Date().toISOString(),
      livenessStatus: "active",
    });
    return Boolean(wsId);
  };

  const handleMarkCapturedProcessed = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      const idSet = new Set(ids);
      setCapturedInbox((prev) => {
        const next = prev.map((m) =>
          idSet.has(m.id) ? { ...m, processed: true } : m
        );
        saveInboxCaptures(next);
        return next;
      });
      postToExtension("YOUDOYOU_WEB_MARK_INBOX_PROCESSED", { ids });
    },
    [postToExtension]
  );

  const handleRemoveCaptured = useCallback(
    (id: string) => {
      setCapturedInbox((prev) => {
        const next = prev.filter((m) => m.id !== id);
        saveInboxCaptures(next);
        return next;
      });
      postToExtension("YOUDOYOU_WEB_REMOVE_INBOX", { id });
    },
    [postToExtension]
  );

  const handleClearCaptured = useCallback(() => {
    setCapturedInbox((prev) => {
      const next = prev.filter((m) => !m.processed);
      saveInboxCaptures(next);
      return next;
    });
    postToExtension("YOUDOYOU_WEB_CLEAR_INBOX");
  }, [postToExtension]);

  const handleBuildMaster = async (payload: {
    rawText: string;
    existingMaster?: MasterResume;
    brainDumpNotes?: string[];
    foldedCardIds?: string[];
    answers: {
      proudestWin: string;
      hardestProblem: string;
      targetRoles: string;
      nonNegotiables: string;
    };
  }): Promise<MasterResume | null> => {
    setIsBuildingMaster(true);
    try {
      const res = await requestAi("master-resume", aiSettings, {
        rawResumeText: payload.rawText,
        existingMaster: payload.existingMaster,
        brainDumpNotes: payload.brainDumpNotes,
        interviewAnswers: payload.answers,
      });

      const rawBody = await res.text();
      let json: {
        masterResume?: MasterResume;
        changeSummary?: string;
        addedStats?: {
          bulletsAdded: number;
          skillsAdded: number;
          rolesAdded: number;
          projectsAdded: number;
          certificationsAdded: number;
          targetRolesAdded: number;
        };
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "Saving your résumé took too long. Try fewer notes at once."
            : `Couldn’t save your résumé (HTTP ${res.status}).`
        );
      }


      if (!res.ok || !json.masterResume) {
        if (res.status === 429 || res.status === 503) {
          setAccountInitialTab("ai");
          setAccountModalOpen(true);
        }
        throw new Error(
          json.error || `Couldn’t build your résumé (HTTP ${res.status}).`
        );
      }

      const built = payload.existingMaster
        ? { ...json.masterResume, confirmedFacts: payload.existingMaster.confirmedFacts }
        : json.masterResume;
      const now = new Date().toISOString();
      const baseCards = payload.existingMaster
        ? markCanvasNotesFolded(
            latestVaultRef.current.boardCards,
            payload.foldedCardIds || []
          )
        : [];
      const nextBoardCards = masterResumeToBoardCards(built, baseCards, now, {
        preserveUserPositions: Boolean(payload.existingMaster),
      });

      setMaster(built);
      setBoardCards(nextBoardCards);
      setOnboardingCompleted(true);
      if (payload.existingMaster) {
        setLastFoldSummary(
          json.changeSummary || "Added your notes to My resume."
        );
      }

      // Immediately flush to Supabase / localStorage so folded changes never get lost on quick navigation
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      void flushVaultSave({
        masterResume: built,
        boardCards: nextBoardCards,
        onboardingCompleted: true,
      });

      showToast(
        "ok",
        json.changeSummary || "Your résumé and Notes board are up to date."
      );
      return built;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not build your résumé."
      );
      return null;
    } finally {
      setIsBuildingMaster(false);
    }
  };

  if (signOutFailed) {
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p>We couldn&apos;t finish signing out. Please retry before leaving this device.</p>
        <button type="button" className="ydy-tint-btn px-4 py-2" onClick={finishSignOut}>
          Retry sign-out
        </button>
      </div>
    );
  }

  if (accountLoadFailed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-canvas p-6 text-ink-1">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-hairline bg-surface-panel p-6 text-center"
        >
          <h1 className="font-display text-lg font-bold">
            We couldn&apos;t load your saved career data
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            This page hasn&apos;t changed anything in your account. Give it a
            moment, then try again.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ydy-tint-btn mt-5 inline-flex h-9 items-center justify-center rounded-[10px] px-4 text-xs font-semibold"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!authLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-canvas text-ink-1">
        <div className="flex items-center gap-3 text-xs font-semibold text-ink-2">
          <span className="nebula-dot h-3 w-3 rounded-full" />
          Loading YouDoYou Studio...
        </div>
      </div>
    );
  }

  if (!user && !demoBypass) {
    return (
      <WelcomeGate
        onSignInGoogle={() => void handleSignInGoogle()}
        onPreviewDemo={(id) => {
          const demo = PREVIEW_DEMOS[id];
          setMaster(demo.master);
          setBoardCards(buildDemoBoardCards(demo.master));
          setWorkspaces(demo.workspaces);
          setActiveId(demo.workspaces[0]?.id ?? "");
          setOnboardingCompleted(true);
          setOnboardingOpen(false);
          setRoom("jobs");
          setJobStage("scorecard");
          sessionFlag(DEMO_BYPASS_KEY, "1");
          setDemoBypass(true);
        }}
        onExploreDemo={() => {
          sessionFlag(DEMO_BYPASS_KEY, "1");
          setDemoBypass(true);
          consumePendingLinkedInImport();
        }}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  const morningJobs = workspaces.filter(w => morningIds.includes(w.id));
  const canSend = Boolean(activeWorkspace && activeFlaggedCount === 0 && !activeWorkspace.resumePending && !isRefreshingWorkspace);
  const stage = activeWorkspace?.resumePending ? "scorecard" : jobStage === "apply" && !canSend ? "tailor" : jobStage;
  const stale = Boolean(activeWorkspace && !activeWorkspace.isDemo && activeWorkspace.evaluatedMasterHash &&
    activeWorkspace.evaluatedMasterHash !== currentMasterHash);

  return (
    <div className="ydy-studio-shell ydy-workflow flex min-h-screen flex-col">
      <OnboardingWizard
        open={onboardingOpen}
        userName={user?.name || "there"}
        onBuildFromUpload={async (payload) => handleBuildMaster({...payload,existingMaster: master})}
        onLaunchVoiceInstead={() => {
          setOnboardingOpen(false);
          setRoom("board");
          setOnboardingCompleted(true);
        }}
        onComplete={() => {
          setOnboardingCompleted(true);
          setOnboardingOpen(false);
          setRoom("board");
        }}
        onSearchJobsNow={() => {
          setOnboardingCompleted(true);
          setOnboardingOpen(false);
          setRoom("jobs");
          setJobSearchOpen(true);
        }}
        onStartBlank={() => {
          setOnboardingCompleted(true);
          setOnboardingOpen(false);
          setRoom("board");
        }}
        isBuilding={isBuildingMaster}
      />

      <EvaluationProgressCard
        active={isEvaluating || isRefreshingWorkspace}
        mode={evalProgressMode}
        jobLabel={evalProgressJobLabel}
      />

      <JobSearchModal
        open={jobSearchOpen}
        master={master}
        onClose={() => setJobSearchOpen(false)}
        onEvaluateHit={async (job) => Boolean(await handleEvaluateJob(job))}
        isEvaluating={isEvaluating}
      />

      {batchProgress && (
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-2 text-sm">
          <span role="status">{batchProgress}</span>
          <button type="button" className="min-h-11 underline" onClick={()=>batchId.current?.abort()}>Stop after current jobs</button>
        </div>
      )}
      <LinkedInImportModal
        onScoreAll={user ? scoreSavedJobs : undefined}
        batchRunning={Boolean(batchProgress)}
        open={linkedInModalOpen}
        jobs={linkedInQueue}
        highlightedJobId={highlightedLinkedInId}
        isEvaluating={isEvaluating}
        onClose={() => {
          setLinkedInModalOpen(false);
          setHighlightedLinkedInId(null);
        }}
        onEvaluateSavedJob={handleEvaluateSavedLinkedInJob}
        onRemoveSavedJob={handleRemoveSavedLinkedInJob}
        onClearEvaluated={handleClearEvaluatedLinkedIn}
        onImportJsonJobs={handleImportLinkedInJson}
      />

      <InboxAgentModal
        open={inboxModalOpen}
        workspaces={workspaces}
        capturedMessages={capturedInbox}
        aiSettings={aiSettings}
        isEvaluating={isEvaluating}
        onClose={() => setInboxModalOpen(false)}
        onFileCommsToWorkspace={handleFileInboxComms}
        onEvaluateJobLead={handleEvaluateJobLead}
        onMarkCapturedProcessed={handleMarkCapturedProcessed}
        onRemoveCaptured={handleRemoveCaptured}
        onClearCaptured={handleClearCaptured}
        onNotify={showToast}
      />

      {trackerImportOpen && (
        <TrackerImportModal
          workspaces={workspaces}
          onClose={() => setTrackerImportOpen(false)}
          onImport={(imported) => {
            setWorkspaces((prev) => [...prev, ...imported]);
            if (!activeWorkspace) { setJobStage("scorecard"); setActiveId(imported[0].id); }
            setTrackerImportOpen(false);
            showToast(
              "ok",
              `Added ${imported.length} job${
                imported.length === 1 ? "" : "s"
              } from applications.md to your Pipeline.`
            );
          }}
        />
      )}

      <AddJobHubModal
        open={newJobOpen}
        master={master}
        linkedInQueueCount={pendingLinkedInCount}
        extensionAllowed={extensionAllowed}
        extensionVersion={EXTENSION_VERSION}
        extensionConnected={extensionAllowed && extensionConnected}
        isEvaluating={isEvaluating}
        onClose={() => setNewJobOpen(false)}
        onEvaluateJob={async (job) => Boolean(await handleEvaluateJob(job))}
        onOpenSearchModal={() => setJobSearchOpen(true)}
        onOpenLinkedInModal={() => setLinkedInModalOpen(true)}
      />

      <AccountPrivacyModal
        key={`${accountModalOpen ? "open" : "closed"}-${accountInitialTab}`}
        open={accountModalOpen}
        initialTab={accountInitialTab}
        user={user}
        settings={aiSettings}
        quota={quota}
        onChangeSettings={setAiSettings}
        onSignInGoogle={() => void handleSignInGoogle()}
        onSignOut={handleSignOut}
        onExportAllData={handleExportAllData}
        onWipeData={handleWipeData}
        onDeleteAccount={handleDeleteAccount}
        onRestartOnboarding={() => setOnboardingOpen(true)}
        onClose={() => setAccountModalOpen(false)}
      />

      {signOutStep && (
        <StudioDialog titleId="sign-out-title"
          onDismiss={signOutStep === "unsaved" ? () => setSignOutStep(null) : undefined}>
          <section className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-hairline bg-surface-panel p-5 text-ink-1">
            <h2 id="sign-out-title" className="text-xl font-semibold" role="status">
              {signOutStep === "saving" ? "Saving before sign-out…" : "Some edits may be unsaved"}
            </h2>
            {signOutStep === "unsaved" && <>
              <p>Signing out will discard any unsaved edits in this tab. You can keep a copy or cancel to stay signed in.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className="flow-button" onClick={() => setSignOutStep(null)}>Cancel sign-out</button>
                <button type="button" className="flow-button" onClick={handleExportAllData}>Download this tab’s data</button>
                <button type="button" className="flow-button text-tone-stop-ink" onClick={finishSignOut}>Discard edits and sign out</button>
              </div>
            </>}
          </section>
        </StudioDialog>
      )}

      {user && vaultProblem && !signOutStep && (
        <div role="alert" className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-xl rounded-2xl border border-tone-stop-border bg-surface-elevated p-4 text-sm text-ink-1 shadow-2xl">
          <p>{vaultProblem.message}</p>
          <div className="mt-3 flex flex-wrap gap-4 font-semibold">
            <button type="button" className="underline" onClick={handleExportAllData}>
              Download this tab’s data
            </button>
            {vaultProblem.conflict ? (
              <button type="button" className="underline" onClick={() => window.location.reload()}>
                Reload saved version
              </button>
            ) : (
              <button type="button" className="underline" onClick={() => void flushVaultSave()}>
                Retry save
              </button>
            )}
          </div>
        </div>
      )}

      {toast?.kind === "error" && !signOutStep && (
        <button type="button" onClick={() => setToast(null)} title="Dismiss error"
          className="modal-enter fixed right-4 bottom-5 left-4 z-[60] flex items-start gap-2.5 rounded-[18px] border border-tone-stop-border bg-surface-elevated px-4 py-3 text-left text-sm font-semibold text-tone-stop-ink shadow-2xl sm:right-auto sm:left-5 sm:max-w-md">
          <AlertTriangle aria-hidden="true" size={18} />
          <span role="alert" className="min-w-0 flex-1 leading-snug">{toast.text}</span>
        </button>
      )}

      <header className="flow-topbar">
        <div className="flow-width flow-toolbar">
          <div className="flow-brand" aria-label="YouDoYou">
            You<span>Do</span>You
          </div>
          <nav aria-label="Workspace" className="flow-nav">
            <button type="button" aria-current={room === "board" ? "page" : undefined}
              onClick={() => { setRoom("board"); if (jobStage === "apply") setJobStage("scorecard"); }}>
              <Layers aria-hidden="true" size={17} /> My resume
            </button>
            <button type="button" aria-current={room === "jobs" ? "page" : undefined}
              onClick={() => {
                if (room !== "jobs" && jobStage === "apply") setJobStage("scorecard");
                setRoom("jobs");
              }}>
              <Briefcase aria-hidden="true" size={17} /> Jobs
            </button>
            <button type="button" aria-current={room === "pipeline" ? "page" : undefined}
              onClick={() => { setRoom("pipeline"); setJobStage("scorecard"); }}>
              <Kanban aria-hidden="true" size={17} /> Tracker
              {pendingInboxCount > 0 && <span aria-label={pendingInboxCount + " unread"}>{pendingInboxCount}</span>}
            </button>
          </nav>
          <div className="flow-tools">
            <button type="button" className="flow-button" onClick={() => setNewJobOpen(true)}
              title="Paste a posting, enter a job link or search open roles">
              <Plus size={18} aria-hidden="true" /> Add posting
              {pendingLinkedInCount > 0 && <span>({pendingLinkedInCount})</span>}
            </button>
            <GlassStudioControl compact />
            <button type="button" className="flow-account" title="Account and privacy"
              aria-label={user ? "Account and privacy for " + user.name : "Demo · Sign in and privacy"}
              onClick={() => {
                setAccountInitialTab("privacy");
                setAccountModalOpen(true);
              }}>
              {user?.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.avatarUrl} alt="" className="size-6 rounded-full" />
              ) : (
                <ShieldCheck size={19} aria-hidden="true" />
              )}
              <span>{user ? user.name.split(" ")[0] : "Demo · Sign in"}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flow-width flex-1 py-5 sm:py-8">
        <details className="group mb-4 border-b border-hairline-strong pb-2">
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-2 font-semibold text-ink-1">
              <Puzzle className="size-5 text-tone-pass-ink" aria-hidden="true" />
              Chrome extension
            </span>
            <span className="text-ink-2">
              {extensionAllowed
                ? extensionConnected ? "Last paired in this tab" : "Set up in Add posting"
                : "Private preview"}
            </span>
            <span className="inline-flex items-center gap-2 font-semibold text-tone-pass-ink sm:ml-auto">
              <span className="group-open:hidden">Try the walkthrough</span>
              <span className="hidden group-open:inline">Close walkthrough</span>
              <ArrowRight aria-hidden="true" className="size-4 group-open:-rotate-90" />
            </span>
          </summary>
          <div className="mx-auto max-w-2xl py-4">
            <ExtensionTour />
            <a href="/extension" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm text-tone-pass-ink underline underline-offset-4">
              Extension guide and permissions <span className="sr-only">(opens in a new tab)</span>
            </a>
          </div>
        </details>
        {extensionAllowed && user && !demoBypass && !vaultProblem?.conflict && (
          <ApplicationBridge key={user.id} owner={user.id} version={EXTENSION_VERSION}
            active={activeWorkspace} master={master} workspaces={workspaces}
            review={room === "jobs" && stage === "apply" && canSend ? applicationReview : null}
            post={postToExtension} notify={showToast} />
        )}
        <div role="status" className="flow-success">
          {toast?.kind === "ok" && !signOutStep && (
            <button type="button" onClick={() => setToast(null)} title="Dismiss message">
              <CheckCircle2 aria-hidden="true" size={17} />
              {toast.text}
            </button>
          )}
        </div>
        {room === "jobs" && (
          <main className="flow-jobs">
            {user && morningJobs.length > 0 && (
              <details className="flow-fold">
                <summary>{morningJobs.length} ready for you</summary>
                {morningJobs.map(w => (
                  <button key={w.id} type="button" className="flow-button" disabled={isRefreshingWorkspace}
                    onClick={() => { setActiveId(w.id); setJobStage("scorecard"); }}>
                    {w.job.title} at {w.job.company} · {w.evaluation.overallScore}/5
                  </button>
                ))}
              </details>
            )}
            {pendingLinkedInCount > 0 && (
              <details className="flow-fold">
                <summary>Saved LinkedIn jobs ({pendingLinkedInCount} to score)</summary>
                {linkedInQueue.filter(job => !job.evaluatedWorkspaceId).slice(0, 5).map(item => (
                  <div className="flow-between border-b border-hairline py-2" key={item.id}>
                    <div>
                      <strong>{item.title} at {item.company}</strong>
                      <p className="flow-note">{item.location}</p>
                    </div>
                    <button className="flow-button" type="button" disabled={isEvaluating || isRefreshingWorkspace || Boolean(batchProgress)}
                      onClick={() => void handleEvaluateSavedLinkedInJob(item)}>Score job</button>
                  </div>
                ))}
                <button className="flow-link" type="button" onClick={() => setLinkedInModalOpen(true)}>Manage saved jobs <ArrowRight size={16} aria-hidden="true" /></button>
              </details>
            )}
            {!activeWorkspace ? (
              <section className="flow-screen">
                <Sparkles aria-hidden="true" className="flow-accent mb-4" />
                <h1 className="flow-heading">Which job are you considering?</h1>
                <p className="mt-3 text-ink-2">Compare a posting with your resume before you apply.</p>
                <div className="flow-actions">
                  <button type="button" className="flow-primary" onClick={() => setNewJobOpen(true)}>
                    <Plus size={18} aria-hidden="true" /> Paste a job link or description
                  </button>
                  <button type="button" className="flow-button" onClick={() => setJobSearchOpen(true)}>
                    <Search size={18} aria-hidden="true" /> Search jobs
                  </button>
                  <button type="button" className="flow-button" onClick={() => setLinkedInModalOpen(true)}>
                    <FileJson size={18} aria-hidden="true" /> Import LinkedIn jobs (.json)
                  </button>
                </div>
              </section>
            ) : (
              <>
                <div className="flow-route">
                  <label className="flow-picker">
                    <span>{activeWorkspace.isDemo ? "Demo jobs" : "My jobs"} ({workspaces.length})</span>
                    <span className="flow-select">
                      <span className="flow-selection" aria-hidden="true">
                        {[activeWorkspace.job.company, activeWorkspace.job.title].filter(Boolean).join(" · ")}
                      </span>
                      <select aria-label="Choose a job" disabled={isRefreshingWorkspace} value={activeWorkspace.id}
                        onChange={event => {
                          setJobStage("scorecard");
                          setActiveId(event.target.value);
                        }}>
                        {workspaces.map(ws => (
                          <option key={ws.id} value={ws.id}>
                            {[ws.job.company, ws.job.title, hasFitScore(ws) ? formatFitScore(ws) + "/5" : "Unscored",
                              TRACKER_STATUS_LABELS[ws.trackerStatus], ws.relationship?.warmth && ws.relationship.warmth !== "cold" &&
                              WARMTH_META[ws.relationship.warmth].shortLabel, ws.isDemo && "Demo"].filter(Boolean).join(" · ")}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  {!activeWorkspace.imported && (
                    <ol className="flow-steps" aria-label="Application progress">
                      <li aria-current={stage === "scorecard" ? "step" : undefined}>
                        {stage === "scorecard" ? <span>1</span> : <CheckCircle2 size={20} aria-hidden="true" />} Fit
                      </li>
                      <li aria-current={stage === "tailor" ? "step" : undefined}>
                        {isRefreshingWorkspace ? <Loader2 className="animate-spin" size={20} aria-label="Updating" />
                          : stage === "apply" ? <CheckCircle2 size={20} aria-hidden="true" />
                          : stage === "tailor" && activeFlaggedCount > 0 ? <AlertTriangle size={19} aria-label="Review needed" />
                          : <span>2</span>} Review
                      </li>
                      <li aria-current={stage === "apply" ? "step" : undefined}
                        title={!activeWorkspace.job.directApplyUrl && needsDirectApplyLookup(activeWorkspace.job.url)
                          ? "Find the employer’s application after review" : "Download your files after review"}>
                        <span>3</span> Send
                      </li>
                    </ol>
                  )}
                </div>
                {activeWorkspace.imported ? (
                  <ImportedJobPanel
                    key={activeWorkspace.id}
                    workspace={activeWorkspace}
                    isEvaluating={isEvaluating}
                    onScorePosting={(rawText) => void handleEvaluateJob({ ...activeWorkspace.job, rawText }, undefined, activeWorkspace)}
                  />
                ) : stage === "scorecard" ? (
                  <ScorecardTab
                    key={activeWorkspace.id}
                    workspace={activeWorkspace}
                    onCompanyPage={companyPage => setWorkspaces(previous => previous.map(ws =>
                      ws.id === activeWorkspace.id && ws.job.company === activeWorkspace.job.company
                        ? { ...ws, companyPage, updatedAt: new Date().toISOString() } : ws))}
                    isMasterStale={stale}
                    isRefreshing={isRefreshingWorkspace}
                    isFindingDirectAuto={autoDirectLookupId === activeWorkspace.id}
                    flaggedTermsCount={activeFlaggedCount}
                    onGoTailor={() => void makeResume(activeWorkspace)}
                    onFindDirectLink={handleFindDirectLink}
                    onRefreshWorkspace={(scope, userNote) => handleRefreshWorkspace(activeWorkspace, scope, userNote)}
                    onAddProofAndRescore={(_, proofText) => handleAddProofAndRescore(activeWorkspace, proofText)}
                    onMarkSkipped={() => {
                      if (activeWorkspace.trackerStatus !== "skipped") {
                        handleUpdateWorkspace({
                          ...activeWorkspace,
                          trackerStatus: "skipped",
                          updatedAt: new Date().toISOString(),
                        });
                      }
                      const next = workspaces.find(ws => ws.id !== activeWorkspace.id && ws.trackerStatus === "evaluated" && !ws.imported);
                      setJobStage("scorecard");
                      if (next) setActiveId(next.id);
                      else setRoom("pipeline");
                      showToast("ok", `Skipped ${activeWorkspace.job.company}. You can revisit it in the tracker.`);
                    }}
                  />
                ) : stage === "tailor" ? (
                  <TailorDiffTab
                    key={activeWorkspace.id}
                    master={master}
                    workspace={activeWorkspace}
                    template={template}
                    isMasterStale={stale}
                    isRefreshing={isRefreshingWorkspace}
                    onChangeTemplate={setTemplate}
                    onBack={() => setJobStage("scorecard")}
                    onEditMaster={() => setRoom("board")}
                    onGoApply={() => {
                      if (!canSend) return;
                      if (extensionAllowed && user) {
                        setApplicationReview({workspaceId: activeWorkspace.id, master, tailored: activeWorkspace.tailored});
                      }
                      setJobStage("apply");
                    }}
                    onRefreshWorkspace={(scope, userNote) => handleRefreshWorkspace(activeWorkspace, scope, userNote)}
                    onUpdateTailored={(nextTailored) => handleUpdateWorkspace({
                      ...activeWorkspace,
                      tailored: nextTailored,
                      updatedAt: new Date().toISOString(),
                    })}
                    onSaveLiveEditToMaster={(payload) => handleSaveLiveEditToMaster(activeWorkspace, payload)}
                  />
                ) : (
                  <ApplyPrepTab
                    aiSettings={aiSettings}
                    key={activeWorkspace.id}
                    master={master}
                    workspace={activeWorkspace}
                    template={template}
                    isFindingDirectAuto={autoDirectLookupId === activeWorkspace.id}
                    onUpdateWorkspace={handleUpdateWorkspace}
                    onFindDirectLink={handleFindDirectLink}
                    onGoTailor={() => void makeResume(activeWorkspace)}
                    onGoTracker={() => { setJobStage("scorecard"); setRoom("pipeline"); }}
                    onAddJob={() => setNewJobOpen(true)}
                  />
                )}
                {user && cloudSavedAt && vaultSaveStatus === "saved" && (
                  <p className="flow-saved"><CloudCheck size={17} aria-hidden="true" /> Saved to your account</p>
                )}
              </>
            )}
          </main>
        )}

        {/* ROOM 2: FULL-WIDTH YOUDOYOUCANVAS */}
        {room === "board" && (
          <MasterResumeTab
            master={master}
            boardCards={boardCards}
            aiSettings={aiSettings}
            onChangeMaster={(next) => {
              setMaster(next);
              setLastFoldSummary(null);
              setBoardCards((prev) =>
                masterResumeToBoardCards(next, prev, new Date().toISOString(), {
                  preserveUserPositions: true,
                })
              );
            }}
            onChangeBoardCards={setBoardCards}
            onSyncBoardToMaster={async () => {
              const unfolded = getUnfoldedCanvasNotes(boardCards);
              const notes = serializeCardsForMasterFold(boardCards);
              if (unfolded.length === 0 || notes.length === 0) {
                showToast(
                  "ok",
                  "No new notes to add. Your résumé is up to date."
                );
                return false;
              }
              const built = await handleBuildMaster({
                rawText: "",
                existingMaster: master,
                brainDumpNotes: notes,
                foldedCardIds: unfolded.map((c) => c.id),
                answers: {
                  proudestWin: "",
                  hardestProblem: "",
                  targetRoles: "",
                  nonNegotiables: "",
                },
              });
              return Boolean(built);
            }}
            isBuilding={isBuildingMaster}
            saveStatus={vaultProblem?.conflict ? "idle" : vaultSaveStatus}
            isSignedIn={Boolean(user)}
            lastFoldSummary={lastFoldSummary}
            onSaveNow={() => void flushVaultSave()}
            onOpenUploader={() => setOnboardingOpen(true)}
            onChoosePosting={() => {
              setRoom("jobs");
              setJobStage("scorecard");
              if (!workspaces.length) setNewJobOpen(true);
            }}
            onNotify={showToast}
          />
        )}

        {/* ROOM 3: CLEAN PIPELINE TRACKER */}
        {room === "pipeline" && (
          <TrackerTab
            workspaces={workspaces}
            pendingInboxCount={pendingInboxCount}
            onSelectWorkspace={(id) => {
              setActiveId(id);
              setRoom("jobs");
              setJobStage("scorecard");
            }}
            onUpdateWorkspace={handleUpdateWorkspace}
            onDeleteWorkspace={handleDeleteWorkspace}
            onOpenInboxAgent={() => setInboxModalOpen(true)}
            onOpenImport={() => setTrackerImportOpen(true)}
          />
        )}
      </div>

      <footer className="flow-footer">
        <div className="flow-width flow-between">
          <details>
            <summary>About YouDoYou</summary>
            <p>Independent project based on{" "}
              <a href="https://github.com/career-ops-hq/career-ops" target="_blank" rel="noreferrer">career-ops</a>
              {" "}and <a href="https://github.com/joewilsonai/d2h2" target="_blank" rel="noreferrer">Dumped2Hire</a> under the MIT license.
              You always submit your own applications.
            </p>
          </details>
          <div className="flow-inline">
            <a href="/privacy" target="_blank" rel="noreferrer">Privacy</a>
            <a href="/terms" target="_blank" rel="noreferrer">Terms</a>
            <button type="button" onClick={() => {
              setAccountInitialTab("privacy");
              setAccountModalOpen(true);
            }}>Account and data</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
