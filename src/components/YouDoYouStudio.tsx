"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ClipboardCheck,
  FileDiff,
  FileUser,
  Gauge,
  Kanban,
  KeyRound,
  Plus,
  Sparkles,
} from "lucide-react";
import {
  buildDemoBoardCards,
  masterResumeToBoardCards,
  serializeLiveBoardNotes,
  type BrainDumpCard,
} from "@/lib/board-sync";
import { masterResumeToMarkdown } from "@/lib/cv-renderer";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "@/lib/demo-data";
import {
  loadAiSettings,
  loadMasterResume,
  loadWorkspaces,
  saveAiSettings,
  saveMasterResume,
  saveWorkspaces,
  type StoredAiSettings,
} from "@/lib/storage";
import type {
  ApplicationWorkspace,
  CvTemplateId,
  EvaluationReport,
  JobPosting,
  MasterResume,
  TailoredResumeResult,
} from "@/lib/types";
import { ApplyPrepTab } from "./ApplyPrepTab";
import { MasterResumeTab } from "./MasterResumeTab";
import { NebulaVoiceInterview } from "./NebulaVoiceInterview";
import { NewJobModal } from "./NewJobModal";
import { ScorecardTab } from "./ScorecardTab";
import { SettingsModal } from "./SettingsModal";
import { TailorDiffTab } from "./TailorDiffTab";
import { TrackerTab } from "./TrackerTab";

type WorkspaceTab = "scorecard" | "tailor" | "apply" | "master" | "tracker";

const BOARD_STORAGE_KEY = "youdoyou.milanoteBoard.v2";

