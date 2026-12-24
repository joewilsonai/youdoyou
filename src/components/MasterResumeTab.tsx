"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Download,
  FileCode2,
  FileText,
  Layers,
  Lightbulb,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { BrainDumpCard } from "@/lib/board-sync";
import {
  masterResumeToMarkdown,
  profileYamlFromMaster,
} from "@/lib/cv-renderer";
import type { MasterResume } from "@/lib/types";
import { BrainDumpCanvas } from "./BrainDumpCanvas";

interface MasterResumeTabProps {
  master: MasterResume;
  boardCards: BrainDumpCard[];
  onChangeMaster: (next: MasterResume) => void;
  onChangeBoardCards: (next: BrainDumpCard[]) => void;
  onResetDemo: () => void;
  onBuildWithAi: (payload: {
    rawText: string;
    existingMaster?: MasterResume;
    brainDumpNotes?: string[];
    answers: {
      proudestWin: string;
      hardestProblem: string;
      targetRoles: string;
      nonNegotiables: string;
    };
  }) => Promise<boolean>;
  isBuilding: boolean;
  onLaunchVoice: () => void;
  onGoEvaluate: () => void;
}

function downloadTextFile(filename: string, content: string, mime = "text/plain") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function MasterResumeTab({
  master,
  boardCards,
  onChangeMaster,
  onChangeBoardCards,
  onResetDemo,
  onBuildWithAi,
  isBuilding,
  onLaunchVoice,
  onGoEvaluate,
}: MasterResumeTabProps) {
  const [subMode, setSubMode] = useState<
    "canvas" | "structured" | "interview" | "markdown"
  >("canvas");

  const [rawPaste, setRawPaste] = useState("");
  const [proudestWin, setProudestWin] = useState("");
  const [hardestProblem, setHardestProblem] = useState("");
  const [targetRolesInput, setTargetRolesInput] = useState("");
  const [nonNegotiables, setNonNegotiables] = useState("");
  const [newSkill, setNewSkill] = useState("");
  const [copiedMd, setCopiedMd] = useState(false);

  const markdownPreview = useMemo(() => masterResumeToMarkdown(master), [master]);

  const updateBullet = (expIdx: number, bulletIdx: number, value: string) => {
    const nextExp = master.experience.map((exp, i) => {
      if (i !== expIdx) return exp;
      const bullets = [...exp.bullets];
      bullets[bulletIdx] = value;
      return { ...exp, bullets };
    });
    onChangeMaster({ ...master, experience: nextExp });
  };

  const addBullet = (expIdx: number) => {
    const nextExp = master.experience.map((exp, i) =>
      i === expIdx ? { ...exp, bullets: [...exp.bullets, ""] } : exp
    );
    onChangeMaster({ ...master, experience: nextExp });
  };

  const removeBullet = (expIdx: number, bulletIdx: number) => {
    const nextExp = master.experience.map((exp, i) => {
      if (i !== expIdx) return exp;
      return { ...exp, bullets: exp.bullets.filter((_, bi) => bi !== bulletIdx) };
    });
    onChangeMaster({ ...master, experience: nextExp });
  };

  const addCompetency = () => {
    const clean = newSkill.trim();
    if (!clean) return;
    if (!master.coreCompetencies.includes(clean)) {
      onChangeMaster({
        ...master,
        coreCompetencies: [...master.coreCompetencies, clean],
      });
    }
    setNewSkill("");
  };

  const handleCopyMd = async () => {
    await navigator.clipboard.writeText(markdownPreview);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleSyncBoardToMaster = async () => {
    const ok = await onBuildWithAi({
      rawText: rawPaste.trim(),
      existingMaster: master,
      brainDumpNotes: boardCards.map(
        (c) =>
          `[${c.tag.toUpperCase()}${c.title ? `: ${c.title}` : ""}${
            c.metricValue ? ` (${c.metricValue})` : ""
          }] ${c.text}${c.linkUrl ? ` (${c.linkUrl})` : ""}`
      ),
      answers: {
        proudestWin,
        hardestProblem,
        targetRoles: targetRolesInput,
        nonNegotiables,
      },
    });
    if (ok) {
      setSubMode("structured");
    }
  };

  return (
    <div className="space-y-5">
      {/* Clean Mode Switcher + Export Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setSubMode("canvas")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subMode === "canvas"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Milanote Board ({boardCards.length})
          </button>
          <button
            type="button"
            onClick={() => setSubMode("structured")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subMode === "structured"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Master Resume (cv.md)
          </button>
          <button
            type="button"
            onClick={() => setSubMode("interview")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subMode === "interview"
                ? "bg-[#1D4ED8] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Dump Resumes & Interview
          </button>
          <button
            type="button"
            onClick={() => setSubMode("markdown")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subMode === "markdown"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Raw cv.md
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadTextFile("cv.md", markdownPreview, "text/markdown")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            cv.md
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            profile.yml
          </button>
          <button
            type="button"
            onClick={onResetDemo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Demo CV
          </button>
          <button
            type="button"
            onClick={onGoEvaluate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Evaluate Job
          </button>
        </div>
      </div>

      {subMode === "canvas" && (
        <BrainDumpCanvas
          cards={boardCards}
          onChangeCards={onChangeBoardCards}
          onSyncBoardToMaster={handleSyncBoardToMaster}
          onOpenImportResumes={() => setSubMode("interview")}
          onLaunchVoice={onLaunchVoice}
          isSyncing={isBuilding}
        />
      )}

      {subMode === "interview" && (
        <div className="space-y-5">
          {/* Voice Nebula Hero Banner */}
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-[radial-gradient(ellipse_at_top_right,rgba(34,211,238,0.22)_0%,#070C1D_52%,#050816_100%)] p-6 text-white shadow-xl sm:flex-row sm:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                <Sparkles className="h-3 w-3" />
                Gemini Live Real-Time Voice
              </div>
              <h3 className="mt-2 font-display text-xl font-bold">
                Hate typing resume bullets? Talk it out with the AI Nebula.
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                The Voice Nebula reads your resumes and Milanote board, interviews you out loud for 3 minutes to uncover real numbers, and pins everything straight onto your board and Master Resume automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={onLaunchVoice}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_28px_rgba(34,211,238,0.45)] hover:bg-cyan-300"
            >
              <Mic className="h-4 w-4" />
              Launch Voice Nebula
            </button>
          </div>

          <div className="studio-card rounded-2xl p-6">
            <div className="max-w-3xl">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Dump One or More Old Resumes → Auto-Build Master CV + Milanote Board
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Paste as many old resumes, LinkedIn dumps, or messy brag docs as you have. YouDoYou builds both your verified{" "}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">
                  cv.md
                </code>{" "}
                AND explodes your roles, metrics, and projects onto the Milanote Board so you never have to manually edit a resume document again.
              </p>
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  1. Paste old resume(s), LinkedIn profile, or messy brag doc
                </label>
                <textarea
                  value={rawPaste}
                  onChange={(e) => setRawPaste(e.target.value)}
                  rows={13}
                  placeholder="Paste one or several old resumes, LinkedIn experience sections, or performance review notes here..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    2. Proudest measurable win (revenue, time saved, scale)
                  </label>
                  <textarea
                    value={proudestWin}
                    onChange={(e) => setProudestWin(e.target.value)}
                    rows={2}
                    placeholder="e.g. Rebuilt onboarding flow, cut activation time from 6 weeks to 9 days..."
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    3. Hardest problem you solved end to end
                  </label>
                  <textarea
                    value={hardestProblem}
                    onChange={(e) => setHardestProblem(e.target.value)}
                    rows={2}
                    placeholder="e.g. Untangled legacy billing pipeline with zero downtime while passing SOC 2..."
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    4. Target job titles you actually want
                  </label>
                  <input
                    type="text"
                    value={targetRolesInput}
                    onChange={(e) => setTargetRolesInput(e.target.value)}
                    placeholder="e.g. Staff Solutions Architect, Principal Platform Engineer"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    5. Dealbreakers / non-negotiables
                  </label>
                  <input
                    type="text"
                    value={nonNegotiables}
                    onChange={(e) => setNonNegotiables(e.target.value)}
                    placeholder="e.g. Remote US or Chicago hybrid, $190k+ base, no unpaid 20-hour take-homes"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={isBuilding || rawPaste.trim().length < 40}
                  onClick={async () => {
                    const ok = await onBuildWithAi({
                      rawText: rawPaste,
                      brainDumpNotes: boardCards
                        .filter((c) => c.source !== "master_sync")
                        .map((c) => `[${c.tag}] ${c.text}`),
                      answers: {
                        proudestWin,
                        hardestProblem,
                        targetRoles: targetRolesInput,
                        nonNegotiables,
                      },
                    });
                    if (ok) setSubMode("canvas");
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isBuilding ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Building Master CV & Milanote Board...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Convert Into Master CV + Milanote Board
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {subMode === "markdown" && (
        <div className="studio-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                career-ops Compatible cv.md
              </h3>
              <p className="text-xs text-slate-500">
                Drop this file straight into career-ops-hq/career-ops if you run the local CLI too.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyMd}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copiedMd ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                  Copied
                </>
              ) : (
                "Copy Markdown"
              )}
            </button>
          </div>
          <pre className="max-h-[600px] overflow-auto rounded-xl border border-slate-800 bg-[#050816] p-4 font-mono text-xs leading-relaxed text-slate-100">
            {markdownPreview}
          </pre>
        </div>
      )}

      {subMode === "structured" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <section className="studio-card rounded-2xl p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Identity & Master Summary
              </h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Full Name
                  </label>
                  <input
                    value={master.fullName}
                    onChange={(e) =>
                      onChangeMaster({ ...master, fullName: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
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
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Email
                  </label>
                  <input
                    value={master.email}
                    onChange={(e) =>
                      onChangeMaster({ ...master, email: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">
                    Location & Work Preference
                  </label>
                  <input
                    value={master.location}
                    onChange={(e) =>
                      onChangeMaster({ ...master, location: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="text-xs font-medium text-slate-600">
                  Master Professional Summary
                </label>
                <textarea
                  rows={4}
                  value={master.summary}
                  onChange={(e) =>
                    onChangeMaster({ ...master, summary: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Verified Work Experience
                </h3>
                <span className="text-xs text-slate-500">
                  Synced bidirectionally with your Milanote Career Board
                </span>
              </div>

              {master.experience.map((exp, expIdx) => (
                <div key={exp.id} className="studio-card rounded-2xl p-5">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      value={exp.role}
                      onChange={(e) => {
                        const next = [...master.experience];
                        next[expIdx] = { ...exp, role: e.target.value };
                        onChangeMaster({ ...master, experience: next });
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="Role title"
                    />
                    <input
                      value={exp.company}
                      onChange={(e) => {
                        const next = [...master.experience];
                        next[expIdx] = { ...exp, company: e.target.value };
                        onChangeMaster({ ...master, experience: next });
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="Company"
                    />
                    <input
                      value={exp.dates}
                      onChange={(e) => {
                        const next = [...master.experience];
                        next[expIdx] = { ...exp, dates: e.target.value };
                        onChangeMaster({ ...master, experience: next });
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="2022 - Present"
                    />
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {exp.bullets.map((b, bi) => (
                      <div key={bi} className="flex items-start gap-2">
                        <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                        <textarea
                          rows={2}
                          value={b}
                          onChange={(e) => updateBullet(expIdx, bi, e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm leading-relaxed text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => removeBullet(expIdx, bi)}
                          className="mt-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove bullet"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addBullet(expIdx)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add verified achievement bullet
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>

          <div className="space-y-5 lg:col-span-4">
            <section className="studio-card rounded-2xl p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Verified Skills Pool
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Tailoring can reorder or trim this pool—never invent skills outside it.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {master.coreCompetencies.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                  >
                    {skill}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeMaster({
                          ...master,
                          coreCompetencies: master.coreCompetencies.filter(
                            (s) => s !== skill
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCompetency();
                    }
                  }}
                  placeholder="Add verified skill..."
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCompetency}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Add
                </button>
              </div>
            </section>

            {master.weakBulletTips && master.weakBulletTips.length > 0 && (
              <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
                <div className="flex items-center gap-2 text-amber-900">
                  <Lightbulb className="h-4 w-4 text-[#B45309]" />
                  <h3 className="text-sm font-bold">
                    Impact Prompts (Strengthen Weak Bullets)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-amber-900/80">
                  Drop the real numbers onto your Milanote Board or talk them out with Voice Nebula:
                </p>
                <div className="mt-3 space-y-3">
                  {master.weakBulletTips.map((tip, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200/80 bg-white p-3 text-xs"
                    >
                      <div className="font-semibold text-slate-800">
                        {tip.role}
                      </div>
                      <p className="mt-1 text-slate-500 line-clamp-2">
                        &ldquo;{tip.original}&rdquo;
                      </p>
                      <p className="mt-2 font-medium text-[#B45309]">
                        Ask yourself: {tip.question}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
