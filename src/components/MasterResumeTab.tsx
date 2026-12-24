"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderGit2,
  GraduationCap,
  HelpCircle,
  Layers,
  LayoutGrid,
  Lightbulb,
  Link2,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Upload,
  User,
  Wrench,
  X,
} from "lucide-react";
import {
  getUnfoldedCanvasNotes,
  layoutNonOverlappingBoard,
  type BrainDumpCard,
} from "@/lib/board-sync";
import {
  masterResumeToMarkdown,
  profileYamlFromMaster,
} from "@/lib/cv-renderer";
import {
  analyzeMasterResumeHealth,
  bulletHasMetric,
  suggestMetricPrompt,
  type CoachActionItem,
  type MasterHealthReport,
} from "@/lib/master-coach";
import type { StoredAiSettings } from "@/lib/storage";
import type { ExperienceItem, MasterResume, ProjectItem } from "@/lib/types";
import { BrainDumpCanvas } from "./BrainDumpCanvas";

interface MasterResumeTabProps {
  master: MasterResume;
  boardCards: BrainDumpCard[];
  aiSettings: StoredAiSettings;
  onChangeMaster: (next: MasterResume) => void;
  onChangeBoardCards: (next: BrainDumpCard[]) => void;
  onSyncBoardToMaster: () => Promise<boolean>;
  isBuilding: boolean;
  saveStatus?: "idle" | "saving" | "saved" | "error";
  isSignedIn?: boolean;
  lastFoldSummary?: string | null;
  onSaveNow?: () => void;
  onOpenUploader: () => void;
  onLaunchVoice: (focusPrompt?: string) => void;
  onNotify?: (kind: "ok" | "error", text: string) => void;
}

type SectionKey =
  | "identity"
  | "targets"
  | "experience"
  | "projects"
  | "skills"
  | "education";

const VAULT_GUIDE_STORAGE_KEY = "youdoyou.vaultGuideDismissed.v1";

const INPUT_CLS =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-500/15 focus:outline-none";

const COMPACT_INPUT_CLS =
  "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-500/15 focus:outline-none";

const TOOLBAR_BTN_CLS =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-blue-500/15 focus-visible:outline-none disabled:opacity-45";

function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/plain"
) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function createVaultId(prefix: string): string {
  return `${prefix}-${Date.now()}`;
}

function sectionForAnchor(anchor: string): SectionKey | null {
  if (anchor === "vault-identity") return "identity";
  if (anchor === "vault-targets") return "targets";
  if (anchor === "vault-experience" || anchor.startsWith("vault-role-")) {
    return "experience";
  }
  if (anchor === "vault-projects") return "projects";
  if (anchor === "vault-skills") return "skills";
  if (anchor === "vault-education") return "education";
  return null;
}

function parseDelimitedEntries(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function appendUniqueCaseInsensitive(
  existing: string[],
  additions: string[]
): string[] {
  const seen = new Set(existing.map((item) => item.toLowerCase()));
  const next = [...existing];
  for (const item of additions) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      next.push(clean);
    }
  }
  return next;
}

function estimateBulletRows(text: string): number {
  const lines = text.split("\n");
  let total = 0;
  for (const line of lines) {
    total += Math.max(1, Math.ceil(line.length / 76));
  }
  return Math.max(2, Math.min(7, total));
}

function getScoreStrokeColor(score: number): string {
  if (score >= 80) return "#0F766E";
  if (score >= 60) return "#1D4ED8";
  return "#B45309";
}

function getDimensionStatusClasses(
  status: "strong" | "good" | "needs_work"
): { bar: string; text: string } {
  if (status === "strong") {
    return { bar: "bg-[#0F766E]", text: "text-[#0F766E]" };
  }
  if (status === "good") {
    return { bar: "bg-[#1D4ED8]", text: "text-[#1D4ED8]" };
  }
  return { bar: "bg-[#B45309]", text: "text-[#B45309]" };
}

function getPriorityDotClass(priority: CoachActionItem["priority"]): string {
  const normalized = String(priority).toLowerCase();
  if (
    normalized === "high" ||
    normalized === "critical" ||
    normalized === "1"
  ) {
    return "bg-[#B45309]";
  }
  if (normalized === "medium" || normalized === "2") {
    return "bg-[#1D4ED8]";
  }
  return "bg-slate-400";
}

function stripTrailingStackLine(summary: string, hasTech: boolean): string {
  if (!hasTech) return summary.trim();
  return summary.replace(/\n\s*Stack:\s*[^\n]+$/i, "").trim();
}

function buildMasterCoachVoicePrompt(
  health: MasterHealthReport,
  master: MasterResume
): string {
  const topFixes = health.nextFixes
    .slice(0, 3)
    .map((f, idx) => `${idx + 1}. ${f.title} (${f.detail})`)
    .join(" ");
  const roleCount = (master.experience || []).length;
  return `Coach me on strengthening my Master Resume (currently ${health.overallScore}/100 — ${health.readinessLabel}; ${health.quantifiedBullets}/${health.totalBullets} bullets quantified across ${roleCount} roles). Focus on these highest-leverage gaps: ${
    topFixes ||
    "sharpening measurable impact, executive positioning, and verifiable proof."
  } Ask crisp, one-at-a-time recruiter questions so we only add real verified facts.`;
}

