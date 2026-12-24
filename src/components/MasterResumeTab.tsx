"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Layers,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  layoutNonOverlappingBoard,
  type BrainDumpCard,
} from "@/lib/board-sync";
import {
  masterResumeToMarkdown,
  profileYamlFromMaster,
} from "@/lib/cv-renderer";
import type { StoredAiSettings } from "@/lib/storage";
import type { MasterResume } from "@/lib/types";
import { BrainDumpCanvas } from "./BrainDumpCanvas";

interface MasterResumeTabProps {
  master: MasterResume;
  boardCards: BrainDumpCard[];
  aiSettings: StoredAiSettings;
  onChangeMaster: (next: MasterResume) => void;
  onChangeBoardCards: (next: BrainDumpCard[]) => void;
  onSyncBoardToMaster: () => Promise<boolean>;
  isBuilding: boolean;
  onOpenUploader: () => void;
  onLaunchVoice: () => void;
  onNotify?: (kind: "ok" | "error", text: string) => void;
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
  aiSettings,
  onChangeMaster,
  onChangeBoardCards,
  onSyncBoardToMaster,
  isBuilding,
  onOpenUploader,
  onLaunchVoice,
  onNotify,
}: MasterResumeTabProps) {
  const [view, setView] = useState<"board" | "cv" | "markdown">("board");
  const [newSkill, setNewSkill] = useState("");
  const [copiedMd, setCopiedMd] = useState(false);

  const markdownPreview = useMemo(() => masterResumeToMarkdown(master), [master]);
  const liveUserNotes = boardCards.filter((c) => c.source !== "master_sync").length;

  const tidyBoard = () => {
    onChangeBoardCards(layoutNonOverlappingBoard(boardCards));
  };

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

  const addRole = () => {
    onChangeMaster({
      ...master,
      experience: [
        {
          id: `exp-${Date.now()}`,
          company: "",
          role: "",
          location: "",
          dates: "",
          bullets: [""],
        },
        ...master.experience,
      ],
    });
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

  return (
    <div className="space-y-4">
      {/* SINGLE Clean Unified Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setView("board")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                view === "board"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              YouDoYouCanvas ({boardCards.length})
            </button>
            <button
              type="button"
              onClick={() => setView("cv")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                view === "cv"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Master Resume
            </button>
            <button
              type="button"
              onClick={() => setView("markdown")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                view === "markdown"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              cv.md
            </button>
          </div>

          <span className="hidden rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] lg:inline">
            {master.fullName || "Your Career Vault"} · {liveUserNotes} live
            canvas note{liveUserNotes === 1 ? "" : "s"} auto-included in every
            job score
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenUploader}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
            Upload Resume
          </button>

          {view === "board" && boardCards.length > 0 && (
            <button
              type="button"
              onClick={tidyBoard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Tidy
            </button>
          )}

          <button
            type="button"
            disabled={isBuilding || boardCards.length === 0}
            onClick={() => void onSyncBoardToMaster()}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45 ${
              liveUserNotes > 0
                ? "bg-[#1D4ED8] text-white hover:bg-blue-700"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {isBuilding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Sync → cv.md
          </button>

          <button
            type="button"
            onClick={() =>
              downloadTextFile("cv.md", markdownPreview, "text/markdown")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            title="Download career-ops compatible cv.md"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </div>

      {view === "board" && (
        <BrainDumpCanvas
          cards={boardCards}
          aiSettings={aiSettings}
          onChangeCards={onChangeBoardCards}
          onLaunchVoice={onLaunchVoice}
          onNotify={onNotify}
        />
      )}

      {view === "markdown" && (
        <div className="studio-card rounded-2xl p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                career-ops Compatible cv.md
              </h3>
              <p className="text-xs text-slate-500">
                Drop straight into career-ops-hq/career-ops if you run the local CLI too.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    "profile.yml",
                    profileYamlFromMaster(master),
                    "text/yaml"
                  )
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Download profile.yml
              </button>
              <button
                type="button"
                onClick={handleCopyMd}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copiedMd ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-teal-300" />
                    Copied
                  </>
                ) : (
                  "Copy Markdown"
                )}
              </button>
            </div>
          </div>
          <pre className="max-h-[640px] overflow-auto rounded-xl border border-slate-800 bg-[#050816] p-4 font-mono text-xs leading-relaxed text-slate-100">
            {markdownPreview}
          </pre>
        </div>
      )}

      {view === "cv" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <section className="studio-card rounded-2xl p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Identity &amp; Master Summary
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
                    placeholder="Your full name"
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
                    placeholder="e.g. Enterprise AI Architect"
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
                    placeholder="you@domain.com"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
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
                    placeholder="e.g. St. Louis, MO (Remote US)"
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
                  placeholder="Your verified career narrative (no forced 1-page cutoffs)..."
                  className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Verified Work Experience
                </h3>
                <button
                  type="button"
                  onClick={addRole}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Role
                </button>
              </div>

              {master.experience.length === 0 ? (
                <div className="studio-card rounded-2xl p-6 text-center text-xs text-slate-500">
                  No roles yet. Upload your resume above, click Add Role, or talk through your experience with Real-Talk Liz.
                </div>
              ) : (
                master.experience.map((exp, expIdx) => (
                  <div key={exp.id} className="studio-card rounded-2xl p-5">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <input
                        value={exp.role}
                        onChange={(e) => {
                          const next = [...master.experience];
                          next[expIdx] = { ...exp, role: e.target.value };
                          onChangeMaster({ ...master, experience: next });
                        }}
                        placeholder="Role title"
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <input
                        value={exp.company}
                        onChange={(e) => {
                          const next = [...master.experience];
                          next[expIdx] = { ...exp, company: e.target.value };
                          onChangeMaster({ ...master, experience: next });
                        }}
                        placeholder="Company"
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <input
                        value={exp.dates}
                        onChange={(e) => {
                          const next = [...master.experience];
                          next[expIdx] = { ...exp, dates: e.target.value };
                          onChangeMaster({ ...master, experience: next });
                        }}
                        placeholder="2021 - Present"
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div className="mt-4 space-y-2.5">
                      {exp.bullets.map((b, bi) => (
                        <div key={bi} className="flex items-start gap-2">
                          <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                          <textarea
                            rows={2}
                            value={b}
                            onChange={(e) =>
                              updateBullet(expIdx, bi, e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm leading-relaxed text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeBullet(expIdx, bi)}
                            className="mt-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
                        Add bullet
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>

          <div className="space-y-5 lg:col-span-4">
            <section className="studio-card rounded-2xl p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Verified Skills Pool
              </h3>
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
                  <h3 className="text-sm font-bold">Impact Prompts</h3>
                </div>
                <div className="mt-3 space-y-3">
                  {master.weakBulletTips.map((tip, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200/80 bg-white p-3 text-xs"
                    >
                      <div className="font-semibold text-slate-800">
                        {tip.role}
                      </div>
                      <p className="mt-1.5 font-medium text-[#B45309]">
                        {tip.question}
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
