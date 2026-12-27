"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { runAtsLint } from "@/lib/ats-lint";
import {
  buildDemoBoardCards,
  findNonOverlappingSlot,
  getUnfoldedCanvasNotes,
  markCanvasNotesFolded,
  masterResumeToBoardCards,
  serializeCardsForMasterFold,
  serializeLiveBoardNotes,
  type BrainDumpCard,
} from "@/lib/board-sync";
import {
  buildResumeFilename,
  masterResumeToMarkdown,
  renderAtsCvHtml,
} from "@/lib/cv-renderer";
import {
  linkedInJobKey,
  MAX_JOBS_PER_SYNC,
  mergeLinkedInQueues,
} from "@/lib/linkedin-queue";
import { buildApplyPacketFromWorkspace } from "@/lib/inbox-agent";
import {
  analyzeMasterResumeHealth,
  buildMasterResumeCoachSummaryForLiz,
} from "@/lib/master-coach";
import {
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "@/lib/demo-data";
import {
  clearLizMemory,
  loadAiSettings,
  loadInboxCaptures,
  loadLinkedInQueue,
  loadLizMemory,
  loadMasterResume,
  loadWorkspaces,
  sanitizeLizMemory,
  saveAiSettings,
  saveInboxCaptures,
  saveLinkedInQueue,
  saveLizMemory,
  saveMasterResume,
  saveWorkspaces,
  type StoredAiSettings,
} from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { keepTrackerRecord } from "@/lib/tracker-import";
import {
  appendStatusHistory,
  computeMasterFingerprint,
  formatFitScore,
  formatRelationshipAndJournalForLiz,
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
import {
  NebulaVoiceInterview,
  type LizAvailableJob,
} from "./NebulaVoiceInterview";
import { OnboardingWizard } from "./OnboardingWizard";
import { ScorecardTab } from "./ScorecardTab";
import {
  TailorDiffTab,
  type LiveEditMasterSyncPayload,
} from "./TailorDiffTab";
import { TrackerImportModal } from "./TrackerImportModal";
import { TrackerTab } from "./TrackerTab";
import { WelcomeGate } from "./WelcomeGate";
import { GlassStudioControl } from "./GlassStudioControl";

type PrimaryRoom = "jobs" | "board" | "pipeline";
type JobStage = "scorecard" | "tailor" | "apply";

const BOARD_STORAGE_KEY = "youdoyou.canvas.v3";
const DEMO_BYPASS_KEY = "youdoyou.demoBypass.v1";
const PENDING_LINKEDIN_IMPORT_KEY = "youdoyou.pendingLinkedInImport.v1";
const PENDING_INBOX_IMPORT_KEY = "youdoyou.pendingInboxImport.v1";

const WARMTH_RANK: Record<RelationshipWarmth, number> = {
  cold: 0,
  warm_contact: 1,
  referral_requested: 2,
  referral_submitted: 3,
  recruiter_active: 4,
  hiring_manager_direct: 5,
};

/** Puts jobs in the signed-in user's account. False when any of them did not arrive. */
async function saveJobsToAccount(jobs: SavedLinkedInJob[]): Promise<boolean> {
  try {
    for (let i = 0; i < jobs.length; i += MAX_JOBS_PER_SYNC) {
      const res = await fetch("/api/linkedin-queue", {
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

async function removeJobsFromAccount(keys: string[]): Promise<boolean> {
  try {
    const res = await fetch("/api/linkedin-queue", {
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
  const [authLoaded, setAuthLoaded] = useState(false);
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [demoBypass, setDemoBypass] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountLoadFailed, setAccountLoadFailed] = useState(false);

  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(true);
  const [cloudSavedAt, setCloudSavedAt] = useState<string | null>(null);

  const [room, setRoom] = useState<PrimaryRoom>("jobs");
  const [jobStage, setJobStage] = useState<JobStage>("scorecard");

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
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [extensionVersion, setExtensionVersion] = useState<string | null>(null);
  const [applyPacketSyncedId, setApplyPacketSyncedId] = useState<string | null>(
    null
  );
  const [highlightedLinkedInId, setHighlightedLinkedInId] = useState<string | null>(
    null
  );
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"privacy" | "ai">(
    "privacy"
  );
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [lizFocusPrompt, setLizFocusPrompt] = useState<string>("");
  const [lizMemory, setLizMemory] = useState<LizMemoryEntry[]>([]);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [evalProgressMode, setEvalProgressMode] =
    useState<EvalProgressMode>("evaluate");
  const [evalProgressJobLabel, setEvalProgressJobLabel] = useState<string>("");
  const [autoDirectLookupId, setAutoDirectLookupId] = useState<string | null>(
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
    ipRemaining: number;
    ipLimit: number;
    globalRemaining: number;
    unlimited?: boolean;
  } | null>(null);

  const cloudReadyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const postToExtension = useCallback(
    (type: string, payload: Record<string, unknown> = {}) => {
      if (typeof window === "undefined") return;
      window.postMessage(
        {
          source: "youdoyou-web",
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

  const refreshQuota = useCallback(async () => {
    try {
      const res = await fetch("/api/quota");
      if (res.ok) {
        setQuota(
          (await res.json()) as {
            hostedKeyAvailable: boolean;
            hostedProvider?: ByokProvider | null;
            ipRemaining: number;
            ipLimit: number;
            globalRemaining: number;
            unlimited?: boolean;
          }
        );
      }
    } catch {
      // ignore offline quota check
    }
  }, []);

  const consumePendingLinkedInImport = useCallback(() => {
    const pendingInbox = window.sessionStorage.getItem(PENDING_INBOX_IMPORT_KEY);
    if (pendingInbox) {
      window.sessionStorage.removeItem(PENDING_INBOX_IMPORT_KEY);
      setRoom("pipeline");
      setInboxModalOpen(true);
      postToExtension("YOUDOYOU_WEB_PING");
    }
    const pending = window.sessionStorage.getItem(PENDING_LINKEDIN_IMPORT_KEY);
    if (!pending) return;
    window.sessionStorage.removeItem(PENDING_LINKEDIN_IMPORT_KEY);
    if (pending !== "1") setHighlightedLinkedInId(pending);
    setRoom("jobs");
    setLinkedInModalOpen(true);
    postToExtension("YOUDOYOU_WEB_PING");
  }, [postToExtension]);

  const knownLinkedInKeysRef = useRef<Set<string>>(new Set());

  // Signed in, the account holds the saved jobs and this browser only keeps the ones
  // that have not arrived there yet. Not signed in, this browser is all there is.
  const storeSavedJobs = useCallback(async (changed: SavedLinkedInJob[]) => {
    if (changed.length === 0) return;
    saveLinkedInQueue(mergeLinkedInQueues(loadLinkedInQueue(), changed));
    if (!cloudReadyRef.current) return;
    if (!(await saveJobsToAccount(changed))) return;
    const arrived = new Set(changed.map(linkedInJobKey));
    saveLinkedInQueue(
      loadLinkedInQueue().filter((j) => !arrived.has(linkedInJobKey(j)))
    );
  }, []);

  const loadAccountJobs = useCallback(async () => {
    if (!cloudReadyRef.current) return;
    await storeSavedJobs(loadLinkedInQueue());
    try {
      const res = await fetch("/api/linkedin-queue", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: SavedLinkedInJob[] };
      const accountJobs = data.jobs || [];
      for (const item of accountJobs) {
        knownLinkedInKeysRef.current.add(linkedInJobKey(item));
      }
      setLinkedInQueue((prev) => mergeLinkedInQueues(accountJobs, prev));
    } catch {
      // Offline: what this browser has stays on screen
    }
  }, [storeSavedJobs]);
  const knownInboxIdsRef = useRef<Set<string>>(new Set());

  // LinkedIn & ATS Sidekick Chrome Extension v2.0 Bridge (event-driven postMessage listener)
  useEffect(() => {
    const handleExtensionMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      if (event.origin !== window.location.origin) return;
      const msg = event.data as {
        source?: string;
        type?: string;
        version?: string;
        jobs?: SavedLinkedInJob[];
        inboxItems?: CapturedInboxMessage[];
        applyPacket?: { workspaceId?: string } | null;
        pendingEvaluateId?: string | null;
        evaluateJobId?: string | null;
      };
      if (!msg || msg.source !== "youdoyou-extension") return;

      if (
        msg.type === "YOUDOYOU_EXT_READY" ||
        msg.type === "YOUDOYOU_EXT_JOBS" ||
        msg.type === "YOUDOYOU_EXT_OPEN_IMPORT" ||
        msg.type === "YOUDOYOU_EXT_INBOX" ||
        msg.type === "YOUDOYOU_EXT_OPEN_INBOX" ||
        msg.type === "YOUDOYOU_EXT_APPLY_PACKET"
      ) {
        setExtensionConnected(true);
        if (msg.version) setExtensionVersion(msg.version);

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

        if (msg.applyPacket && msg.applyPacket.workspaceId) {
          setApplyPacketSyncedId(msg.applyPacket.workspaceId);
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
    postToExtension("YOUDOYOU_WEB_PING");
    const retryTimer = setTimeout(() => {
      postToExtension("YOUDOYOU_WEB_PING");
    }, 600);

    return () => {
      window.removeEventListener("message", handleExtensionMessage);
      clearTimeout(retryTimer);
    };
  }, [postToExtension, showToast, storeSavedJobs, loadAccountJobs]);

  // Boot: Check Supabase session + cloud vault OR demo state
  useEffect(() => {
    let active = true;
    const init = async () => {
      setAiSettings(loadAiSettings());
      const storedLinkedIn = loadLinkedInQueue();
      for (const item of storedLinkedIn) {
        knownLinkedInKeysRef.current.add(linkedInJobKey(item));
      }
      setLinkedInQueue((prev) => mergeLinkedInQueues(prev, storedLinkedIn));

      const storedInbox = loadInboxCaptures();
      for (const item of storedInbox) {
        if (item?.id) knownInboxIdsRef.current.add(item.id);
      }
      setCapturedInbox((prev) => mergeInboxCaptures(prev, storedInbox));

      const domVersion = document.documentElement.dataset.youdoyouExtension;
      if (domVersion) {
        setExtensionConnected(true);
        setExtensionVersion(domVersion);
      }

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
        window.sessionStorage.setItem(PENDING_LINKEDIN_IMPORT_KEY, jobId || "1");
        if (jobId) setHighlightedLinkedInId(jobId);
        urlParams.delete("import");
        urlParams.delete("jobId");
        urlMutated = true;
      } else if (urlParams.get("import") === "inbox") {
        window.sessionStorage.setItem(PENDING_INBOX_IMPORT_KEY, "1");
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

      const hasDemoBypass =
        window.sessionStorage.getItem(DEMO_BYPASS_KEY) === "1";
      if (hasDemoBypass) {
        setDemoBypass(true);
      }

      let loadFailed = false;
      try {
        const res = await fetch("/api/vault", { cache: "no-store" });
        if (!res.ok) {
          // Signed in, but the account could not be read: stop here, so nothing
          // on this page is saved over what the account holds.
          const failed = (await res.json()) as { authenticated?: boolean };
          loadFailed = failed.authenticated === true;
        } else {
          const data = (await res.json()) as {
            authenticated: boolean;
            user: AuthUserInfo | null;
            vault?: {
              onboardingCompleted: boolean;
              masterResume: MasterResume | null;
              boardCards: BrainDumpCard[];
              updatedAt: string | null;
            };
            workspaces?: ApplicationWorkspace[];
            lizMemory?: LizMemoryEntry[];
          };

          if (!active) return;

          if (data.authenticated && data.user) {
            // REAL SIGNED-IN USER: ZERO fake sample Maya Chen data or sample jobs!
            setUser(data.user);
            setDemoBypass(false);
            const completed = Boolean(data.vault?.onboardingCompleted);
            setOnboardingCompleted(completed);
            setCloudSavedAt(data.vault?.updatedAt || null);

            if (data.vault?.masterResume) {
              setMaster(data.vault.masterResume);
              setBoardCards(
                data.vault.boardCards && data.vault.boardCards.length > 0
                  ? data.vault.boardCards
                  : masterResumeToBoardCards(data.vault.masterResume)
              );
            } else {
              // True blank slate until user uploads/builds their own Master Resume
              setMaster(createBlankMaster(data.user));
              setBoardCards([]);
            }

            const realJobs = (data.workspaces || []).filter((w) => !w.isDemo);
            setWorkspaces(realJobs);
            setActiveId(realJobs[0]?.id || "");
            setRoom(realJobs.length > 0 ? "jobs" : "board");

            const cloudMemory = Array.isArray(data.lizMemory)
              ? sanitizeLizMemory(data.lizMemory)
              : [];
            const localMemory = loadLizMemory(data.user.id);
            setLizMemory(cloudMemory.length > 0 ? cloudMemory : localMemory);

            if (!completed) {
              setOnboardingOpen(true);
            }
            cloudReadyRef.current = true;
            void loadAccountJobs();
            consumePendingLinkedInImport();
          } else {
            // INTERACTIVE DEMO MODE: Keeps Maya Chen + 3 rich sample jobs for LinkedIn browsers
            const loadedMaster = loadMasterResume(DEMO_MASTER_RESUME);
            const loadedWs = loadWorkspaces(DEMO_WORKSPACES);
            setMaster(loadedMaster);
            setWorkspaces(loadedWs);
            setActiveId(loadedWs[0]?.id || DEMO_WORKSPACES[0].id);
            setLizMemory(loadLizMemory(null));
            try {
              const savedBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
              if (savedBoard) {
                const parsed = JSON.parse(savedBoard) as BrainDumpCard[];
                if (Array.isArray(parsed) && parsed.length > 0) {
                  setBoardCards(parsed);
                }
              }
            } catch {
              // keep demo cards
            }
            if (hasDemoBypass) {
              consumePendingLinkedInImport();
            }
          }
        }
      } catch {
        // Fallback cleanly
      } finally {
        if (active && loadFailed) {
          setAccountLoadFailed(true);
        } else if (active) {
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
    if (!authLoaded) return;
    saveAiSettings(aiSettings);
  }, [aiSettings, authLoaded]);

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

  const flushVaultSave = useCallback(
    async (
      override?: {
        masterResume?: MasterResume;
        boardCards?: BrainDumpCard[];
        onboardingCompleted?: boolean;
      },
      options?: { keepalive?: boolean; silent?: boolean }
    ) => {
      const snap = latestVaultRef.current;
      const nextMaster = override?.masterResume ?? snap.master;
      const nextCards = override?.boardCards ?? snap.boardCards;
      const nextOnboard =
        override?.onboardingCompleted ?? snap.onboardingCompleted;

      if (!snap.user) {
        saveMasterResume(nextMaster);
        saveWorkspaces(snap.workspaces);
        try {
          window.localStorage.setItem(
            BOARD_STORAGE_KEY,
            JSON.stringify(nextCards)
          );
        } catch {
          // ignore
        }
        setVaultSaveStatus("saved");
        return;
      }

      if (!cloudReadyRef.current) return;
      if (!options?.keepalive) setVaultSaveStatus("saving");
      try {
        const r = await fetch("/api/vault", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          keepalive: Boolean(options?.keepalive),
          body: JSON.stringify({
            onboardingCompleted: nextOnboard,
            masterResume: nextMaster,
            boardCards: nextCards,
            workspaces: snap.workspaces,
            lizMemory: snap.lizMemory,
          }),
        });
        if (!r.ok) {
          const errJson = (await r.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errJson.error || `Cloud save failed (HTTP ${r.status}).`);
        }
        const d = (await r.json().catch(() => null)) as {
          savedAt?: string;
        } | null;
        if (d?.savedAt) setCloudSavedAt(d.savedAt);
        setVaultSaveStatus("saved");
      } catch (err) {
        setVaultSaveStatus("error");
        if (!options?.silent) {
          showToast(
            "error",
            err instanceof Error
              ? err.message
              : "Could not save changes to your cloud vault. Click Retry."
          );
        }
      }
    },
    [showToast]
  );

  // Flush pending edits cleanly if user closes tab or refreshes within debounce window
  useEffect(() => {
    const handleHide = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void flushVaultSave(undefined, { keepalive: true, silent: true });
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") handleHide();
    };
    window.addEventListener("pagehide", handleHide);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", handleHide);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [flushVaultSave]);

  // Auto-save vault (Supabase when signed in, localStorage when guest demo)
  useEffect(() => {
    if (!authLoaded) return;

    saveLizMemory(lizMemory, user?.id || null);

    if (!user) {
      saveMasterResume(master);
      saveWorkspaces(workspaces);
      try {
        window.localStorage.setItem(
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

    if (!cloudReadyRef.current) return;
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
    user,
    onboardingCompleted,
    master,
    boardCards,
    workspaces,
    lizMemory,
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

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    cloudReadyRef.current = false;
    setLinkedInQueue([]);
    setUser(null);
    setDemoBypass(false);
    setLizMemory([]);
    window.sessionStorage.removeItem(DEMO_BYPASS_KEY);
    setAccountModalOpen(false);
    showToast("ok", "Signed out cleanly.");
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

  const handleWipeData = async () => {
    if (user) {
      const res = await fetch("/api/vault", { method: "DELETE" });
      if (!res.ok) {
        showToast("error", "Could not wipe cloud data.");
        return;
      }
    }
    window.localStorage.removeItem("youdoyou.masterResume.v1");
    window.localStorage.removeItem("youdoyou.workspaces.v1");
    window.localStorage.removeItem("youdoyou.linkedinQueue.v1");
    window.localStorage.removeItem(BOARD_STORAGE_KEY);
    postToExtension("YOUDOYOU_WEB_CLEAR_ALL");
    saveInboxCaptures([]);
    clearLizMemory(user?.id || null);
    clearLizMemory(null);
    setMaster(createBlankMaster(user));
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

  const handleDeleteAccount = async () => {
    const res = await fetch("/api/account/delete", { method: "POST" });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      authUserDeleted?: boolean;
    };
    if (!res.ok || !json.ok) {
      showToast("error", json.error || "Could not delete account.");
      return;
    }
    window.localStorage.clear();
    window.sessionStorage.clear();
    postToExtension("YOUDOYOU_WEB_CLEAR_ALL");
    cloudReadyRef.current = false;
    setLinkedInQueue([]);
    setUser(null);
    setDemoBypass(false);
    setAccountModalOpen(false);
    showToast(
      "ok",
      json.authUserDeleted
        ? "Account and all career data permanently deleted."
        : "All YouDoYou data permanently deleted and signed out."
    );
  };

  const activeWorkspace =
    workspaces.find((w) => w.id === activeId) || workspaces[0] || null;

  const liveBoardNotes = useMemo(
    () => serializeLiveBoardNotes(boardCards),
    [boardCards]
  );

  const currentMasterHash = useMemo(
    () => computeMasterFingerprint(master, liveBoardNotes),
    [master, liveBoardNotes]
  );

  const masterHealth = useMemo(
    () => analyzeMasterResumeHealth(master, boardCards),
    [master, boardCards]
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
      liveBoardNotes
    );
    return lint.flaggedItems?.length || 0;
  }, [activeWorkspace, master, template, liveBoardNotes]);

  const openLizWithFocus = useCallback((focusPrompt?: string) => {
    setLizFocusPrompt(focusPrompt?.trim() || "");
    setVoiceModalOpen(true);
  }, []);

  // Live screen context + active Job Description passed straight to Real-Talk Liz
  const { activeScreenLabel, activeScreenContext, activeJobDescription } =
    useMemo(() => {
      if (room === "board") {
        const coachBrief = buildMasterResumeCoachSummaryForLiz(
          master,
          masterHealth
        );
        const focusLine = lizFocusPrompt
          ? `\n\nIMMEDIATE USER COACHING REQUEST:\n${lizFocusPrompt}`
          : "";
        return {
          activeScreenLabel: "Career Vault (YouDoYouCanvas & Master Resume)",
          activeScreenContext: `Candidate is working in Career Vault: YouDoYouCanvas (${boardCards.length} cards, ${liveBoardNotes.length} live notes) & Master Resume (${master.experience.length} roles).\n\n${coachBrief}${focusLine}`,
          activeJobDescription: "",
        };
      }
      if (room === "pipeline") {
        return {
          activeScreenLabel: `Pipeline Tracker (${workspaces.length} jobs)`,
          activeScreenContext: workspaces
            .map((w) => {
              const warmth = WARMTH_META[w.relationship?.warmth || "cold"].shortLabel;
              const contacts = w.relationship?.contacts?.length
                ? ` (${w.relationship.contacts.map((c) => c.name).join(", ")})`
                : "";
              const logCount = w.activityLog?.length || 0;
              return `- ${w.job.company} | ${w.job.title} | ${
                hasFitScore(w) ? `${formatFitScore(w)}/5` : "not scored"
              } | ${warmth}${contacts} | ${w.trackerStatus}${
                logCount > 0 ? ` | ${logCount} comms logged` : ""
              }`;
            })
            .join("\n"),
          activeJobDescription: "",
        };
      }
      if (!activeWorkspace) {
        return {
          activeScreenLabel: "Jobs Room (Ready to Search)",
          activeScreenContext:
            "Candidate has no evaluated jobs yet and is ready to search live jobs or paste a job description.",
          activeJobDescription: "",
        };
      }

      const jobHeader = [
        `Role: ${activeWorkspace.job.title} @ ${activeWorkspace.job.company}`,
        `Location: ${activeWorkspace.job.location} | Salary: ${activeWorkspace.job.salaryRange}`,
        `Fit Score: ${activeWorkspace.evaluation.overallScore.toFixed(1)}/5 (${activeWorkspace.evaluation.verdict} — ${activeWorkspace.evaluation.verdictHeadline})`,
      ].join("\n");

      const relationshipBlock = formatRelationshipAndJournalForLiz(activeWorkspace);

      if (activeWorkspace.imported) {
        return {
          activeScreenLabel: `${activeWorkspace.job.company} · Imported job`,
          activeScreenContext: [
            `Role: ${activeWorkspace.job.title} @ ${activeWorkspace.job.company}`,
            `Status: ${activeWorkspace.trackerStatus}`,
            "Imported from the candidate's old tracker. YouDoYou has not seen the posting, so there is no scorecard or tailored resume yet.",
            hasFitScore(activeWorkspace)
              ? `Score in the old tracker: ${formatFitScore(activeWorkspace)}/5`
              : "",
            activeWorkspace.notes ? `Notes: ${activeWorkspace.notes}` : "",
            relationshipBlock,
          ]
            .filter(Boolean)
            .join("\n"),
          activeJobDescription: "",
        };
      }

      const gapsSummary = activeWorkspace.evaluation.blockC_gaps.length
        ? activeWorkspace.evaluation.blockC_gaps
            .map((g) => `- [${g.severity}] ${g.gap} (Strategy: ${g.honestStrategy})`)
            .join("\n")
        : "(none flagged)";

      const jdText = [
        `${activeWorkspace.job.title} @ ${activeWorkspace.job.company}`,
        `Location: ${activeWorkspace.job.location} | Salary: ${activeWorkspace.job.salaryRange}`,
        activeWorkspace.job.directApplyUrl
          ? `Direct Apply URL: ${activeWorkspace.job.directApplyUrl}`
          : "",
        activeWorkspace.job.url ? `Original URL: ${activeWorkspace.job.url}` : "",
        "",
        activeWorkspace.job.rawText || "",
      ]
        .filter(Boolean)
        .join("\n");

      if (jobStage === "scorecard") {
        return {
          activeScreenLabel: `${activeWorkspace.job.company} · Fit Score (${activeWorkspace.evaluation.overallScore.toFixed(
            1
          )}/5)`,
          activeScreenContext: `${jobHeader}\nSummary: ${
            activeWorkspace.evaluation.verdictSummary
          }\nAxes:\n${activeWorkspace.evaluation.axes
            .map((a) => `- ${a.label}: ${a.score.toFixed(1)}/5 (${a.note})`)
            .join("\n")}\nGaps:\n${gapsSummary}${
            relationshipBlock ? `\n\n${relationshipBlock}` : ""
          }`,
          activeJobDescription: jdText,
        };
      }

      if (jobStage === "tailor") {
        const tailoredExperienceText = activeWorkspace.tailored.experience
          .map(
            (exp) =>
              `${exp.role} @ ${exp.company} (${exp.dates}, ${exp.location})\n${exp.bullets
                .map((b) => `  • ${b}`)
                .join("\n")}`
          )
          .join("\n\n");

        const tailoredDiffsText = activeWorkspace.tailored.diffs
          .map(
            (d) =>
              `- [${d.kind}] ${d.section} (${d.role}): "${d.before}" -> "${d.after}" (Reason: ${d.reason})`
          )
          .join("\n");

        const doNotClaim =
          activeWorkspace.evaluation.blockE_tailorPlan.doNotClaim.length > 0
            ? activeWorkspace.evaluation.blockE_tailorPlan.doNotClaim.join(", ")
            : "(none)";

        return {
          activeScreenLabel: `${activeWorkspace.job.company} · Tailored Resume & Diff`,
          activeScreenContext: `${jobHeader}\n\n=== TAILORED RESUME CREATED FOR THIS JOB ===\nHeadline: ${
            activeWorkspace.tailored.headline
          }\nSummary: ${
            activeWorkspace.tailored.summary
          }\nCore Competencies: ${activeWorkspace.tailored.coreCompetencies.join(
            ", "
          )}\n\nTailored Experience:\n${tailoredExperienceText}\n\nSide-by-Side Diffs:\n${tailoredDiffsText}\n\nKnown Gaps to Watch:\n${gapsSummary}\nDo NOT Claim (unverified in Master CV): ${doNotClaim}${
            relationshipBlock ? `\n\n${relationshipBlock}` : ""
          }`,
          activeJobDescription: jdText,
        };
      }

      const starSummary = activeWorkspace.evaluation.blockF_interview.starStories
        .map(
          (s) =>
            `- Q: ${s.question} | Result: ${s.result} (${s.sourceRole})`
        )
        .join("\n");

      return {
        activeScreenLabel: `${activeWorkspace.job.company} · Interview & Submit Gate`,
        activeScreenContext: `${jobHeader}\nCover Note:\n${
          activeWorkspace.evaluation.blockH_application.coverNote
        }\nOutreach DM: ${
          activeWorkspace.evaluation.blockH_application.outreachMessage
        }\nSTAR Stories:\n${starSummary}\nLikely Pushback: ${activeWorkspace.evaluation.blockF_interview.likelyPushback.join(
          "; "
        )}\nQuestions to Ask: ${activeWorkspace.evaluation.blockF_interview.redFlagQuestionsToAsk.join(
          "; "
        )}\nGaps:\n${gapsSummary}${
          relationshipBlock ? `\n\n${relationshipBlock}` : ""
        }`,
        activeJobDescription: jdText,
      };
    }, [
      room,
      jobStage,
      activeWorkspace,
      boardCards.length,
      liveBoardNotes.length,
      master,
      masterHealth,
      lizFocusPrompt,
      workspaces,
    ]);

  const activeJobLabel =
    room === "jobs" && activeWorkspace
      ? `${activeWorkspace.job.company} · ${activeWorkspace.job.title}`
      : "";

  const availableJobsForLiz = useMemo<LizAvailableJob[]>(() => {
    const items: LizAvailableJob[] = [];
    for (const ws of workspaces) {
      const jdText = [
        `${ws.job.title} @ ${ws.job.company}`,
        `Location: ${ws.job.location} | Salary: ${ws.job.salaryRange}`,
        ws.job.directApplyUrl ? `Direct Apply URL: ${ws.job.directApplyUrl}` : "",
        ws.job.url ? `Original URL: ${ws.job.url}` : "",
        "",
        ws.job.rawText || "",
      ]
        .filter(Boolean)
        .join("\n");
      items.push({
        id: `ws:${ws.id}`,
        company: ws.job.company,
        title: ws.job.title,
        jdText,
      });
    }
    for (const li of linkedInQueue) {
      if (li.evaluatedWorkspaceId) continue;
      if (!li.rawText?.trim()) continue;
      const jdText = [
        `${li.title} @ ${li.company}`,
        `Location: ${li.location} | Salary: ${li.salaryRange}`,
        li.url ? `Original URL: ${li.url}` : "",
        "",
        li.rawText,
      ]
        .filter(Boolean)
        .join("\n");
      items.push({
        id: `li:${li.id}`,
        company: li.company,
        title: `${li.title} (LinkedIn Queue)`,
        jdText,
      });
    }
    return items;
  }, [workspaces, linkedInQueue]);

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
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (aiSettings.mode === "byok" && aiSettings.apiKey.trim()) {
        if (aiSettings.provider === "gemini") {
          headers["x-gemini-key"] = aiSettings.apiKey.trim();
        } else if (aiSettings.provider === "openrouter") {
          headers["x-openrouter-key"] = aiSettings.apiKey.trim();
        }
      }

      const res = await fetch("/api/find-direct-link", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: ws.job.title,
          company: ws.job.company,
          location: ws.job.location,
          salaryRange: ws.job.salaryRange,
          rawText: ws.job.rawText,
          existingUrl: ws.job.url,
        }),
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
    importedWs?: ApplicationWorkspace
  ): Promise<string | null> => {
    if (master.experience.length === 0 && boardCards.length === 0) {
      showToast(
        "error",
        "Upload your resume or add notes to YouDoYouCanvas first so we can score honestly against your background."
      );
      setOnboardingOpen(true);
      return null;
    }

    setEvalProgressMode("evaluate");
    setEvalProgressJobLabel(
      job.company && job.company !== "Target Company"
        ? `${job.company} · ${job.title}`
        : job.title && job.title !== "Evaluated Role"
        ? job.title
        : "Job Posting"
    );
    setIsEvaluating(true);
    try {
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (useByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const res = await fetch("/api/evaluate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          masterResume: master,
          liveBoardNotes,
          job,
          mode: useByok ? "byok" : "free_hosted",
          provider: aiSettings.provider,
          model: aiSettings.model,
          reasoningEffort: aiSettings.reasoningEffort || "low",
        }),
      });

      const rawBody = await res.text();
      let json: {
        jobParsed?: Partial<JobPosting>;
        evaluation?: EvaluationReport;
        tailored?: TailoredResumeResult;
        modelUsed?: string;
        providerUsed?: string;
        quota?: typeof quota;
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "Evaluation timed out on the server (504). Try re-running or switching Reasoning Effort to Minimal in Account → AI Settings."
            : `Evaluation failed (HTTP ${res.status}): ${rawBody.slice(0, 180)}`
        );
      }
      if (json.quota) setQuota(json.quota);

      if (!res.ok || !json.evaluation || !json.tailored) {
        if (res.status === 429 || res.status === 503) {
          setAccountInitialTab("ai");
          setAccountModalOpen(true);
        }
        throw new Error(json.error || `Evaluation failed (HTTP ${res.status}).`);
      }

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
        id: `ws-${Date.now()}`,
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
        aiMeta: {
          provider: json.providerUsed || "openrouter",
          model: json.modelUsed || "google/gemini-4-neon",
          mode: useByok ? "byok" : "free_hosted",
        },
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
      setActiveId(newWs.id);
      setRoom("jobs");
      setJobStage("scorecard");
      showToast(
        "ok",
        initialRelationship
          ? `Scored ${mergedJob.company} ${json.evaluation.overallScore.toFixed(1)}/5 · Warm LinkedIn path pre-loaded.`
          : `Scored ${mergedJob.company} ${json.evaluation.overallScore.toFixed(1)}/5.`
      );

      // Auto-find the Direct Company Apply Link in the background for viable LinkedIn/aggregator roles
      if (
        !mergedJob.directApplyUrl &&
        needsDirectApplyLookup(mergedJob.url) &&
        json.evaluation.overallScore >= 3.3
      ) {
        setAutoDirectLookupId(newWs.id);
        void handleFindDirectLink(newWs, { silentNoMatch: true }).finally(() => {
          setAutoDirectLookupId((cur) => (cur === newWs.id ? null : cur));
        });
      }

      return newWs.id;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not evaluate posting."
      );
      return null;
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleRefreshWorkspace = async (
    ws: ApplicationWorkspace,
    scope: WorkspaceRefreshScope,
    userNote?: string,
    overrideMaster?: MasterResume,
    overrideLiveBoardNotes?: string[]
  ): Promise<void> => {
    const masterToUse = overrideMaster || master;
    const notesToUse = overrideLiveBoardNotes || liveBoardNotes;
    const hashAfter = computeMasterFingerprint(masterToUse, notesToUse);

    setEvalProgressMode(scope);
    setEvalProgressJobLabel(`${ws.job.company} · ${ws.job.title}`);
    setIsRefreshingWorkspace(true);
    try {
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (useByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const res = await fetch("/api/refresh-workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          scope,
          masterResume: masterToUse,
          liveBoardNotes: notesToUse,
          job: ws.job,
          existingEvaluation: ws.evaluation,
          existingTailored: ws.tailored,
          userNote,
          mode: useByok ? "byok" : "free_hosted",
          provider: aiSettings.provider,
          model: aiSettings.model,
          reasoningEffort:
            scope === "resume_only"
              ? "minimal"
              : aiSettings.reasoningEffort || "low",
        }),
      });

      const rawBody = await res.text();
      let json: {
        evaluation?: EvaluationReport;
        tailored?: TailoredResumeResult;
        changeSummary?: string;
        modelUsed?: string;
        providerUsed?: string;
        quota?: typeof quota;
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "Refresh timed out (504). Try Rewrite Resume Only or Minimal reasoning in AI Settings."
            : `Refresh failed (HTTP ${res.status}): ${rawBody.slice(0, 180)}`
        );
      }

      if (json.quota) setQuota(json.quota);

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
            ? `Delta rescored (${nextScore.toFixed(1)}/5) & rewrote resume`
            : `Delta rescored ${prevScore.toFixed(1)} → ${nextScore.toFixed(1)}/5 (${
                refreshDelta > 0
                  ? `+${refreshDelta.toFixed(1)}`
                  : refreshDelta.toFixed(1)
              })`
          : "Rewrote tailored resume from updated Master Resume";

      const updatedWs: ApplicationWorkspace = {
        ...ws,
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
        aiMeta: {
          provider: json.providerUsed || ws.aiMeta?.provider || "openrouter",
          model: json.modelUsed || ws.aiMeta?.model || "google/gemini-4-neon",
          mode: useByok ? "byok" : "free_hosted",
        },
      };

      setWorkspaces((prev) =>
        prev.map((item) => (item.id === ws.id ? updatedWs : item))
      );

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
          `Delta rescore done (${deltaText}): ${json.changeSummary || "Resume & gaps updated."}`
        );
      } else {
        showToast(
          "ok",
          json.changeSummary || "Tailored resume rewritten from your updated Master Resume."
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

  const handleAddProofAndRescore = async (
    ws: ApplicationWorkspace,
    gapLabel: string,
    proofText: string
  ): Promise<void> => {
    const cleanProof = proofText.trim();
    if (!cleanProof) return;

    const draftCard: Partial<BrainDumpCard> = {
      tag: "win",
      title: `Proof: ${gapLabel.slice(0, 60)}`,
      text: cleanProof,
    };
    const slot = findNonOverlappingSlot(boardCards, draftCard, 2);

    const newCard: BrainDumpCard = {
      id: `proof-${Date.now()}`,
      tag: "win",
      title: `Proof: ${gapLabel.slice(0, 60)}`,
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

    // Also add concise skill name to Master Resume competencies if not already present
    let nextMaster = master;
    const shortGap = gapLabel.trim();
    if (
      shortGap.length <= 42 &&
      !master.coreCompetencies.some(
        (c) => c.toLowerCase() === shortGap.toLowerCase()
      )
    ) {
      nextMaster = {
        ...master,
        coreCompetencies: [...master.coreCompetencies, shortGap],
      };
      setMaster(nextMaster);
    }

    const nextLiveBoardNotes = serializeLiveBoardNotes(nextCards);
    await handleRefreshWorkspace(
      ws,
      "delta_rescore",
      `Candidate just added verified proof for gap "${gapLabel}": ${cleanProof}`,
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
    const existingIdx = cards.findIndex((c) => c.title === CARD_TITLE);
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

  const handleApproveTermToMaster = (
    ws: ApplicationWorkspace,
    term: string
  ) => {
    const clean = term.trim();
    if (!clean) return;

    const alreadySkill = master.coreCompetencies.some(
      (c) => c.toLowerCase().trim() === clean.toLowerCase()
    );
    const nextMaster: MasterResume = alreadySkill
      ? master
      : {
          ...master,
          coreCompetencies: [...master.coreCompetencies, clean],
        };
    setMaster(nextMaster);

    const nextCards = appendVerifiedCanvasNote(
      boardCards,
      `Verified skill (${ws.job.company}): ${clean}`
    );
    setBoardCards(nextCards);

    const nextHash = computeMasterFingerprint(
      nextMaster,
      serializeLiveBoardNotes(nextCards)
    );
    const cleanedUnverified = (
      ws.tailored.integrityAudit.unverifiedTermsFlagged || []
    ).filter((t) => t.toLowerCase().trim() !== clean.toLowerCase());

    handleUpdateWorkspace({
      ...ws,
      evaluatedMasterHash: nextHash,
      tailored: {
        ...ws.tailored,
        integrityAudit: {
          ...ws.tailored.integrityAudit,
          fabricatedSkillsCount: 0,
          unverifiedTermsFlagged: cleanedUnverified,
        },
      },
      updatedAt: new Date().toISOString(),
    });

    showToast(
      "ok",
      `Verified "${clean}" — saved to Master Resume & YouDoYouCanvas (no AI rerun needed).`
    );
  };

  const handleSaveLiveEditToMaster = (
    ws: ApplicationWorkspace,
    payload: LiveEditMasterSyncPayload
  ) => {
    let nextMaster = master;
    let nextCards = boardCards;
    let addedBulletsCount = 0;
    let addedSkillsCount = 0;

    if (payload.section === "summary" && payload.text?.trim()) {
      nextCards = appendVerifiedCanvasNote(
        nextCards,
        `Summary angle (${ws.job.company}): ${payload.text.trim()}`
      );
    } else if (payload.section === "bullet" && payload.text?.trim()) {
      const bulletText = payload.text.trim();
      const targetIdx = nextMaster.experience.findIndex(
        (e) =>
          (payload.expId && e.id === payload.expId) ||
          (payload.company &&
            payload.role &&
            e.company.toLowerCase() === payload.company.toLowerCase() &&
            e.role.toLowerCase() === payload.role.toLowerCase()) ||
          (payload.company &&
            e.company.toLowerCase() === payload.company.toLowerCase())
      );

      if (targetIdx !== -1) {
        const targetRole = nextMaster.experience[targetIdx];
        const exists = targetRole.bullets.some(
          (b) => b.trim().toLowerCase() === bulletText.toLowerCase()
        );
        if (!exists) {
          nextMaster = {
            ...nextMaster,
            experience: nextMaster.experience.map((e, idx) =>
              idx === targetIdx
                ? { ...e, bullets: [...e.bullets, bulletText] }
                : e
            ),
          };
          addedBulletsCount = 1;
        }
      }

      nextCards = appendVerifiedCanvasNote(
        nextCards,
        `${payload.role ? `${payload.role} @ ${payload.company}` : ws.job.company}: ${bulletText}`
      );
    } else if (payload.section === "all") {
      // Merge any new competencies into Master Resume
      const existingSkills = new Set(
        nextMaster.coreCompetencies.map((c) => c.toLowerCase().trim())
      );
      const newSkills: string[] = [];
      for (const skill of payload.tailored.coreCompetencies) {
        const clean = skill.trim();
        if (!clean || existingSkills.has(clean.toLowerCase())) continue;
        existingSkills.add(clean.toLowerCase());
        newSkills.push(clean);
      }
      addedSkillsCount = newSkills.length;

      // Merge any new/edited bullets into matching Master Resume roles (preserving existing master bullets)
      const updatedExperience = nextMaster.experience.map((masterExp) => {
        const matchingTailored = payload.tailored.experience.find(
          (te) =>
            te.id === masterExp.id ||
            (te.company.toLowerCase() === masterExp.company.toLowerCase() &&
              te.role.toLowerCase() === masterExp.role.toLowerCase())
        );
        if (!matchingTailored) return masterExp;

        const existingBulletSet = new Set(
          masterExp.bullets.map((b) => b.trim().toLowerCase())
        );
        const additions: string[] = [];
        for (const b of matchingTailored.bullets) {
          const clean = b.trim();
          if (!clean || existingBulletSet.has(clean.toLowerCase())) continue;
          existingBulletSet.add(clean.toLowerCase());
          additions.push(clean);
        }
        addedBulletsCount += additions.length;
        return additions.length > 0
          ? { ...masterExp, bullets: [...masterExp.bullets, ...additions] }
          : masterExp;
      });

      nextMaster = {
        ...nextMaster,
        coreCompetencies: [...nextMaster.coreCompetencies, ...newSkills],
        experience: updatedExperience,
      };

      const noteParts: string[] = [];
      if (newSkills.length > 0) {
        noteParts.push(`Skills: ${newSkills.join(", ")}`);
      }
      if (addedBulletsCount > 0) {
        noteParts.push(`${addedBulletsCount} updated bullet(s) folded into Master Resume`);
      }
      if (noteParts.length > 0) {
        nextCards = appendVerifiedCanvasNote(
          nextCards,
          `Live resume edits (${ws.job.company}) — ${noteParts.join(" · ")}`
        );
      }
    }

    setMaster(nextMaster);
    setBoardCards(nextCards);

    const nextHash = computeMasterFingerprint(
      nextMaster,
      serializeLiveBoardNotes(nextCards)
    );
    handleUpdateWorkspace({
      ...ws,
      tailored: payload.tailored,
      evaluatedMasterHash: nextHash,
      updatedAt: new Date().toISOString(),
    });

    if (payload.section === "summary") {
      showToast("ok", "Saved summary note to YouDoYouCanvas.");
    } else if (payload.section === "bullet") {
      showToast(
        "ok",
        addedBulletsCount > 0
          ? "Saved bullet to your Master Resume & YouDoYouCanvas."
          : "Saved bullet note to YouDoYouCanvas."
      );
    } else {
      const summary = [
        addedSkillsCount > 0 ? `${addedSkillsCount} skill(s)` : "",
        addedBulletsCount > 0 ? `${addedBulletsCount} bullet(s)` : "",
      ]
        .filter(Boolean)
        .join(" and ");
      showToast(
        "ok",
        summary
          ? `Synced ${summary} back to Master Resume & YouDoYouCanvas (no AI rerun needed).`
          : "Live edits synced — Master Resume & Canvas are already up to date."
      );
    }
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
    saved: SavedLinkedInJob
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
      initialRelationship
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

  const dropSavedJobs = async (gone: SavedLinkedInJob[]) => {
    const keys = new Set(gone.map(linkedInJobKey));
    const keep = (item: SavedLinkedInJob) => !keys.has(linkedInJobKey(item));
    setLinkedInQueue((prev) => prev.filter(keep));
    saveLinkedInQueue(loadLinkedInQueue().filter(keep));
    if (!cloudReadyRef.current || keys.size === 0) return;
    if (!(await removeJobsFromAccount([...keys]))) {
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

  const handleSyncApplyPacket = useCallback(
    (ws: ApplicationWorkspace) => {
      const filename = buildResumeFilename(master.fullName, {
        title: ws.job.title,
        company: ws.job.company,
      });
      const packet = buildApplyPacketFromWorkspace(master, ws, `${filename}.pdf`);
      postToExtension("YOUDOYOU_WEB_SET_APPLY_PACKET", { packet });
      setApplyPacketSyncedId(ws.id);
      showToast(
        "ok",
        `Loaded ${ws.job.company} Apply Packet into Chrome Sidekick — upload ${filename}.pdf and you still press submit.`
      );
    },
    [master, postToExtension, showToast]
  );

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
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (useByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const res = await fetch("/api/master-resume", {
        method: "POST",
        headers,
        body: JSON.stringify({
          rawResumeText: payload.rawText,
          existingMaster: payload.existingMaster,
          brainDumpNotes: payload.brainDumpNotes,
          interviewAnswers: payload.answers,
          mode: useByok ? "byok" : "free_hosted",
          provider: aiSettings.provider,
          model: aiSettings.model,
          reasoningEffort: payload.existingMaster ? "minimal" : "low",
        }),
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
        quota?: typeof quota;
        error?: string;
      } = {};
      try {
        json = JSON.parse(rawBody) as typeof json;
      } catch {
        throw new Error(
          res.status === 504
            ? "Master Resume fold timed out on the server (504). Try folding fewer notes at once or retrying."
            : `Master Resume sync failed (HTTP ${res.status}): ${rawBody.slice(0, 180)}`
        );
      }

      if (json.quota) setQuota(json.quota);

      if (!res.ok || !json.masterResume) {
        if (res.status === 429 || res.status === 503) {
          setAccountInitialTab("ai");
          setAccountModalOpen(true);
        }
        throw new Error(
          json.error || `Master Resume build failed (HTTP ${res.status}).`
        );
      }

      const built = json.masterResume;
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
          json.changeSummary || "Merged Canvas notes into Master Resume."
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
        json.changeSummary || "Master Resume & YouDoYouCanvas synced cleanly."
      );
      return built;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not build Master Resume."
      );
      return null;
    } finally {
      setIsBuildingMaster(false);
    }
  };

  const handleAppendLizMemory = useCallback((incoming: LizMemoryEntry[]) => {
    if (incoming.length === 0) return;
    setLizMemory((prev) => sanitizeLizMemory([...prev, ...incoming]));
  }, []);

  const handleClearLizMemory = useCallback(() => {
    clearLizMemory(user?.id || null);
    setLizMemory([]);
    showToast("ok", "Cleared Real-Talk Liz's chat memory.");
  }, [user, showToast]);

  const handleVoiceComplete = async (transcript: string) => {
    setVoiceModalOpen(false);
    if (!transcript.trim()) return;

    const draftCard: Partial<BrainDumpCard> = {
      tag: "win",
      title: "Real-Talk Liz Notes",
      text: transcript.trim(),
    };
    const slot = findNonOverlappingSlot(boardCards, draftCard, 2);

    const voiceCard: BrainDumpCard = {
      id: `voice-${Date.now()}`,
      tag: "win",
      title: "Real-Talk Liz Notes",
      text: transcript.trim(),
      x: slot.x,
      y: slot.y,
      z: boardCards.reduce((acc, c) => Math.max(acc, c.z || 1), 1) + 1,
      createdAt: new Date().toISOString(),
      source: "voice_nebula",
      folded: false,
    };

    setBoardCards((prev) => [...prev, voiceCard]);
    setOnboardingOpen(false);
    setOnboardingCompleted(true);
    setRoom("board");
    showToast(
      "ok",
      "Pinned your Real-Talk Liz notes onto YouDoYouCanvas—live on every job evaluation."
    );
  };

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
        onExploreDemo={() => {
          window.sessionStorage.setItem(DEMO_BYPASS_KEY, "1");
          setDemoBypass(true);
          consumePendingLinkedInImport();
        }}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  return (
    <div className="ydy-studio-shell flex min-h-screen flex-col">
      {/* Modals & Non-blocking Floating Real-Talk Liz Voice Coach */}
      <OnboardingWizard
        open={onboardingOpen}
        userName={user?.name || "there"}
        onBuildFromUpload={async (payload) => handleBuildMaster(payload)}
        onLaunchVoiceInstead={() => {
          setOnboardingOpen(false);
          setRoom("board");
          setVoiceModalOpen(true);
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

      <NebulaVoiceInterview
        open={voiceModalOpen}
        rawResumeText={masterResumeToMarkdown(master)}
        boardNotesText={liveBoardNotes.join("\n")}
        memory={lizMemory}
        activeScreenLabel={activeScreenLabel}
        activeScreenContext={activeScreenContext}
        activeJobDescription={activeJobDescription}
        activeJobLabel={activeJobLabel}
        availableJobs={availableJobsForLiz}
        activeRoom={room}
        activeJobStage={jobStage}
        initialFocusPrompt={lizFocusPrompt}
        aiSettings={aiSettings}
        onClose={() => {
          setVoiceModalOpen(false);
          setLizFocusPrompt("");
        }}
        onCompleteTranscript={(t) => void handleVoiceComplete(t)}
        onAppendMemory={handleAppendLizMemory}
        onClearMemory={handleClearLizMemory}
        onQuotaRefresh={refreshQuota}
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
        onOpenLinkedInImport={() => {
          postToExtension("YOUDOYOU_WEB_PING");
          setLinkedInModalOpen(true);
        }}
        linkedInQueueCount={pendingLinkedInCount}
        isEvaluating={isEvaluating}
      />

      <LinkedInImportModal
        open={linkedInModalOpen}
        extensionConnected={extensionConnected}
        extensionVersion={extensionVersion}
        jobs={linkedInQueue}
        highlightedJobId={highlightedLinkedInId}
        isEvaluating={isEvaluating}
        onClose={() => {
          setLinkedInModalOpen(false);
          setHighlightedLinkedInId(null);
        }}
        onSyncExtension={() => {
          postToExtension("YOUDOYOU_WEB_PING");
          showToast(
            "ok",
            extensionConnected
              ? "Synced saved LinkedIn jobs from Chrome extension."
              : "Checked for YouDoYou LinkedIn Clipper extension."
          );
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
        extensionConnected={extensionConnected}
        aiSettings={aiSettings}
        isEvaluating={isEvaluating}
        onClose={() => setInboxModalOpen(false)}
        onFileCommsToWorkspace={handleFileInboxComms}
        onEvaluateJobLead={handleEvaluateJobLead}
        onMarkCapturedProcessed={handleMarkCapturedProcessed}
        onRemoveCaptured={handleRemoveCaptured}
        onClearCaptured={handleClearCaptured}
        onOpenExtensionModal={() => {
          setInboxModalOpen(false);
          postToExtension("YOUDOYOU_WEB_PING");
          setLinkedInModalOpen(true);
        }}
        onNotify={showToast}
      />

      {trackerImportOpen && (
        <TrackerImportModal
          workspaces={workspaces}
          onClose={() => setTrackerImportOpen(false)}
          onImport={(imported) => {
            setWorkspaces((prev) => [...prev, ...imported]);
            if (!activeWorkspace) setActiveId(imported[0].id);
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
        extensionConnected={extensionConnected}
        isEvaluating={isEvaluating}
        onClose={() => setNewJobOpen(false)}
        onEvaluateJob={async (job) => Boolean(await handleEvaluateJob(job))}
        onOpenSearchModal={() => setJobSearchOpen(true)}
        onOpenLinkedInModal={() => {
          postToExtension("YOUDOYOU_WEB_PING");
          setLinkedInModalOpen(true);
        }}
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

      {/* Floating Toast */}
      {toast && (
        <button
          type="button"
          onClick={() => setToast(null)}
          title="Click to dismiss"
          className={`modal-enter fixed right-4 bottom-5 left-4 z-[60] flex items-start gap-2.5 rounded-[18px] border bg-surface-elevated px-4 py-3 text-left text-xs font-semibold shadow-2xl sm:right-auto sm:left-5 sm:max-w-md ${
            toast.kind === "ok"
              ? "border-tone-pass-border text-tone-pass-ink"
              : "border-tone-stop-border text-tone-stop-ink"
          }`}
        >
          <span
            aria-hidden="true"
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
              toast.kind === "ok" ? "bg-tone-pass-solid" : "bg-tone-stop-solid"
            }`}
          />
          <span className="min-w-0 flex-1 leading-snug">{toast.text}</span>
        </button>
      )}

      {/* Floating macOS 27 Liquid Glass Window Toolbar (content glides softly beneath!) */}
      <header className="sticky top-2.5 z-30 mx-auto w-full max-w-[1440px] px-3 pt-2.5 sm:px-6">
        <div className="ydy-glass-bar rounded-[18px] px-2.5 py-2 sm:px-4">
          <div className="flex min-w-0 items-center justify-between gap-1.5 sm:gap-3">
            {/* macOS Squircle App Identity */}
            <div className="flex min-w-0 shrink-0 items-center gap-2">
              <div className="ydy-app-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] font-display text-[11.5px] font-extrabold tracking-tight text-white">
                YDY
              </div>
              <span className="font-display text-[14.5px] font-bold tracking-[-0.025em] text-ink-1 sm:text-[15.5px]">
                YouDoYou
              </span>
            </div>

            {/* macOS Segmented Liquid Glass Room Switcher */}
            <nav
              aria-label="Primary studio rooms"
              className="ydy-segmented hidden items-center gap-1 rounded-xl p-1 md:flex"
            >
              <button
                type="button"
                onClick={() => setRoom("board")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-xs font-semibold transition-colors ${
                  room === "board"
                    ? "ydy-segmented-active"
                    : "text-ink-2 hover:text-ink-1"
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">Career Vault</span>
              </button>
              <button
                type="button"
                onClick={() => setRoom("jobs")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-xs font-semibold transition-colors ${
                  room === "jobs"
                    ? "ydy-segmented-active"
                    : "text-ink-2 hover:text-ink-1"
                }`}
              >
                <Briefcase className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">Jobs</span>
              </button>
              <button
                type="button"
                onClick={() => setRoom("pipeline")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-xs font-semibold transition-colors ${
                  room === "pipeline"
                    ? "ydy-segmented-active"
                    : "text-ink-2 hover:text-ink-1"
                }`}
              >
                <Kanban className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">
                  Pipeline{" "}
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">
                    ({workspaces.length})
                  </span>
                </span>
                {pendingInboxCount > 0 && (
                  <span
                    title={`${pendingInboxCount} unread captured LinkedIn inbox item(s)`}
                    className="rounded-full bg-tone-pass-solid px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums"
                  >
                    {pendingInboxCount}
                  </span>
                )}
              </button>
            </nav>

            {/* Right Utility Cluster (tuned so all controls stay inside 390px with zero clipping) */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setVoiceModalOpen((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2 text-[11.5px] font-semibold transition-colors sm:h-9 sm:gap-2 sm:px-3.5 sm:text-xs ${
                  voiceModalOpen
                    ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                    : "border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover"
                }`}
                title="Pull up Real-Talk Liz anytime while viewing your screen"
              >
                <span className="nebula-dot h-2 w-2 shrink-0 rounded-full" />
                <span className="hidden whitespace-nowrap lg:inline">
                  Real-Talk Liz
                </span>
                <span className="whitespace-nowrap lg:hidden">Liz</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  postToExtension("YOUDOYOU_WEB_PING");
                  setNewJobOpen(true);
                }}
                className="ydy-tint-btn inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold sm:h-9 sm:gap-1.5 sm:px-4 sm:text-xs"
                title="Paste a job URL/JD, search 17 live ATS boards, or open your LinkedIn Clipper queue"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden whitespace-nowrap sm:inline">
                  Add / Find Job
                </span>
                <span className="whitespace-nowrap sm:hidden">Add</span>
                {pendingLinkedInCount > 0 && (
                  <span className="rounded-full border border-white/25 bg-black/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                    {pendingLinkedInCount}
                  </span>
                )}
              </button>

              <GlassStudioControl />

              <button
                type="button"
                onClick={() => {
                  setAccountInitialTab("privacy");
                  setAccountModalOpen(true);
                }}
                className="inline-flex h-8 w-8 items-center justify-center gap-2 rounded-full border border-hairline bg-surface-well text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover sm:h-9 sm:w-auto sm:px-2.5"
                title="Account, Privacy, Wipe Data & Delete Account"
              >
                {user?.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    className="h-5 w-5 rounded-full ring-1 ring-hairline-strong"
                  />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-tone-pass-ink" />
                )}
                <span className="hidden whitespace-nowrap md:inline">
                  {user ? user.name.split(" ")[0] : "Demo · Sign In"}
                </span>
              </button>
            </div>
          </div>

          {/* Compact mobile room switcher (< md) */}
          <nav
            aria-label="Mobile studio rooms"
            className="ydy-segmented mt-2 grid grid-cols-3 gap-1 rounded-xl p-1 md:hidden"
          >
            <button
              type="button"
              onClick={() => setRoom("board")}
              className={`inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-[9px] px-2 text-[11px] font-semibold transition-colors ${
                room === "board"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Vault</span>
            </button>
            <button
              type="button"
              onClick={() => setRoom("jobs")}
              className={`inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-[9px] px-2 text-[11px] font-semibold transition-colors ${
                room === "jobs"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              <Briefcase className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Jobs</span>
            </button>
            <button
              type="button"
              onClick={() => setRoom("pipeline")}
              className={`inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-[9px] px-2 text-[11px] font-semibold transition-colors ${
                room === "pipeline"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              <Kanban className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate tabular-nums">
                Pipeline ({workspaces.length})
              </span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <div className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-5 sm:px-6">
        {/* ROOM 1: JOBS */}
        {room === "jobs" &&
          (!activeWorkspace ? (
            <div className="mx-auto max-w-2xl py-14 text-center">
              <div className="studio-card rounded-[18px] p-6 sm:p-10">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-tone-info-border bg-tone-info-bg text-tone-info-ink">
                  <Search className="h-6 w-6" />
                </div>
                <h2 className="mt-4 font-display text-2xl font-extrabold text-ink-1">
                  Find or evaluate your first real job
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-2">
                  Zero fake demo jobs in your account. Search live Greenhouse, Ashby, and remote employer boards, clip jobs from LinkedIn with our Chrome extension, or paste any posting URL/JD directly.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setJobSearchOpen(true)}
                    className="ydy-tint-btn inline-flex items-center gap-2 rounded-[10px] px-5 py-2.5 text-sm font-semibold"
                  >
                    <Search className="h-4 w-4" />
                    Search Live Open Jobs
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      postToExtension("YOUDOYOU_WEB_PING");
                      setLinkedInModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-[10px] border border-tone-info-border bg-tone-info-bg px-5 py-2.5 text-sm font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
                  >
                    <Puzzle className="h-4 w-4" />
                    LinkedIn Clipper
                    {pendingLinkedInCount > 0 && (
                      <span className="rounded-full bg-tone-info-solid px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                        {pendingLinkedInCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewJobOpen(true)}
                    className="inline-flex items-center gap-2 rounded-[10px] border border-hairline bg-surface-well px-5 py-2.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                  >
                    <Plus className="h-4 w-4" />
                    Paste Job URL or JD
                  </button>
                </div>

                {pendingLinkedInCount > 0 && (
                  <div className="mt-7 rounded-xl border border-tone-info-border bg-tone-info-bg p-4 text-left">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-tone-info-ink tabular-nums">
                        Saved from LinkedIn ({pendingLinkedInCount} ready to score)
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkedInModalOpen(true)}
                        className="shrink-0 text-xs font-semibold text-tone-info-ink hover:underline"
                      >
                        View all →
                      </button>
                    </div>
                    <div className="space-y-2">
                      {linkedInQueue
                        .filter((j) => !j.evaluatedWorkspaceId)
                        .slice(0, 4)
                        .map((item) => (
                          <div
                            key={item.id}
                            className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-panel px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-ink-1">
                                {item.title}
                              </div>
                              <div className="truncate text-[11px] text-ink-2">
                                {item.company} · {item.location}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isEvaluating}
                              onClick={() => void handleEvaluateSavedLinkedInJob(item)}
                              className="ydy-tint-btn shrink-0 rounded-[10px] px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                            >
                              Evaluate Fit
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-6 lg:flex-row">
              <aside className="w-full min-w-0 shrink-0 space-y-3 lg:w-68">
                {pendingLinkedInCount > 0 && (
                  <div className="rounded-[18px] border border-tone-info-border bg-tone-info-bg p-3">
                    <div className="mb-2 flex items-center justify-between gap-2 px-1">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-tone-info-ink tabular-nums">
                        <Puzzle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          LinkedIn Queue ({pendingLinkedInCount})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkedInModalOpen(true)}
                        className="shrink-0 text-[11px] font-semibold text-tone-info-ink hover:underline"
                      >
                        Manage
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {linkedInQueue
                        .filter((j) => !j.evaluatedWorkspaceId)
                        .slice(0, 5)
                        .map((item) => (
                          <div
                            key={item.id}
                            className="min-w-0 rounded-xl border border-hairline bg-surface-panel p-2.5"
                          >
                            <div className="line-clamp-1 text-xs font-semibold text-ink-1">
                              {item.company}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-[11px] text-ink-2">
                              {item.title}
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <span className="truncate text-[10px] text-ink-3">
                                {item.location}
                              </span>
                              <button
                                type="button"
                                disabled={isEvaluating}
                                onClick={() => void handleEvaluateSavedLinkedInJob(item)}
                                className="ydy-tint-btn shrink-0 rounded-[10px] px-2.5 py-1 text-[10px] font-semibold disabled:opacity-50"
                              >
                                Score Fit
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                <div className="ydy-glass-sidebar rounded-[18px] p-3">
                  <div className="mb-2.5 flex items-center justify-between gap-2 px-2">
                    <span className="text-xs font-semibold tracking-[-0.01em] text-ink-1">
                      Evaluated Jobs{" "}
                      <span className="font-mono font-medium text-ink-3 tabular-nums">
                        ({workspaces.length})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        postToExtension("YOUDOYOU_WEB_PING");
                        setNewJobOpen(true);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-tone-info-border bg-tone-info-bg px-2.5 py-1 text-[11px] font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
                    >
                      <Plus className="h-3 w-3" />
                      Add / Find
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {workspaces.map((ws) => {
                      const selected = ws.id === activeWorkspace.id;
                      const score = ws.evaluation.overallScore;
                      const isSkipVerdict =
                        ws.evaluation.verdict === "skip" || score < 2.6;
                      const badge = !hasFitScore(ws)
                        ? "border-hairline bg-surface-well text-ink-3"
                        : isSkipVerdict
                        ? "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink"
                        : score >= 4.0
                        ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                        : score >= 3.3
                        ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                        : "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink";
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={() => setActiveId(ws.id)}
                          className={`w-full min-w-0 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                            selected
                              ? "border-tone-info-border bg-surface-selected text-ink-1"
                              : "border-transparent bg-transparent text-ink-1 hover:border-hairline hover:bg-surface-hover"
                          }`}
                        >
                          <div className="flex min-w-0 items-start justify-between gap-2">
                            <span className="line-clamp-1 min-w-0 text-[12.5px] font-semibold tracking-[-0.01em] text-ink-1">
                              {ws.job.company}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${badge}`}
                            >
                              {formatFitScore(ws)}
                            </span>
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-ink-2">
                            {ws.job.title}
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                            <span
                              className={`truncate capitalize ${
                                selected
                                  ? "font-medium text-tone-info-ink"
                                  : "text-ink-3"
                              }`}
                            >
                              {ws.evaluation.verdict === "skip" && !ws.imported
                                ? "Skip recommended"
                                : TRACKER_STATUS_LABELS[ws.trackerStatus]}
                            </span>
                            {ws.isDemo && (
                              <span className="shrink-0 rounded-full border border-hairline bg-surface-well px-1.5 py-0.5 font-mono text-[10px] text-ink-3">
                                Demo
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </aside>

              <main className="min-w-0 flex-1 space-y-5">
                {activeWorkspace.imported && (
                  <ImportedJobPanel
                    key={activeWorkspace.id}
                    workspace={activeWorkspace}
                    isEvaluating={isEvaluating}
                    onScorePosting={(rawText) =>
                      void handleEvaluateJob(
                        { ...activeWorkspace.job, rawText },
                        undefined,
                        activeWorkspace
                      )
                    }
                  />
                )}

                {/* Guided 3-Step Job Progress Rail with Live Status Ticks */}
                {!activeWorkspace.imported && (() => {
                  const score = activeWorkspace.evaluation.overallScore;
                  const isSkip =
                    activeWorkspace.evaluation.verdict === "skip" || score < 2.6;
                  const isStrong =
                    activeWorkspace.evaluation.verdict === "strong_apply";
                  const warmth = activeWorkspace.relationship?.warmth || "cold";
                  const hasWarm = warmth !== "cold";
                  const isAppliedOrFurther =
                    activeWorkspace.trackerStatus === "applied" ||
                    activeWorkspace.trackerStatus === "interviewing" ||
                    activeWorkspace.trackerStatus === "offer";
                  const isClosedOut =
                    activeWorkspace.trackerStatus === "rejected" ||
                    activeWorkspace.trackerStatus === "no_answer";
                  const isAutoFinding =
                    autoDirectLookupId === activeWorkspace.id;
                  const hasDirectLink = Boolean(
                    activeWorkspace.job.directApplyUrl ||
                      (activeWorkspace.job.url &&
                        !needsDirectApplyLookup(activeWorkspace.job.url))
                  );

                  const step1Tick = isSkip
                    ? `${score.toFixed(1)} · Skip`
                    : isStrong
                    ? `${score.toFixed(1)} · Strong Apply`
                    : `${score.toFixed(1)} · Tailor`;
                  const step1Tone = isSkip
                    ? "text-tone-stop-ink"
                    : isStrong
                    ? "text-tone-pass-ink"
                    : "text-tone-info-ink";

                  const step2Tick =
                    activeFlaggedCount > 0
                      ? `${activeFlaggedCount} term${
                          activeFlaggedCount === 1 ? "" : "s"
                        } to verify`
                      : "Verified & PDF Ready";
                  const step2Tone =
                    activeFlaggedCount > 0
                      ? "text-tone-warn-ink"
                      : "text-tone-pass-ink";

                  const step3Tick = isClosedOut
                    ? TRACKER_STATUS_LABELS[activeWorkspace.trackerStatus]
                    : isAppliedOrFurther
                    ? activeWorkspace.trackerStatus === "applied"
                      ? "Applied ✓"
                      : activeWorkspace.trackerStatus === "interviewing"
                      ? "Interviewing"
                      : "Offer 🎉"
                    : hasWarm
                    ? WARMTH_META[warmth].shortLabel
                    : isAutoFinding
                    ? "Finding direct link..."
                    : hasDirectLink
                    ? "Direct Link Ready"
                    : "Submit Gate";
                  const step3Tone = isClosedOut
                    ? "text-ink-3"
                    : isAppliedOrFurther
                    ? "text-tone-pass-ink"
                    : hasWarm
                    ? "text-tone-pass-ink"
                    : isAutoFinding
                    ? "text-tone-info-ink"
                    : hasDirectLink
                    ? "text-tone-info-ink"
                    : "text-ink-3";

                  const nextBestStep: {
                    label: string;
                    onClick: () => void;
                  } | null = isSkip || isClosedOut
                    ? null
                    : activeFlaggedCount > 0 && jobStage !== "tailor"
                    ? {
                        label: `Verify ${activeFlaggedCount} Flagged Term${
                          activeFlaggedCount === 1 ? "" : "s"
                        }`,
                        onClick: () => setJobStage("tailor"),
                      }
                    : jobStage === "scorecard"
                    ? {
                        label: "Review Tailored PDF",
                        onClick: () => setJobStage("tailor"),
                      }
                    : jobStage === "tailor" && activeFlaggedCount === 0
                    ? {
                        label: hasWarm
                          ? "Message Contact & Submit"
                          : "Direct Apply & Submit",
                        onClick: () => setJobStage("apply"),
                      }
                    : null;

                  const railSteps: Array<{
                    id: JobStage;
                    num: string;
                    title: string;
                    tick: string;
                    tickTone: string;
                    icon: React.ReactNode;
                  }> = [
                    {
                      id: "scorecard",
                      num: "1",
                      title: "Fit Score",
                      tick: step1Tick,
                      tickTone: step1Tone,
                      icon: isSkip ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-tone-stop-ink" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-tone-pass-ink" />
                      ),
                    },
                    {
                      id: "tailor",
                      num: "2",
                      title: "Honest Resume & PDF",
                      tick: step2Tick,
                      tickTone: step2Tone,
                      icon:
                        activeFlaggedCount > 0 ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-tone-warn-ink" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-tone-pass-ink" />
                        ),
                    },
                    {
                      id: "apply",
                      num: "3",
                      title: "Interview & Submit",
                      tick: step3Tick,
                      tickTone: step3Tone,
                      icon: isAutoFinding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-tone-info-ink" />
                      ) : isAppliedOrFurther || hasDirectLink || hasWarm ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-tone-pass-ink" />
                      ) : (
                        <span className="h-2 w-2 rounded-full border border-hairline-strong bg-surface-well" />
                      ),
                    },
                  ];

                  return (
                    <div className="space-y-1.5">
                      <div className="studio-card flex flex-col gap-2 rounded-[18px] p-1.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 sm:grid-cols-3">
                          {railSteps.map((st) => {
                            const active = jobStage === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => setJobStage(st.id)}
                                className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                                  active
                                    ? "border-tone-info-border bg-surface-selected text-ink-1"
                                    : "border-transparent bg-transparent text-ink-2 hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                                    <span
                                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold tabular-nums ${
                                        active
                                          ? "bg-tone-info-solid text-white"
                                          : "border border-hairline bg-surface-well text-ink-2"
                                      }`}
                                    >
                                      {st.num}
                                    </span>
                                    <span className="truncate">{st.title}</span>
                                  </div>
                                  <div
                                    className={`mt-0.5 truncate pl-5.5 text-[11px] font-semibold tabular-nums ${st.tickTone}`}
                                  >
                                    {st.tick}
                                  </div>
                                </div>
                                <span className="shrink-0">
                                  {active ? (
                                    <span className="inline-block h-2 w-2 rounded-full bg-tone-info-solid" />
                                  ) : (
                                    st.icon
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {nextBestStep && (
                          <button
                            type="button"
                            onClick={nextBestStep.onClick}
                            className="ydy-tint-btn inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                          >
                            <span className="whitespace-nowrap">
                              {nextBestStep.label}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        )}
                      </div>

                      {user && cloudSavedAt && (
                        <div className="flex justify-end px-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-3">
                            <CloudCheck className="h-3.5 w-3.5 text-tone-pass-ink" />
                            Synced to private Supabase vault
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {!activeWorkspace.imported && jobStage === "scorecard" && (
                  <ScorecardTab
                    workspace={activeWorkspace}
                    isMasterStale={Boolean(
                      !activeWorkspace.isDemo &&
                        activeWorkspace.evaluatedMasterHash &&
                        activeWorkspace.evaluatedMasterHash !== currentMasterHash
                    )}
                    isRefreshing={isRefreshingWorkspace}
                    isFindingDirectAuto={
                      autoDirectLookupId === activeWorkspace.id
                    }
                    flaggedTermsCount={activeFlaggedCount}
                    onGoTailor={() => setJobStage("tailor")}
                    onGoApply={() => setJobStage("apply")}
                    onFindDirectLink={handleFindDirectLink}
                    onRefreshWorkspace={(scope, userNote) =>
                      handleRefreshWorkspace(activeWorkspace, scope, userNote)
                    }
                    onAddProofAndRescore={(gapLabel, proofText) =>
                      handleAddProofAndRescore(
                        activeWorkspace,
                        gapLabel,
                        proofText
                      )
                    }
                    onMarkSkipped={() => {
                      handleUpdateWorkspace({
                        ...activeWorkspace,
                        trackerStatus: "skipped",
                        updatedAt: new Date().toISOString(),
                      });
                      showToast(
                        "ok",
                        `Archived ${activeWorkspace.job.company} as Skipped—time saved.`
                      );
                    }}
                  />
                )}

                {!activeWorkspace.imported && jobStage === "tailor" && (
                  <TailorDiffTab
                    key={activeWorkspace.id}
                    master={master}
                    workspace={activeWorkspace}
                    template={template}
                    liveBoardNotes={liveBoardNotes}
                    isMasterStale={Boolean(
                      !activeWorkspace.isDemo &&
                        activeWorkspace.evaluatedMasterHash &&
                        activeWorkspace.evaluatedMasterHash !== currentMasterHash
                    )}
                    isRefreshing={isRefreshingWorkspace}
                    onChangeTemplate={setTemplate}
                    onGoApply={() => setJobStage("apply")}
                    onReviewWithLiz={() => setVoiceModalOpen(true)}
                    onRefreshWorkspace={(scope, userNote) =>
                      handleRefreshWorkspace(activeWorkspace, scope, userNote)
                    }
                    onUpdateTailored={(nextTailored) =>
                      handleUpdateWorkspace({
                        ...activeWorkspace,
                        tailored: nextTailored,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    onApproveTermToMaster={(term) =>
                      handleApproveTermToMaster(activeWorkspace, term)
                    }
                    onSaveLiveEditToMaster={(payload) =>
                      handleSaveLiveEditToMaster(activeWorkspace, payload)
                    }
                  />
                )}

                {!activeWorkspace.imported && jobStage === "apply" && (
                  <ApplyPrepTab
                    key={activeWorkspace.id}
                    master={master}
                    workspace={activeWorkspace}
                    template={template}
                    isFindingDirectAuto={
                      autoDirectLookupId === activeWorkspace.id
                    }
                    extensionConnected={extensionConnected}
                    applyPacketSyncedId={applyPacketSyncedId}
                    onUpdateWorkspace={handleUpdateWorkspace}
                    onFindDirectLink={handleFindDirectLink}
                    onSyncApplyPacket={handleSyncApplyPacket}
                    onOpenExtensionModal={() => {
                      postToExtension("YOUDOYOU_WEB_PING");
                      setLinkedInModalOpen(true);
                    }}
                    onGoTracker={() => setRoom("pipeline")}
                  />
                )}
              </main>
            </div>
          ))}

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
                  "No new unfolded Canvas notes to fold — your Master Resume is already up to date."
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
            saveStatus={vaultSaveStatus}
            isSignedIn={Boolean(user)}
            lastFoldSummary={lastFoldSummary}
            onSaveNow={() => void flushVaultSave()}
            onOpenUploader={() => setOnboardingOpen(true)}
            onLaunchVoice={(focusPrompt) => openLizWithFocus(focusPrompt)}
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
            onOpenInboxAgent={() => {
              postToExtension("YOUDOYOU_WEB_PING");
              setInboxModalOpen(true);
            }}
            onOpenImport={() => setTrackerImportOpen(true)}
          />
        )}
      </div>

      {/* Whisper-quiet Footer */}
      <footer className="border-t border-hairline bg-surface-chrome">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-4 py-3.5 text-xs text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="min-w-0">
            <strong className="font-semibold text-ink-1">YouDoYou</strong> · Independent MIT studio based on{" "}
            <a
              href="https://github.com/career-ops-hq/career-ops"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-ink-2 underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-ink-1"
            >
              career-ops
            </a>{" "}
            and{" "}
            <a
              href="https://github.com/joewilsonai/d2h2"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-ink-2 underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-ink-1"
            >
              Dumped2Hire
            </a>
            . Never auto-submits.
          </p>
          <button
            type="button"
            onClick={() => {
              setAccountInitialTab("privacy");
              setAccountModalOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-ink-3 transition-colors hover:text-ink-1"
          >
            <Sparkles className="h-3 w-3 text-tone-pass-ink" />
            Privacy · Wipe / Blank Slate · Delete Account
          </button>
        </div>
      </footer>
    </div>
  );
}