interface CollapsibleSectionProps {
  id: string;
  title: string;
  subtitle?: string;
  badge: string;
  icon: React.ReactNode;
  isOpen: boolean;
  highlighted: boolean;
  onToggle: () => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

function CollapsibleSection({
  id,
  title,
  subtitle,
  badge,
  icon,
  isOpen,
  highlighted,
  onToggle,
  headerAction,
  children,
}: CollapsibleSectionProps) {
  return (
    <section
      id={id}
      className={`studio-card min-w-0 overflow-hidden scroll-mt-6 rounded-2xl transition-all duration-300 ${
        highlighted
          ? "border-[#1D4ED8]/70 ring-2 ring-[#1D4ED8]/30"
          : "border-slate-200/90"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-slate-50 text-slate-600 transition-colors group-hover:border-slate-300 group-hover:text-slate-900">
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">{title}</h3>
              <span className="tabular-nums rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {badge}
              </span>
            </div>
            {subtitle && (
              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-500 sm:truncate">
                {subtitle}
              </p>
            )}
          </div>
          <span className="shrink-0 text-slate-400 group-hover:text-slate-600">
            {isOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </span>
        </button>

        {headerAction && (
          <div className="flex shrink-0 items-center">{headerAction}</div>
        )}
      </div>

      {isOpen && (
        <div className="border-t border-slate-100 px-4 py-5 sm:px-5">{children}</div>
      )}
    </section>
  );
}

export function MasterResumeTab({
  master,
  boardCards,
  aiSettings,
  onChangeMaster,
  onChangeBoardCards,
  onSyncBoardToMaster,
  isBuilding,
  saveStatus = "idle",
  isSignedIn = false,
  lastFoldSummary = null,
  onSaveNow,
  onOpenUploader,
  onLaunchVoice,
  onNotify,
}: MasterResumeTabProps) {
  const [view, setView] = useState<"board" | "cv">("board");
  const [exportOpen, setExportOpen] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [guideForceOpen, setGuideForceOpen] = useState(false);

  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>(
    {
      identity: true,
      targets: true,
      experience: true,
      projects: true,
      skills: true,
      education: true,
    }
  );
  const [highlightedAnchor, setHighlightedAnchor] = useState<string | null>(
    null
  );

  // Form drafts
  const [newTargetRole, setNewTargetRole] = useState("");
  const [newSkill, setNewSkill] = useState("");
  const [newCert, setNewCert] = useState("");
  const [projectTechDrafts, setProjectTechDrafts] = useState<
    Record<string, string>
  >({});
  const [tipDrafts, setTipDrafts] = useState<Record<string, string>>({});
  const [fetchingProjectId, setFetchingProjectId] = useState<string | null>(
    null
  );
  const [copiedMd, setCopiedMd] = useState(false);

  // Safe mutable refs updated only via effects / handlers
  const masterRef = useRef(master);
  const bulletInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    masterRef.current = master;
  }, [master]);

  // Hydrate persisted micro-guide state strictly client-side via useEffect
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(VAULT_GUIDE_STORAGE_KEY) === "1") {
          setGuideDismissed(true);
        }
      } catch {
        // Ignore storage restrictions
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Close export drawer on Escape
  useEffect(() => {
    if (!exportOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [exportOpen]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Safe normalized arrays for backward compatibility with older stored vaults
  const targetRoles = master.targetRoles || [];
  const experience = master.experience || [];
  const projects = master.projects || [];
  const coreCompetencies = master.coreCompetencies || [];
  const education = master.education || [];
  const certifications = master.certifications || [];
  const weakBulletTips = master.weakBulletTips || [];

  const health: MasterHealthReport = useMemo(
    () => analyzeMasterResumeHealth(master, boardCards),
    [master, boardCards]
  );

  const markdownPreview = useMemo(
    () => masterResumeToMarkdown(master),
    [master]
  );

  const liveUserNotes = useMemo(
    () => getUnfoldedCanvasNotes(boardCards).length,
    [boardCards]
  );

  const identityFilledCount = useMemo(() => {
    const fields = [
      master.fullName,
      master.headline,
      master.email,
      master.phone,
      master.location,
      master.linkedin,
      master.github,
      master.website,
      master.summary,
    ];
    return fields.filter((val) => Boolean(val && val.trim())).length;
  }, [master]);

  const summaryStats = useMemo(() => {
    const trimmed = (master.summary || "").trim();
    const chars = trimmed.length;
    const sentences = trimmed
      ? trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 0).length
      : 0;
    return { chars, sentences };
  }, [master.summary]);

  const markdownMeta = useMemo(() => {
    const lines = markdownPreview ? markdownPreview.split("\n").length : 0;
    const words = markdownPreview.trim()
      ? markdownPreview.trim().split(/\s+/).length
      : 0;
    return { lines, words };
  }, [markdownPreview]);

  const dismissGuide = () => {
    setGuideDismissed(true);
    setGuideForceOpen(false);
    try {
      window.localStorage.setItem(VAULT_GUIDE_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  };

  const restoreGuide = () => {
    setGuideDismissed(false);
    setGuideForceOpen(true);
    try {
      window.localStorage.removeItem(VAULT_GUIDE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const showGuideBanner =
    !guideDismissed && (boardCards.length === 0 || guideForceOpen);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const jumpToTarget = (targetView: "cv" | "board", anchor?: string) => {
    if (targetView === "board") {
      setView("board");
      const boardAnchor = anchor || "vault-canvas";
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = window.setTimeout(() => {
        const el = document.getElementById(boardAnchor);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 70);
      return;
    }

    setView("cv");
    if (!anchor) return;

    const section = sectionForAnchor(anchor);
    if (section) {
      setOpenSections((prev) =>
        prev[section] ? prev : { ...prev, [section]: true }
      );
    }

    setHighlightedAnchor(anchor);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedAnchor(null);
    }, 2200);

    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      const el = document.getElementById(anchor);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 70);
  };

  const handleJumpToFix = (fix: CoachActionItem) => {
    if (fix.targetView === "board") {
      jumpToTarget("board", fix.targetAnchor || "vault-canvas");
      return;
    }
    const resolvedAnchor =
      fix.targetAnchor && fix.targetAnchor.startsWith("vault-role-")
        ? fix.targetAnchor
        : fix.expId
        ? `vault-role-${fix.expId}`
        : fix.targetAnchor || "vault-identity";
    jumpToTarget("cv", resolvedAnchor);
  };

  const tidyBoard = () => {
    onChangeBoardCards(layoutNonOverlappingBoard(boardCards));
  };

  const handleCopyMd = async () => {
    try {
      await navigator.clipboard.writeText(markdownPreview);
      setCopiedMd(true);
      onNotify?.("ok", "Copied cv.md to clipboard.");
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      onNotify?.("error", "Could not copy to clipboard.");
    }
  };

  // --- Target Roles handlers ---
  const addTargetRoles = () => {
    const entries = parseDelimitedEntries(newTargetRole);
    if (entries.length === 0) return;
    onChangeMaster({
      ...master,
      targetRoles: appendUniqueCaseInsensitive(targetRoles, entries),
    });
    setNewTargetRole("");
  };

  const removeTargetRole = (role: string) => {
    onChangeMaster({
      ...master,
      targetRoles: targetRoles.filter((r) => r !== role),
    });
  };

  // --- Experience handlers ---
  const addRole = () => {
    const newId = createVaultId("exp");
    setOpenSections((prev) => ({ ...prev, experience: true }));
    onChangeMaster({
      ...master,
      experience: [
        {
          id: newId,
          company: "",
          role: "",
          location: "",
          dates: "",
          bullets: [""],
        },
        ...experience,
      ],
    });
  };

  const updateRole = (expIdx: number, patch: Partial<ExperienceItem>) => {
    const nextExp = experience.map((item, idx) =>
      idx === expIdx ? { ...item, ...patch } : item
    );
    onChangeMaster({ ...master, experience: nextExp });
  };

  const moveRole = (expIdx: number, direction: -1 | 1) => {
    const targetIdx = expIdx + direction;
    if (targetIdx < 0 || targetIdx >= experience.length) return;
    const nextExp = [...experience];
    const [moved] = nextExp.splice(expIdx, 1);
    nextExp.splice(targetIdx, 0, moved);
    onChangeMaster({ ...master, experience: nextExp });
  };

  const removeRole = (expIdx: number) => {
    onChangeMaster({
      ...master,
      experience: experience.filter((_, idx) => idx !== expIdx),
    });
  };

  const updateBullet = (expIdx: number, bulletIdx: number, value: string) => {
    const nextExp = experience.map((exp, i) => {
      if (i !== expIdx) return exp;
      const bullets = [...(exp.bullets || [])];
      bullets[bulletIdx] = value;
      return { ...exp, bullets };
    });
    onChangeMaster({ ...master, experience: nextExp });
  };

  const moveBullet = (
    expIdx: number,
    bulletIdx: number,
    direction: -1 | 1
  ) => {
    const exp = experience[expIdx];
    const bullets = [...(exp?.bullets || [])];
    const targetIdx = bulletIdx + direction;
    if (targetIdx < 0 || targetIdx >= bullets.length) return;
    const [moved] = bullets.splice(bulletIdx, 1);
    bullets.splice(targetIdx, 0, moved);
    updateRole(expIdx, { bullets });
  };

  const addBullet = (expIdx: number) => {
    const exp = experience[expIdx];
    if (!exp) return;
    const nextBullets = [...(exp.bullets || []), ""];
    const nextIdx = nextBullets.length - 1;
    updateRole(expIdx, { bullets: nextBullets });
    window.setTimeout(() => {
      bulletInputRefs.current.get(`${exp.id}:${nextIdx}`)?.focus();
    }, 30);
  };

  const removeBullet = (expIdx: number, bulletIdx: number) => {
    const nextExp = experience.map((exp, i) => {
      if (i !== expIdx) return exp;
      return {
        ...exp,
        bullets: (exp.bullets || []).filter((_, bi) => bi !== bulletIdx),
      };
    });
    onChangeMaster({ ...master, experience: nextExp });
  };

  const focusBulletTextarea = (expId: string, bulletIdx: number) => {
    const el = bulletInputRefs.current.get(`${expId}:${bulletIdx}`);
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  };

  // --- Projects handlers ---
  const addProject = () => {
    const newId = createVaultId("proj");
    setOpenSections((prev) => ({ ...prev, projects: true }));
    onChangeMaster({
      ...master,
      projects: [
        {
          id: newId,
          name: "",
          link: "",
          summary: "",
          tech: [],
        },
        ...projects,
      ],
    });
  };

  const updateProject = (projIdx: number, patch: Partial<ProjectItem>) => {
    const nextProjects = projects.map((proj, idx) =>
      idx === projIdx ? { ...proj, ...patch } : proj
    );
    onChangeMaster({ ...master, projects: nextProjects });
  };

  const removeProject = (projIdx: number) => {
    onChangeMaster({
      ...master,
      projects: projects.filter((_, idx) => idx !== projIdx),
    });
  };

  const addProjectTech = (projIdx: number, projId: string) => {
    const draft = projectTechDrafts[projId] || "";
    const entries = parseDelimitedEntries(draft);
    if (entries.length === 0) return;
    const currentTech = projects[projIdx]?.tech || [];
    updateProject(projIdx, {
      tech: appendUniqueCaseInsensitive(currentTech, entries),
    });
    setProjectTechDrafts((prev) => ({ ...prev, [projId]: "" }));
  };

  const removeProjectTech = (projIdx: number, techItem: string) => {
    const currentTech = projects[projIdx]?.tech || [];
    updateProject(projIdx, {
      tech: currentTech.filter((t) => t !== techItem),
    });
  };

  const autoSummarizeProject = async (projId: string, rawUrl: string) => {
    const cleanUrl = rawUrl.trim();
    if (!cleanUrl) return;
    setFetchingProjectId(projId);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      if (useByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const res = await fetch("/api/fetch-proof", {
        method: "POST",
        headers,
        body: JSON.stringify({
          url: cleanUrl,
          mode: useByok ? "byok" : "free_hosted",
          provider: aiSettings.provider,
          model: aiSettings.model,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        url?: string;
        title?: string;
        summary?: string;
        metricHighlight?: string;
        tech?: string[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Could not summarize link.");
      }

      const latestMaster = masterRef.current;
      const latestProjects = latestMaster.projects || [];
      const fetchedTech = Array.isArray(json.tech) ? json.tech : [];
      const cleanedSummary = json.summary
        ? stripTrailingStackLine(json.summary, fetchedTech.length > 0)
        : "";

      const nextProjects = latestProjects.map((p) => {
        if (p.id !== projId) return p;
        return {
          ...p,
          link: json.url || cleanUrl,
          name: json.title || p.name,
          summary: cleanedSummary || p.summary,
          tech:
            fetchedTech.length > 0
              ? appendUniqueCaseInsensitive(p.tech || [], fetchedTech)
              : p.tech || [],
        };
      });

      onChangeMaster({ ...latestMaster, projects: nextProjects });
      onNotify?.("ok", `Summarized proof from ${cleanUrl}`);
    } catch (err) {
      onNotify?.(
        "error",
        err instanceof Error ? err.message : "Could not summarize link."
      );
    } finally {
      setFetchingProjectId(null);
    }
  };

  // --- Skills handlers ---
  const addCompetencies = () => {
    const entries = parseDelimitedEntries(newSkill);
    if (entries.length === 0) return;
    onChangeMaster({
      ...master,
      coreCompetencies: appendUniqueCaseInsensitive(coreCompetencies, entries),
    });
    setNewSkill("");
  };

  const removeCompetency = (skill: string) => {
    onChangeMaster({
      ...master,
      coreCompetencies: coreCompetencies.filter((s) => s !== skill),
    });
  };

  // --- Education & Certifications handlers ---
  const addEducation = () => {
    setOpenSections((prev) => ({ ...prev, education: true }));
    onChangeMaster({
      ...master,
      education: [...education, { school: "", degree: "", year: "" }],
    });
  };

  const updateEducation = (
    idx: number,
    field: "school" | "degree" | "year",
    value: string
  ) => {
    const nextEdu = education.map((item, i) =>
      i === idx ? { ...item, [field]: value } : item
    );
    onChangeMaster({ ...master, education: nextEdu });
  };

  const removeEducation = (idx: number) => {
    onChangeMaster({
      ...master,
      education: education.filter((_, i) => i !== idx),
    });
  };

  const addCertifications = () => {
    const entries = parseDelimitedEntries(newCert);
    if (entries.length === 0) return;
    onChangeMaster({
      ...master,
      certifications: appendUniqueCaseInsensitive(certifications, entries),
    });
    setNewCert("");
  };

  const removeCertification = (cert: string) => {
    onChangeMaster({
      ...master,
      certifications: certifications.filter((c) => c !== cert),
    });
  };

  // --- Interactive Impact Prompts handlers ---
  const getTipKey = (
    tip: { role: string; original: string; question: string },
    idx: number
  ) => `${idx}::${tip.role}::${tip.original}`;

  const dismissImpactTip = (tipIdx: number) => {
    const nextTips = weakBulletTips.filter((_, i) => i !== tipIdx);
    onChangeMaster({ ...master, weakBulletTips: nextTips });
  };

  const applyImpactTip = (
    tipIdx: number,
    tip: { role: string; original: string; question: string },
    draftKey: string
  ) => {
    const cleanAnswer = (tipDrafts[draftKey] || "").trim();
    if (!cleanAnswer) return;

    const normalizedOriginal = (tip.original || "").trim().toLowerCase();
    const normalizedTipRole = (tip.role || "").trim().toLowerCase();

    let targetExpIdx = -1;
    let targetBulletIdx = -1;

    // 1. Prefer exact/substring match on original bullet text
    if (normalizedOriginal) {
      for (let ei = 0; ei < experience.length; ei++) {
        const bullets = experience[ei].bullets || [];
        const bi = bullets.findIndex((b) => {
          const normB = b.trim().toLowerCase();
          return (
            normB === normalizedOriginal ||
            (normalizedOriginal.length >= 16 &&
              (normB.includes(normalizedOriginal) ||
                normalizedOriginal.includes(normB)))
          );
        });
        if (bi !== -1) {
          targetExpIdx = ei;
          targetBulletIdx = bi;
          break;
        }
      }
    }

    // 2. Otherwise match by role/company text
    if (targetExpIdx === -1 && normalizedTipRole) {
      targetExpIdx = experience.findIndex((exp) => {
        const role = (exp.role || "").toLowerCase();
        const company = (exp.company || "").toLowerCase();
        const combined = `${role} ${company}`.trim();
        return (
          (role && normalizedTipRole.includes(role)) ||
          (company && normalizedTipRole.includes(company)) ||
          (combined &&
            (combined.includes(normalizedTipRole) ||
              normalizedTipRole.includes(combined)))
        );
      });
    }

    // 3. Fall back to the first role if present
    if (targetExpIdx === -1 && experience.length > 0) {
      targetExpIdx = 0;
    }

    let nextExperience: ExperienceItem[];
    let targetRoleAnchor = "vault-experience";

    if (targetExpIdx === -1) {
      const createdId = createVaultId("exp");
      targetRoleAnchor = `vault-role-${createdId}`;
      nextExperience = [
        {
          id: createdId,
          role: tip.role || "Verified Experience",
          company: "",
          location: "",
          dates: "",
          bullets: [cleanAnswer],
        },
      ];
    } else {
      const matchedExp = experience[targetExpIdx];
      targetRoleAnchor = `vault-role-${matchedExp.id}`;
      const existingBullets = [...(matchedExp.bullets || [])];

      if (targetBulletIdx !== -1) {
        const originalBullet = existingBullets[targetBulletIdx] || "";
        const looksLikeFullReplacement =
          cleanAnswer.length >= 70 || /[.!?]$/.test(cleanAnswer);
        existingBullets[targetBulletIdx] = looksLikeFullReplacement
          ? cleanAnswer
          : `${originalBullet.replace(/[.;\s]+$/, "")} — ${cleanAnswer.replace(
              /^[—–-]\s*/,
              ""
            )}`;
      } else {
        const nonEmpty = existingBullets.filter((b) => b.trim().length > 0);
        nonEmpty.push(cleanAnswer);
        existingBullets.splice(0, existingBullets.length, ...nonEmpty);
      }

      nextExperience = experience.map((exp, idx) =>
        idx === targetExpIdx ? { ...exp, bullets: existingBullets } : exp
      );
    }

    const nextTips = weakBulletTips.filter((_, i) => i !== tipIdx);
    onChangeMaster({
      ...master,
      experience: nextExperience,
      weakBulletTips: nextTips,
    });
    setTipDrafts((prev) => {
      const copy = { ...prev };
      delete copy[draftKey];
      return copy;
    });

    jumpToTarget("cv", targetRoleAnchor);
    onNotify?.("ok", "Added verified impact to your Master Resume.");
  };

  // Circular gauge geometry for the Master Resume Strength Coach
  const ringRadius = 25;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const clampedScore = Math.max(0, Math.min(100, health.overallScore));
  const ringDashOffset =
    ringCircumference - (clampedScore / 100) * ringCircumference;
  const ringStroke = getScoreStrokeColor(clampedScore);

  const scorePillColor =
    clampedScore >= 80
      ? "bg-teal-50 text-[#0F766E] border-teal-200"
      : clampedScore >= 60
      ? "bg-blue-50 text-[#1D4ED8] border-blue-200"
      : "bg-amber-50 text-[#B45309] border-amber-200";

  return (
    <div className="space-y-3">
      {/* 1. MACOS 27 LIQUID GLASS 2-WAY CAREER VAULT SWITCHER + TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Career Vault surfaces"
          className="ydy-segmented inline-flex flex-wrap items-stretch gap-1 rounded-[18px] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "board"}
            onClick={() => setView("board")}
            className={`flex flex-col items-start rounded-[13px] px-3.5 py-2 text-left transition-colors focus-visible:outline-none ${
              view === "board"
                ? "ydy-segmented-active"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>YouDoYouCanvas</span>
              <span className="tabular-nums rounded-full border border-[var(--glass-border)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] font-semibold">
                {boardCards.length} {boardCards.length === 1 ? "card" : "cards"}
              </span>
              {liveUserNotes > 0 && (
                <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                  {liveUserNotes} live
                </span>
              )}
            </span>
            <span className="mt-0.5 pl-5 text-[11px] opacity-70">
              Brain Dump &amp; Proof Board
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={view === "cv"}
            onClick={() => setView("cv")}
            className={`flex flex-col items-start rounded-[13px] px-3.5 py-2 text-left transition-colors focus-visible:outline-none ${
              view === "cv"
                ? "ydy-segmented-active"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>Master Resume</span>
              <span
                className={`tabular-nums rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${scorePillColor}`}
              >
                {clampedScore}/100
              </span>
            </span>
            <span className="mt-0.5 pl-5 text-[11px] opacity-70">
              Structured Career Record
            </span>
          </button>
        </div>

        {/* Clean Secondary Glass Toolbar Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {saveStatus === "saving" && (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--bg-surface)] px-3 text-[11px] font-semibold text-[var(--ink-secondary)] backdrop-blur-xl">
              <Loader2 className="h-3 w-3 animate-spin text-[#1D4ED8]" />
              Saving…
            </span>
          )}
          {saveStatus === "saved" && (
            <span
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-teal-200/80 bg-teal-50/70 px-3 text-[11px] font-semibold text-[#0F766E] backdrop-blur-xl"
              title={
                isSignedIn
                  ? "All edits synced to your private cloud vault"
                  : "All edits saved in this browser"
              }
            >
              <Check className="h-3 w-3" />
              {isSignedIn ? "Saved to Cloud" : "Saved"}
            </span>
          )}
          {saveStatus === "error" && (
            <button
              type="button"
              onClick={onSaveNow}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-3 text-[11px] font-semibold text-[#BE123C] hover:bg-rose-100"
            >
              <RefreshCw className="h-3 w-3" />
              Save failed — Retry
            </button>
          )}

          <button
            type="button"
            onClick={onOpenUploader}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-xl hover:border-[var(--glass-border-strong)]"
          >
            <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
            Upload Resume
          </button>

          {view === "board" && boardCards.length > 0 && (
            <button
              type="button"
              onClick={tidyBoard}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-xl hover:border-[var(--glass-border-strong)]"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              Tidy
            </button>
          )}

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-xl hover:border-[var(--glass-border-strong)]"
            title="Preview & export career-ops compatible cv.md and profile.yml"
          >
            <FileCode2 className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            Export / cv.md
          </button>

          {!showGuideBanner && (
            <button
              type="button"
              onClick={restoreGuide}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--bg-well)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              title="Show 3-step Career Vault guide"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Guide
            </button>
          )}
        </div>
      </div>

      {/* 2. DISMISSIBLE 3-STEP MICRO-GUIDE BANNER (auto-collapsed once Canvas has cards so Canvas owns the viewport) */}
      {showGuideBanner && (
        <div className="studio-card rounded-[20px] px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wide text-[var(--ink-muted)]">
              How your Career Vault works
            </span>
            <button
              type="button"
              onClick={dismissGuide}
              aria-label="Dismiss Career Vault guide"
              className="rounded-full p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-well)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 grid gap-3 md:grid-cols-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                1
              </span>
              <div className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                <span className="font-semibold text-[var(--ink-primary)]">
                  Brain-dump on YouDoYouCanvas
                </span>{" "}
                — Raw wins, links, voice notes &amp; dealbreakers. No formatting
                pressure.
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                2
              </span>
              <div className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                <span className="font-semibold text-[var(--ink-primary)]">
                  Fold into Master Resume
                </span>{" "}
                — Structured career record (not limited to 1 page).
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                3
              </span>
              <div className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                <span className="font-semibold text-[var(--ink-primary)]">
                  Tailor with zero fabrication
                </span>{" "}
                — Every job selects only verified proof from both surfaces.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. SINGLE-LINE FROSTED BRIDGE RIBBON (YouDoYouCanvas <-> Master Resume) */}
      {liveUserNotes > 0 ? (
        <div className="studio-card flex flex-col gap-2.5 rounded-[18px] px-4 py-2.5 md:flex-row md:items-center md:justify-between md:gap-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#0F766E] shadow-[0_0_8px_rgba(20,184,166,0.65)]" />
            <p className="min-w-0 text-xs leading-snug text-[var(--ink-secondary)]">
              <strong className="tabular-nums font-semibold text-[var(--ink-primary)]">
                {liveUserNotes} new Canvas{" "}
                {liveUserNotes === 1 ? "note" : "notes"}
              </strong>{" "}
              · Already included in every job score. Fold into Master Resume
              bullets anytime (~5s).
            </p>
          </div>
          <button
            type="button"
            disabled={isBuilding}
            onClick={() => void onSyncBoardToMaster()}
            className="ydy-tint-btn inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold disabled:opacity-50"
          >
            {isBuilding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span className="whitespace-nowrap">
              {isBuilding
                ? "Folding into Master..."
                : "Fold Canvas into Master Resume"}
            </span>
          </button>
        </div>
      ) : lastFoldSummary ? (
        <div className="studio-card flex flex-wrap items-center justify-between gap-3 rounded-[18px] border-teal-200/90 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-950">
          <div className="flex min-w-0 items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-[#0F766E]" />
            <span className="leading-snug">
              <strong>Folded into Master Resume:</strong> {lastFoldSummary}
            </span>
          </div>
          {view === "board" && (
            <button
              type="button"
              onClick={() => setView("cv")}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#0F766E] px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Inspect Master Resume →
            </button>
          )}
        </div>
      ) : null}

      {/* SURFACE 1: YOUDOYOUCANVAS */}
      {view === "board" && (
        <div id="vault-canvas" className="scroll-mt-6">
          <BrainDumpCanvas
            cards={boardCards}
            aiSettings={aiSettings}
            onChangeCards={onChangeBoardCards}
            onLaunchVoice={() => onLaunchVoice()}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* SURFACE 2: GUIDED MASTER RESUME EDITOR + STICKY STRENGTH COACH */}
      {view === "cv" && (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          {/* LEFT COLUMN (lg:col-span-8): Structured Master Resume Editor */}
          <div className="min-w-0 space-y-4 lg:col-span-8">
            {/* Section 1: Identity, Contact & Links */}
            <CollapsibleSection
              id="vault-identity"
              title="Identity, Contact & Links"
              subtitle="Header details, verified links, and your full career positioning summary."
              badge={`${identityFilledCount}/9 filled`}
              icon={<User className="h-4 w-4" />}
              isOpen={openSections.identity}
              highlighted={highlightedAnchor === "vault-identity"}
              onToggle={() => toggleSection("identity")}
            >
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Full Name
                  </label>
                  <input
                    value={master.fullName}
                    onChange={(e) =>
                      onChangeMaster({ ...master, fullName: e.target.value })
                    }
                    placeholder="Your full name"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Headline
                  </label>
                  <input
                    value={master.headline}
                    onChange={(e) =>
                      onChangeMaster({ ...master, headline: e.target.value })
                    }
                    placeholder="e.g. Principal AI Platform Architect"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Email
                  </label>
                  <input
                    type="email"
                    value={master.email}
                    onChange={(e) =>
                      onChangeMaster({ ...master, email: e.target.value })
                    }
                    placeholder="you@domain.com"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={master.phone}
                    onChange={(e) =>
                      onChangeMaster({ ...master, phone: e.target.value })
                    }
                    placeholder="+1 (555) 123-4567"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Location &amp; Work Preference
                  </label>
                  <input
                    value={master.location}
                    onChange={(e) =>
                      onChangeMaster({ ...master, location: e.target.value })
                    }
                    placeholder="e.g. Austin, TX (Remote US)"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    LinkedIn URL
                  </label>
                  <input
                    type="url"
                    value={master.linkedin || ""}
                    onChange={(e) =>
                      onChangeMaster({ ...master, linkedin: e.target.value })
                    }
                    placeholder="https://linkedin.com/in/yourname"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    GitHub URL
                  </label>
                  <input
                    type="url"
                    value={master.github || ""}
                    onChange={(e) =>
                      onChangeMaster({ ...master, github: e.target.value })
                    }
                    placeholder="https://github.com/yourhandle"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Website / Portfolio URL
                  </label>
                  <input
                    type="url"
                    value={master.website || ""}
                    onChange={(e) =>
                      onChangeMaster({ ...master, website: e.target.value })
                    }
                    placeholder="https://yourdomain.com"
                    className={`mt-1 ${INPUT_CLS}`}
                  />
                </div>
              </div>

              <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-600">
                    Master Professional Summary
                  </label>
                  <span className="tabular-nums text-[11px] text-slate-400">
                    {summaryStats.sentences}{" "}
                    {summaryStats.sentences === 1 ? "sentence" : "sentences"} ·{" "}
                    {summaryStats.chars} chars
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={master.summary}
                  onChange={(e) =>
                    onChangeMaster({ ...master, summary: e.target.value })
                  }
                  placeholder="Your verified career narrative (never forced into 1 page)..."
                  className={`mt-1.5 leading-relaxed ${INPUT_CLS}`}
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Aim for 3–4 crisp sentences covering scope, domain, and
                  measurable track record.
                </p>
              </div>
            </CollapsibleSection>

            {/* Section 2: Target Roles & Positioning */}
            <CollapsibleSection
              id="vault-targets"
              title="Target Roles & Positioning"
              subtitle="Exact titles you want to pursue next."
              badge={`${targetRoles.length} ${
                targetRoles.length === 1 ? "target" : "targets"
              }`}
              icon={<Target className="h-4 w-4" />}
              isOpen={openSections.targets}
              highlighted={highlightedAnchor === "vault-targets"}
              onToggle={() => toggleSection("targets")}
            >
              <div className="flex flex-wrap gap-1.5">
                {targetRoles.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No target roles set yet. Add 2–4 titles below so live search
                    and fit scores calibrate to your exact target level.
                  </p>
                ) : (
                  targetRoles.map((role) => (
                    <span
                      key={role}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      {role}
                      <button
                        type="button"
                        onClick={() => removeTargetRole(role)}
                        aria-label={`Remove target role ${role}`}
                        className="rounded text-slate-400 hover:text-rose-600 focus-visible:outline-none"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  value={newTargetRole}
                  onChange={(e) => setNewTargetRole(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTargetRoles();
                    }
                  }}
                  placeholder="Add target roles (comma-separated, e.g. Staff AI Engineer, Principal Architect)..."
                  className={COMPACT_INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={addTargetRoles}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500/25 focus-visible:outline-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Used directly by Live Job Search and Fit Scoring.
              </p>
            </CollapsibleSection>

            {/* Section 3: Verified Work Experience */}
            <CollapsibleSection
              id="vault-experience"
              title="Verified Work Experience"
              subtitle="Full verified history — tailored resumes select from here without forced 1-page cutoffs."
              badge={`${experience.length} ${
                experience.length === 1 ? "role" : "roles"
              }`}
              icon={<Briefcase className="h-4 w-4" />}
              isOpen={openSections.experience}
              highlighted={highlightedAnchor === "vault-experience"}
              onToggle={() => toggleSection("experience")}
              headerAction={
                <button
                  type="button"
                  onClick={addRole}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 focus-visible:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-blue-500/15 focus-visible:outline-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Role
                </button>
              }
            >
              {experience.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
                  <p className="text-xs text-slate-600">
                    No verified roles yet. Upload your resume, add a role
                    manually, or talk through your experience with Real-Talk
                    Liz.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={addRole}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add First Role
                    </button>
                    <button
                      type="button"
                      onClick={onOpenUploader}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
                      Upload Resume
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {experience.map((exp, expIdx) => {
                    const roleAnchor = `vault-role-${exp.id}`;
                    const roleHighlighted = highlightedAnchor === roleAnchor;
                    const bullets = exp.bullets || [];

                    return (
                      <div
                        key={exp.id}
                        id={roleAnchor}
                        className={`scroll-mt-6 rounded-xl border bg-slate-50/40 p-4 transition-all duration-300 ${
                          roleHighlighted
                            ? "border-[#1D4ED8]/70 bg-blue-50/20 ring-2 ring-[#1D4ED8]/25"
                            : "border-slate-200/90"
                        }`}
                      >
                        {/* Role Header & Quiet Controls */}
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="tabular-nums text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                            Role {expIdx + 1}
                            {exp.company ? ` · ${exp.company}` : ""}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={expIdx === 0}
                              onClick={() => moveRole(expIdx, -1)}
                              title="Move role up"
                              aria-label="Move role up"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={expIdx === experience.length - 1}
                              onClick={() => moveRole(expIdx, 1)}
                              title="Move role down"
                              aria-label="Move role down"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onLaunchVoice(
                                  `Coach me on my ${
                                    exp.role || "role"
                                  } at ${
                                    exp.company || "this company"
                                  }—ask sharp recruiter questions to pull out concrete metrics, scale, and wins.`
                                )
                              }
                              className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                            >
                              <Mic className="h-3 w-3 text-[#1D4ED8]" />
                              Coach with Liz
                            </button>
                            <button
                              type="button"
                              onClick={() => removeRole(expIdx)}
                              title="Delete role"
                              aria-label={`Delete ${exp.role || "role"}`}
                              className="ml-0.5 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Role Metadata Inputs */}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="text-[11px] font-medium text-slate-500">
                              Role Title
                            </label>
                            <input
                              value={exp.role}
                              onChange={(e) =>
                                updateRole(expIdx, { role: e.target.value })
                              }
                              placeholder="e.g. Staff Software Engineer"
                              className={`mt-1 font-semibold ${INPUT_CLS}`}
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-500">
                              Company
                            </label>
                            <input
                              value={exp.company}
                              onChange={(e) =>
                                updateRole(expIdx, { company: e.target.value })
                              }
                              placeholder="Company name"
                              className={`mt-1 ${INPUT_CLS}`}
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-500">
                              Location
                            </label>
                            <input
                              value={exp.location}
                              onChange={(e) =>
                                updateRole(expIdx, { location: e.target.value })
                              }
                              placeholder="e.g. Remote / San Francisco, CA"
                              className={`mt-1 ${INPUT_CLS}`}
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-500">
                              Dates
                            </label>
                            <input
                              value={exp.dates}
                              onChange={(e) =>
                                updateRole(expIdx, { dates: e.target.value })
                              }
                              placeholder="2021 – Present"
                              className={`mt-1 ${INPUT_CLS}`}
                            />
                          </div>
                        </div>

                        {/* Role Bullets */}
                        <div className="mt-4 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-500">
                              Verified Impact Bullets
                            </span>
                            <span className="tabular-nums text-[11px] text-slate-400">
                              {bullets.filter((b) => bulletHasMetric(b)).length}
                              /{bullets.filter((b) => b.trim()).length}{" "}
                              quantified
                            </span>
                          </div>

                          {bullets.map((b, bi) => {
                            const showMetricNudge =
                              b.trim().length > 15 && !bulletHasMetric(b);
                            const refKey = `${exp.id}:${bi}`;

                            return (
                              <div key={bi} className="space-y-1">
                                <div className="flex items-start gap-1.5">
                                  <div className="mt-1 flex shrink-0 flex-col gap-0.5">
                                    <button
                                      type="button"
                                      disabled={bi === 0}
                                      onClick={() => moveBullet(expIdx, bi, -1)}
                                      title="Move bullet up"
                                      aria-label="Move bullet up"
                                      className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-25"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={bi === bullets.length - 1}
                                      onClick={() => moveBullet(expIdx, bi, 1)}
                                      title="Move bullet down"
                                      aria-label="Move bullet down"
                                      className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-25"
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </button>
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <textarea
                                      ref={(node) => {
                                        if (node) {
                                          bulletInputRefs.current.set(
                                            refKey,
                                            node
                                          );
                                        } else {
                                          bulletInputRefs.current.delete(refKey);
                                        }
                                      }}
                                      rows={estimateBulletRows(b)}
                                      value={b}
                                      onChange={(e) =>
                                        updateBullet(expIdx, bi, e.target.value)
                                      }
                                      placeholder="Action + scope + measurable outcome (real numbers only)..."
                                      className={`resize-y leading-relaxed ${INPUT_CLS}`}
                                    />

                                    {showMetricNudge && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          focusBulletTextarea(exp.id, bi)
                                        }
                                        className="mt-1.5 inline-flex items-start gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/75 px-2.5 py-1 text-left text-[11px] font-medium text-amber-900 hover:bg-amber-100/75 focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none"
                                      >
                                        <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-[#B45309]" />
                                        <span>{suggestMetricPrompt(b)}</span>
                                      </button>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => removeBullet(expIdx, bi)}
                                    title="Remove bullet"
                                    aria-label="Remove bullet"
                                    className="mt-1.5 shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => addBullet(expIdx)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add bullet
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CollapsibleSection>

            {/* Section 4: Projects & Proof */}
            <CollapsibleSection
              id="vault-projects"
              title="Projects & Proof"
              subtitle="Shipped systems, open-source repositories, talks, or verifiable case studies."
              badge={`${projects.length} ${
                projects.length === 1 ? "project" : "projects"
              }`}
              icon={<FolderGit2 className="h-4 w-4" />}
              isOpen={openSections.projects}
              highlighted={highlightedAnchor === "vault-projects"}
              onToggle={() => toggleSection("projects")}
              headerAction={
                <button
                  type="button"
                  onClick={addProject}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 focus-visible:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-blue-500/15 focus-visible:outline-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Project
                </button>
              }
            >
              {projects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center">
                  <p className="text-xs text-slate-600">
                    No projects or proof links yet. Paste a GitHub repo or live
                    URL to auto-summarize verified proof.
                  </p>
                  <button
                    type="button"
                    onClick={addProject}
                    className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Project
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {projects.map((proj, projIdx) => {
                    const isFetching = fetchingProjectId === proj.id;
                    const techList = proj.tech || [];
                    const techDraft = projectTechDrafts[proj.id] || "";

                    return (
                      <div
                        key={proj.id}
                        className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4"
                      >
                        <div className="flex items-start gap-2">
                          <div className="flex-1">
                            <label className="text-[11px] font-medium text-slate-500">
                              Project Name
                            </label>
                            <input
                              value={proj.name}
                              onChange={(e) =>
                                updateProject(projIdx, { name: e.target.value })
                              }
                              placeholder="e.g. Real-time Fraud Feature Store"
                              className={`mt-1 font-semibold ${INPUT_CLS}`}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeProject(projIdx)}
                            title="Delete project"
                            aria-label={`Delete ${proj.name || "project"}`}
                            className="mt-6 shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="mt-3">
                          <label className="text-[11px] font-medium text-slate-500">
                            Proof Link URL
                          </label>
                          <div className="mt-1 flex flex-wrap gap-2 sm:flex-nowrap">
                            <div className="relative flex-1">
                              <Link2 className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                type="url"
                                value={proj.link || ""}
                                onChange={(e) =>
                                  updateProject(projIdx, {
                                    link: e.target.value,
                                  })
                                }
                                placeholder="https://github.com/you/repo or live demo URL"
                                className={`${INPUT_CLS} pl-8`}
                              />
                            </div>
                            <button
                              type="button"
                              disabled={!proj.link?.trim() || isFetching}
                              onClick={() =>
                                void autoSummarizeProject(
                                  proj.id,
                                  proj.link || ""
                                )
                              }
                              className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-blue-500/15 focus-visible:outline-none disabled:opacity-45"
                            >
                              {isFetching ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5 text-[#1D4ED8]" />
                              )}
                              {isFetching ? "Summarizing..." : "Auto-summarize"}
                            </button>
                          </div>
                        </div>

                        <div className="mt-3">
                          <label className="text-[11px] font-medium text-slate-500">
                            Verified Summary
                          </label>
                          <textarea
                            rows={3}
                            value={proj.summary}
                            onChange={(e) =>
                              updateProject(projIdx, {
                                summary: e.target.value,
                              })
                            }
                            placeholder="What you built, technical architecture, and real measurable proof..."
                            className={`mt-1 leading-relaxed ${INPUT_CLS}`}
                          />
                        </div>

                        <div className="mt-3">
                          <label className="text-[11px] font-medium text-slate-500">
                            Tech Stack
                          </label>
                          {techList.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {techList.map((tech) => (
                                <span
                                  key={tech}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                                >
                                  {tech}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      removeProjectTech(projIdx, tech)
                                    }
                                    aria-label={`Remove ${tech}`}
                                    className="text-slate-400 hover:text-rose-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="mt-1.5 flex gap-2">
                            <input
                              value={techDraft}
                              onChange={(e) =>
                                setProjectTechDrafts((prev) => ({
                                  ...prev,
                                  [proj.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addProjectTech(projIdx, proj.id);
                                }
                              }}
                              placeholder="Add tech tags (comma-separated, e.g. TypeScript, Postgres, Kafka)..."
                              className={COMPACT_INPUT_CLS}
                            />
                            <button
                              type="button"
                              onClick={() => addProjectTech(projIdx, proj.id)}
                              className="inline-flex h-8 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CollapsibleSection>

            {/* Section 5: Verified Skills Pool */}
            <CollapsibleSection
              id="vault-skills"
              title="Verified Skills Pool"
              subtitle="Only verified skills listed here (or evidenced in your roles/Canvas) can appear on tailored resumes."
              badge={`${coreCompetencies.length} verified`}
              icon={<Wrench className="h-4 w-4" />}
              isOpen={openSections.skills}
              highlighted={highlightedAnchor === "vault-skills"}
              onToggle={() => toggleSection("skills")}
            >
              <div className="flex flex-wrap gap-1.5">
                {coreCompetencies.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No verified skills added yet. Paste a comma-separated list
                    below to add multiple skills at once.
                  </p>
                ) : (
                  coreCompetencies.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeCompetency(skill)}
                        aria-label={`Remove skill ${skill}`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCompetencies();
                    }
                  }}
                  placeholder="Add single skill or paste comma-separated (e.g. Python, Kubernetes, Terraform)..."
                  className={COMPACT_INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={addCompetencies}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500/25 focus-visible:outline-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </CollapsibleSection>

            {/* Section 6: Education & Certifications */}
            <CollapsibleSection
              id="vault-education"
              title="Education & Certifications"
              subtitle="Degrees, academic programs, and verified credentials."
              badge={`${education.length} edu · ${certifications.length} ${
                certifications.length === 1 ? "cert" : "certs"
              }`}
              icon={<GraduationCap className="h-4 w-4" />}
              isOpen={openSections.education}
              highlighted={highlightedAnchor === "vault-education"}
              onToggle={() => toggleSection("education")}
            >
              {/* Education Sub-block */}
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-700">
                    Education
                  </h4>
                  <button
                    type="button"
                    onClick={addEducation}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Education
                  </button>
                </div>

                {education.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    No education entries added yet.
                  </p>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    {education.map((edu, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/40 p-3 sm:flex-nowrap"
                      >
                        <input
                          value={edu.school}
                          onChange={(e) =>
                            updateEducation(idx, "school", e.target.value)
                          }
                          placeholder="School / University"
                          className={INPUT_CLS}
                        />
                        <input
                          value={edu.degree}
                          onChange={(e) =>
                            updateEducation(idx, "degree", e.target.value)
                          }
                          placeholder="Degree / Field of Study"
                          className={INPUT_CLS}
                        />
                        <input
                          value={edu.year}
                          onChange={(e) =>
                            updateEducation(idx, "year", e.target.value)
                          }
                          placeholder="Year"
                          className={`${INPUT_CLS} sm:w-28`}
                        />
                        <button
                          type="button"
                          onClick={() => removeEducation(idx)}
                          title="Remove education"
                          aria-label="Remove education"
                          className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Certifications Sub-block */}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h4 className="text-xs font-semibold text-slate-700">
                  Certifications &amp; Licenses
                </h4>
                {certifications.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {certifications.map((cert) => (
                      <span
                        key={cert}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                      >
                        {cert}
                        <button
                          type="button"
                          onClick={() => removeCertification(cert)}
                          aria-label={`Remove certification ${cert}`}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-2.5 flex gap-2">
                  <input
                    value={newCert}
                    onChange={(e) => setNewCert(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCertifications();
                      }
                    }}
                    placeholder="Add certification (e.g. AWS Solutions Architect Professional)..."
                    className={COMPACT_INPUT_CLS}
                  />
                  <button
                    type="button"
                    onClick={addCertifications}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Certification
                  </button>
                </div>
              </div>
            </CollapsibleSection>
          </div>

          {/* RIGHT RAIL (lg:col-span-4, Sticky): Live Strength Coach + Interactive Impact Prompts */}
          <aside className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:col-span-4">
            {/* Live Master Resume Strength & Readiness Coach */}
            <section className="studio-card rounded-2xl p-5">
              <div className="flex items-center gap-4">
                <div className="relative h-16 w-16 shrink-0">
                  <svg
                    viewBox="0 0 64 64"
                    className="h-16 w-16 -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="32"
                      cy="32"
                      r={ringRadius}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="5"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r={ringRadius}
                      fill="none"
                      stroke={ringStroke}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      className="transition-all duration-300"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="tabular-nums text-base leading-none font-bold text-slate-900">
                      {clampedScore}
                    </span>
                    <span className="tabular-nums mt-0.5 text-[10px] font-medium text-slate-400">
                      /100
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                    Master Resume Coach
                  </p>
                  <h3 className="mt-0.5 text-sm font-bold text-slate-900">
                    {health.readinessLabel}
                  </h3>
                  <p className="tabular-nums mt-1 text-xs text-slate-600">
                    <strong className="font-semibold text-slate-900">
                      {health.quantifiedBullets}/{health.totalBullets}
                    </strong>{" "}
                    bullets quantified
                    {health.totalBullets > 0
                      ? ` (${Math.round(health.quantifiedRatio * 100)}%)`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                <span>
                  Scored on real recruiter clarity &amp; verifiable proof—not
                  fake ATS margin myths.
                </span>
              </div>

              {/* 4 Clickable Readiness Dimensions */}
              <div className="mt-4 space-y-2">
                {health.dimensions.map((dim) => {
                  const pct = Math.min(
                    100,
                    Math.round((dim.score / Math.max(1, dim.maxScore)) * 100)
                  );
                  const style = getDimensionStatusClasses(dim.status);
                  return (
                    <button
                      key={dim.id}
                      type="button"
                      onClick={() => jumpToTarget("cv", dim.targetAnchor)}
                      className="group block w-full rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800 group-hover:text-slate-950">
                          {dim.label}
                        </span>
                        <span
                          className={`tabular-nums font-semibold ${style.text}`}
                        >
                          {dim.score}/{dim.maxScore}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">
                        {dim.detail}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Next Highest-Leverage Fixes */}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h4 className="text-xs font-bold text-slate-900">
                  Next Highest-Leverage Fixes
                </h4>
                {health.nextFixes.length === 0 ? (
                  <div className="mt-2.5 rounded-xl border border-teal-200/80 bg-teal-50/60 p-3 text-xs leading-relaxed text-[#0F766E]">
                    Strong verified foundation. Your Master Resume is ready for
                    honest fit scoring and zero-fabrication tailoring.
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    {health.nextFixes.slice(0, 4).map((fix) => (
                      <div
                        key={fix.id}
                        className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3"
                      >
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${getPriorityDotClass(
                              fix.priority
                            )}`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900">
                              {fix.title}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                              {fix.detail}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleJumpToFix(fix)}
                              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:text-blue-800 focus-visible:underline focus-visible:outline-none"
                            >
                              {fix.ctaLabel}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Voice Coach CTA */}
              <div className="mt-4 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() =>
                    onLaunchVoice(buildMasterCoachVoicePrompt(health, master))
                  }
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-2xs hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500/30 focus-visible:outline-none"
                >
                  <span className="nebula-dot h-2.5 w-2.5 shrink-0 rounded-full" />
                  Coach My Master Resume with Real-Talk Liz
                </button>
              </div>
            </section>

            {/* Interactive Impact Prompts */}
            {weakBulletTips.length > 0 && (
              <section className="rounded-2xl border border-amber-200/90 bg-amber-50/55 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-950">
                    <Lightbulb className="h-4 w-4 text-[#B45309]" />
                    <h3 className="text-sm font-bold">Impact Prompts</h3>
                  </div>
                  <span className="tabular-nums rounded-full border border-amber-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
                    {weakBulletTips.length}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-900/80">
                  Add real numbers or scope to replace vague claims. Zero
                  fabrication—only what you type is saved.
                </p>

                <div className="mt-3 space-y-3">
                  {weakBulletTips.map((tip, idx) => {
                    const draftKey = getTipKey(tip, idx);
                    const draftValue = tipDrafts[draftKey] || "";

                    return (
                      <div
                        key={draftKey}
                        className="rounded-xl border border-amber-200/80 bg-white p-3.5 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                            {tip.role || "Experience"}
                          </span>
                          <button
                            type="button"
                            onClick={() => dismissImpactTip(idx)}
                            aria-label="Dismiss impact prompt"
                            title="Dismiss prompt"
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {tip.original && (
                          <blockquote className="mt-2 border-l-2 border-slate-200 pl-2.5 text-[11px] leading-relaxed text-slate-500 italic">
                            “{tip.original}”
                          </blockquote>
                        )}

                        <p className="mt-2 text-xs leading-relaxed font-medium text-amber-950">
                          {tip.question}
                        </p>

                        <textarea
                          rows={2}
                          value={draftValue}
                          onChange={(e) =>
                            setTipDrafts((prev) => ({
                              ...prev,
                              [draftKey]: e.target.value,
                            }))
                          }
                          placeholder="Drop the number, scope, or outcome (e.g. cut onboarding from 6 wks to 10 days across 14 clients)..."
                          className={`mt-2.5 leading-relaxed ${COMPACT_INPUT_CLS}`}
                        />

                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!draftValue.trim()}
                            onClick={() => applyImpactTip(idx, tip, draftKey)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 text-[11px] font-semibold text-white hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500/25 focus-visible:outline-none disabled:opacity-45"
                          >
                            <Check className="h-3 w-3" />
                            Apply to Role
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onLaunchVoice(
                                `Help me pull concrete numbers and outcomes for my ${
                                  tip.role
                                } role. Question: ${tip.question}${
                                  tip.original
                                    ? ` Original bullet: "${tip.original}"`
                                    : ""
                                }`
                              )
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <Mic className="h-3 w-3 text-[#1D4ED8]" />
                            Talk through with Liz
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </aside>
        </div>
      )}

      {/* EXPORT / PREVIEW cv.md DRAWER */}
      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Export and preview cv.md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExportOpen(false);
          }}
        >
          <div className="slide-over-enter studio-card flex h-full w-full max-w-2xl flex-col rounded-l-[24px] bg-white/95 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Export &amp; Preview{" "}
                  <code className="font-mono text-xs font-semibold text-[#1D4ED8]">
                    cv.md
                  </code>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Canonical{" "}
                  <code className="font-mono text-[11px]">career-ops</code>{" "}
                  compatible Master Resume — full verified record, never
                  truncated to 1 page.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                aria-label="Close export drawer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyMd()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500/25 focus-visible:outline-none"
                >
                  {copiedMd ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-teal-300" />
                      Copied ✓
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy cv.md
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile("cv.md", markdownPreview, "text/markdown")
                  }
                  className={TOOLBAR_BTN_CLS}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download cv.md
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      "profile.yml",
                      profileYamlFromMaster(master),
                      "text/yaml"
                    )
                  }
                  className={TOOLBAR_BTN_CLS}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download profile.yml
                </button>
              </div>
              <span className="tabular-nums font-mono text-[11px] text-slate-500">
                {markdownMeta.lines} lines · {markdownMeta.words} words
              </span>
            </div>

            <div className="flex-1 overflow-hidden p-5">
              <pre className="h-full overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-[#050816] p-4 font-mono text-xs leading-relaxed text-slate-100">
                {markdownPreview}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