export function YouDoYouStudio() {
  const [master, setMaster] = useState<MasterResume>(DEMO_MASTER_RESUME);
  const [boardCards, setBoardCards] = useState<BrainDumpCard[]>(() =>
    buildDemoBoardCards(DEMO_MASTER_RESUME)
  );
  const [workspaces, setWorkspaces] =
    useState<ApplicationWorkspace[]>(DEMO_WORKSPACES);
  const [activeId, setActiveId] = useState<string>(DEMO_WORKSPACES[0].id);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("scorecard");
  const [template, setTemplate] = useState<CvTemplateId>("modern");
  const [aiSettings, setAiSettings] = useState<StoredAiSettings>({
    mode: "free_hosted",
    provider: "anthropic",
    apiKey: "",
    model: "",
  });
  const [hydrated, setHydrated] = useState(false);

  const [newJobOpen, setNewJobOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isBuildingMaster, setIsBuildingMaster] = useState(false);
  const [toast, setToast] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [quota, setQuota] = useState<{
    hostedKeyAvailable: boolean;
    ipRemaining: number;
    ipLimit: number;
    globalRemaining: number;
  } | null>(null);

  const showToast = useCallback((kind: "ok" | "error", text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refreshQuota = useCallback(async () => {
    try {
      const res = await fetch("/api/quota");
      if (res.ok) {
        const data = (await res.json()) as {
          hostedKeyAvailable: boolean;
          ipRemaining: number;
          ipLimit: number;
          globalRemaining: number;
        };
        setQuota(data);
      }
    } catch {
      // ignore offline quota check
    }
  }, []);

  useEffect(() => {
    const loadedMaster = loadMasterResume(DEMO_MASTER_RESUME);
    const loadedWs = loadWorkspaces(DEMO_WORKSPACES);
    const loadedAi = loadAiSettings();
    setMaster(loadedMaster);
    setWorkspaces(loadedWs);
    setActiveId(loadedWs[0]?.id || DEMO_WORKSPACES[0].id);
    setAiSettings(loadedAi);

    try {
      const savedBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
      if (savedBoard) {
        const parsed = JSON.parse(savedBoard) as BrainDumpCard[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setBoardCards(parsed);
        } else {
          setBoardCards(buildDemoBoardCards(loadedMaster));
        }
      } else {
        setBoardCards(buildDemoBoardCards(loadedMaster));
      }
    } catch {
      setBoardCards(buildDemoBoardCards(loadedMaster));
    }

    setHydrated(true);
    void refreshQuota();
  }, [refreshQuota]);

  useEffect(() => {
    if (!hydrated) return;
    saveMasterResume(master);
  }, [master, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(boardCards));
    } catch {
      // ignore quota
    }
  }, [boardCards, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveWorkspaces(workspaces);
  }, [workspaces, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveAiSettings(aiSettings);
  }, [aiSettings, hydrated]);

  const activeWorkspace =
    workspaces.find((w) => w.id === activeId) || workspaces[0];

  const liveBoardNotes = useMemo(
    () => serializeLiveBoardNotes(boardCards),
    [boardCards]
  );

  const handleUpdateWorkspace = (next: ApplicationWorkspace) => {
    setWorkspaces((prev) => prev.map((w) => (w.id === next.id ? next : w)));
  };

  const handleDeleteWorkspace = (id: string) => {
    setWorkspaces((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (next.length === 0) return DEMO_WORKSPACES;
      if (activeId === id) setActiveId(next[0].id);
      return next;
    });
  };

  const handleEvaluateJob = async (job: JobPosting) => {
    setIsEvaluating(true);
    try {
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (useByok) {
        headers["x-byok-key"] = aiSettings.apiKey.trim();
      }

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
        }),
      });

      const json = (await res.json()) as {
        jobParsed?: Partial<JobPosting>;
        evaluation?: EvaluationReport;
        tailored?: TailoredResumeResult;
        modelUsed?: string;
        providerUsed?: string;
        quota?: typeof quota;
        error?: string;
      };

      if (json.quota) setQuota(json.quota);

      if (!res.ok || !json.evaluation || !json.tailored) {
        if (res.status === 429) {
          setSettingsOpen(true);
        }
        throw new Error(json.error || "Evaluation failed.");
      }

      const mergedJob: JobPosting = {
        ...job,
        title: json.jobParsed?.title || job.title,
        company: json.jobParsed?.company || job.company,
        location: json.jobParsed?.location || job.location,
        salaryRange: json.jobParsed?.salaryRange || job.salaryRange,
      };

      const newWs: ApplicationWorkspace = {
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
        updatedAt: new Date().toISOString(),
        aiMeta: {
          provider: json.providerUsed || "gemini",
          model: json.modelUsed || "gemini-2.5-flash",
          mode: useByok ? "byok" : "free_hosted",
        },
      };

      setWorkspaces((prev) => [newWs, ...prev]);
      setActiveId(newWs.id);
      setActiveTab("scorecard");
      showToast(
        "ok",
        `Scored ${mergedJob.company} ${json.evaluation.overallScore.toFixed(1)}/5 (${json.evaluation.verdict.replace("_", " ")}).`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not evaluate posting."
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleBuildMaster = async (payload: {
    rawText: string;
    existingMaster?: MasterResume;
    brainDumpNotes?: string[];
    answers: {
      proudestWin: string;
      hardestProblem: string;
      targetRoles: string;
      nonNegotiables: string;
    };
  }): Promise<boolean> => {
    setIsBuildingMaster(true);
    try {
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (useByok) {
        headers["x-byok-key"] = aiSettings.apiKey.trim();
      }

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
        }),
      });

      const json = (await res.json()) as {
        masterResume?: MasterResume;
        quota?: typeof quota;
        error?: string;
      };
      if (json.quota) setQuota(json.quota);

      if (!res.ok || !json.masterResume) {
        if (res.status === 429) {
          setSettingsOpen(true);
        }
        throw new Error(json.error || "Master Resume build failed.");
      }

      setMaster(json.masterResume);
      // Automatically convert the updated Master Resume into the spatial Milanote board too!
      setBoardCards((prev) =>
        masterResumeToBoardCards(json.masterResume!, prev)
      );
      showToast(
        "ok",
        "Synced both ways: Verified Master Resume (cv.md) + Milanote Career Board updated."
      );
      return true;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not build Master Resume."
      );
      return false;
    } finally {
      setIsBuildingMaster(false);
    }
  };

  const handleVoiceComplete = async (transcript: string) => {
    setVoiceModalOpen(false);
    if (!transcript.trim()) return;

    const voiceCard: BrainDumpCard = {
      id: `voice-${Date.now()}`,
      tag: "win",
      title: "Voice Nebula Interview",
      text: transcript.trim(),
      x: 660,
      y: 244,
      z: boardCards.reduce((acc, c) => Math.max(acc, c.z || 1), 1) + 1,
      createdAt: new Date().toISOString(),
      source: "voice_nebula",
      folded: false,
    };

    const nextBoard = [...boardCards, voiceCard];
    setBoardCards(nextBoard);
    setActiveTab("master");
    showToast(
      "ok",
      "Pinned your Voice Nebula notes directly onto the Milanote Career Board—live on your next job evaluation!"
    );
  };

  const tabs: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: "scorecard",
      label: "Fit Scorecard (A-G)",
      icon: <Gauge className="h-3.5 w-3.5" />,
    },
    {
      id: "tailor",
      label: "Honest Diff & ATS PDF",
      icon: <FileDiff className="h-3.5 w-3.5" />,
    },
    {
      id: "apply",
      label: "Interview & Submit Gate",
      icon: <ClipboardCheck className="h-3.5 w-3.5" />,
    },
    {
      id: "master",
      label: "Master Board & CV",
      icon: <FileUser className="h-3.5 w-3.5" />,
    },
    {
      id: "tracker",
      label: `Tracker (${workspaces.length})`,
      icon: <Kanban className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      {/* Modals */}
      <NebulaVoiceInterview
        open={voiceModalOpen}
        rawResumeText={[
          masterResumeToMarkdown(master),
          liveBoardNotes.length
            ? `\n\nLive Milanote Board Notes:\n${liveBoardNotes.join("\n")}`
            : "",
        ].join("")}
        aiSettings={aiSettings}
        onClose={() => setVoiceModalOpen(false)}
        onCompleteTranscript={(t) => void handleVoiceComplete(t)}
        onQuotaRefresh={refreshQuota}
      />
      <NewJobModal
        open={newJobOpen}
        onClose={() => setNewJobOpen(false)}
        onEvaluateJob={handleEvaluateJob}
        isEvaluating={isEvaluating}
      />
      <SettingsModal
        open={settingsOpen}
        settings={aiSettings}
        quota={quota}
        onChange={setAiSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Toast */}
      {toast && (
        <div
          className={`modal-enter fixed right-5 bottom-5 z-50 max-w-md rounded-xl border px-4 py-3 text-xs font-semibold shadow-2xl ${
            toast.kind === "ok"
              ? "border-teal-400/40 bg-[#050816] text-teal-200"
              : "border-rose-400/40 bg-rose-950 text-rose-100"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Mesmerizing Obsidian Translucent Top Studio Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060A17]/92 text-white backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 font-display text-sm font-extrabold tracking-tight text-white shadow-[0_0_24px_rgba(37,99,235,0.5)]">
              YDY
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-extrabold tracking-tight text-white">
                  YouDoYou
                </h1>
                <span className="hidden rounded-full border border-white/15 bg-white/8 px-2.5 py-0.5 text-[11px] font-medium text-slate-300 sm:inline">
                  Not an auto-apply bot
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Filter harder. Tailor honestly. You press submit.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Always-present Living Mini-Nebula Trigger */}
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-500/12 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
              title="Talk career wins onto your Milanote Board with Gemini Live"
            >
              <span className="nebula-dot h-2.5 w-2.5 rounded-full" />
              Voice Nebula
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/6 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/12"
            >
              <KeyRound className="h-3.5 w-3.5 text-cyan-300" />
              {aiSettings.mode === "byok" && aiSettings.apiKey
                ? `BYOK · ${aiSettings.provider}`
                : quota?.hostedKeyAvailable
                ? `Free Live: ${quota.ipRemaining}/${quota.ipLimit}`
                : "Instant Demo"}
            </button>

            <button
              type="button"
              onClick={() => setNewJobOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              Evaluate New Job
            </button>
          </div>
        </div>

        {/* Sleek Pill Navigation Strip */}
        <div className="border-t border-white/8 bg-[#090E20]/90">
          <div className="mx-auto flex max-w-[1440px] items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-slate-950 shadow-sm"
                      : "text-slate-300 hover:bg-white/8 hover:text-white"
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Subtle luminous aurora hairline */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400/60 to-blue-600/60 opacity-75" />
      </header>

      {/* Main Studio Body */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        {/* Left Pipeline Queue Rail */}
        {activeTab !== "tracker" && (
          <aside className="w-full shrink-0 lg:w-72">
            <div className="studio-card rounded-2xl p-3.5">
              <div className="mb-2.5 flex items-center justify-between px-1">
                <span className="text-xs font-bold text-slate-900">
                  Evaluated Roles
                </span>
                <span className="text-[11px] text-slate-400">
                  Click to inspect
                </span>
              </div>

              <div className="space-y-1.5">
                {workspaces.map((ws) => {
                  const selected = ws.id === activeWorkspace.id;
                  const score = ws.evaluation.overallScore;
                  const badge =
                    score >= 4.0
                      ? "bg-teal-50 text-[#0F766E] border-teal-200"
                      : score >= 3.3
                      ? "bg-blue-50 text-[#1D4ED8] border-blue-200"
                      : "bg-rose-50 text-[#BE123C] border-rose-200";
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => {
                        setActiveId(ws.id);
                        if (activeTab === "master") setActiveTab("scorecard");
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selected
                          ? "border-slate-900 bg-[#0A1022] text-white shadow-md"
                          : "border-slate-100 bg-slate-50/80 text-slate-900 hover:border-slate-300 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-xs font-bold">
                          {ws.job.company}
                        </span>
                        <span
                          className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                            selected
                              ? "border-white/20 bg-white/12 text-white"
                              : badge
                          }`}
                        >
                          {score.toFixed(1)}
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 line-clamp-1 text-[11px] ${
                          selected ? "text-slate-300" : "text-slate-600"
                        }`}
                      >
                        {ws.job.title}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px]">
                        <span
                          className={`capitalize ${
                            selected ? "text-cyan-300" : "text-slate-500"
                          }`}
                        >
                          {ws.evaluation.verdict === "skip"
                            ? "Skip recommended"
                            : ws.trackerStatus}
                        </span>
                        {ws.isDemo && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono ${
                              selected
                                ? "bg-white/12 text-slate-300"
                                : "bg-slate-200/70 text-slate-600"
                            }`}
                          >
                            Demo
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setNewJobOpen(true)}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-xs font-semibold text-slate-600 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Paste JD or Fetch Live URL
              </button>
            </div>

            {/* Active Master CV + Live Milanote Board Sync Status */}
            <div className="studio-card mt-4 rounded-2xl p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">
                  Live Career Vault
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab("master")}
                  className="font-semibold text-[#1D4ED8] hover:underline"
                >
                  Open Board
                </button>
              </div>
              <div className="mt-1.5 font-semibold text-slate-800">
                {master.fullName}
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                {master.headline}
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span>{master.experience.length} roles</span>
                <span className="font-semibold text-[#0F766E]">
                  +{liveBoardNotes.length} live board notes
                </span>
              </div>
            </div>
          </aside>
        )}

        {/* Active Workspace Stage */}
        <main className="min-w-0 flex-1">
          {activeTab === "scorecard" && (
            <ScorecardTab
              workspace={activeWorkspace}
              onGoTailor={() => setActiveTab("tailor")}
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

          {activeTab === "tailor" && (
            <TailorDiffTab
              master={master}
              workspace={activeWorkspace}
              template={template}
              onChangeTemplate={setTemplate}
              onGoApply={() => setActiveTab("apply")}
            />
          )}

          {activeTab === "apply" && (
            <ApplyPrepTab
              master={master}
              workspace={activeWorkspace}
              template={template}
              onUpdateWorkspace={handleUpdateWorkspace}
              onGoTracker={() => setActiveTab("tracker")}
            />
          )}

          {activeTab === "master" && (
            <MasterResumeTab
              master={master}
              boardCards={boardCards}
              onChangeMaster={(next) => {
                setMaster(next);
                setBoardCards((prev) => masterResumeToBoardCards(next, prev));
              }}
              onChangeBoardCards={setBoardCards}
              onResetDemo={() => {
                setMaster(DEMO_MASTER_RESUME);
                setBoardCards(buildDemoBoardCards(DEMO_MASTER_RESUME));
                showToast(
                  "ok",
                  "Restored Maya Chen demo Master Resume & Milanote Board."
                );
              }}
              onBuildWithAi={handleBuildMaster}
              isBuilding={isBuildingMaster}
              onLaunchVoice={() => setVoiceModalOpen(true)}
              onGoEvaluate={() => setNewJobOpen(true)}
            />
          )}

          {activeTab === "tracker" && (
            <TrackerTab
              workspaces={workspaces}
              onSelectWorkspace={(id) => {
                setActiveId(id);
                setActiveTab("scorecard");
              }}
              onUpdateWorkspace={handleUpdateWorkspace}
              onDeleteWorkspace={handleDeleteWorkspace}
            />
          )}
        </main>
      </div>

      {/* Respectful MIT + career-ops Attribution Footer */}
      <footer className="border-t border-slate-200/80 bg-white/90">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            <strong className="text-slate-800">YouDoYou</strong> · Independent MIT-licensed hosted career studio based on{" "}
            <a
              href="https://github.com/career-ops-hq/career-ops"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-[#1D4ED8]"
            >
              career-ops
            </a>{" "}
            and{" "}
            <a
              href="https://github.com/joewilsonai/d2h2"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-[#1D4ED8]"
            >
              Dumped2Hire
            </a>
            . Never auto-submits.
          </p>
          <p className="text-[11px] text-slate-400">
            Zero-fabrication audit · Local browser storage · Free for job seekers
          </p>
        </div>
      </footer>
    </div>
  );
}
