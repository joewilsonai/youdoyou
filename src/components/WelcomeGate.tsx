"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { GlassStudioControl } from "./GlassStudioControl";

export interface WelcomeGateProps {
  onSignInGoogle: () => void;
  onExploreDemo: () => void;
  signingIn: boolean;
  authError?: string | null;
}

type PreviewTab = "fit" | "canvas" | "diff";
type SampleRoleId = "meridian" | "stealth";

interface SampleEvidenceRow {
  id: string;
  positive: boolean;
  text: string;
  source: string;
}

interface SampleRole {
  id: SampleRoleId;
  company: string;
  title: string;
  meta: string;
  score: number;
  verdictLabel: string;
  shortStatus: string;
  tone: "pass" | "stop";
  lizSummary: string;
  metrics: Array<{ label: string; highlight?: boolean }>;
  evidence: SampleEvidenceRow[];
  gateHint: string;
}

const PREVIEW_TABS: Array<{ id: PreviewTab; label: string }> = [
  { id: "fit", label: "Fit Score" },
  { id: "canvas", label: "YouDoYouCanvas" },
  { id: "diff", label: "ATS Diff" },
];

const SAMPLE_ROLES: Record<SampleRoleId, SampleRole> = {
  meridian: {
    id: "meridian",
    company: "Meridian Cloud",
    title: "Staff AI Solutions Architect",
    meta: "Meridian Cloud · Remote US · $235k–$265k",
    score: 4.6,
    verdictLabel: "Strong Apply",
    shortStatus: "Apply",
    tone: "pass",
    lizSummary:
      "Real-Talk Liz: Direct architecture fit. Your enterprise RAG latency win and SOC 2 rollout hit 4 of 5 core requirements.",
    metrics: [
      { label: "Skills 94%" },
      { label: "Scope 4.8" },
      { label: "Comp Verified", highlight: true },
    ],
    evidence: [
      {
        id: "ev-rag",
        positive: true,
        text: "Cut p95 RAG retrieval latency 42% (840ms → 485ms) across 1.4M enterprise docs",
        source: "Master Resume §2",
      },
      {
        id: "ev-soc2",
        positive: true,
        text: "Led 6-week multi-tenant VPC & SOC 2 rollout closing $1.8M ARR expansion",
        source: "YouDoYouCanvas · Win #14",
      },
    ],
    gateHint: "Zero auto-apply · Direct link ready",
  },
  stealth: {
    id: "stealth",
    company: "VP of AI, Stealth",
    title: "VP of AI, Stealth",
    meta: "Stealth Seed · Hybrid 5d · Comp Unlisted",
    score: 2.1,
    verdictLabel: "Skip Recommended",
    shortStatus: "Skip Recommended",
    tone: "stop",
    lizSummary:
      "Real-Talk Liz: Pass on this one. Unlisted salary band plus a unicorn spec mixing CUDA kernels, IC sales quota, and fundraising.",
    metrics: [
      { label: "Skills 48%" },
      { label: "Scope 1.9" },
      { label: "Comp Hidden" },
    ],
    evidence: [
      {
        id: "ev-unicorn",
        positive: false,
        text: "Spec demands 8+ yrs custom CUDA kernels alongside $4M direct enterprise sales quota",
        source: "JD Audit · Flag #1",
      },
      {
        id: "ev-comp",
        positive: false,
        text: "Salary range omitted and hidden white-text ATS prompt block stripped before scoring",
        source: "Injection Guard · Blocked",
      },
    ],
    gateHint: "Zero auto-apply · Saved 45m of form spam",
  },
};

const GUARANTEES = [
  {
    icon: Lock,
    label: "Per-user Postgres RLS isolation",
  },
  {
    icon: ShieldCheck,
    label: "Parsed in memory · never sold or trained on",
  },
  {
    icon: Trash2,
    label: "Free & MIT open source · 1-click full wipe",
  },
];

const ATS_LINT_CHECKS = [
  "Single-column",
  "Zero tables",
  "Exact dates",
  "PDF/A text",
];

function ScoreRing({
  score,
  tone,
}: {
  score: number;
  tone: "pass" | "stop";
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(5, score));
  const dashOffset = circumference * (1 - clamped / 5);
  const strokeVar =
    tone === "pass" ? "var(--tone-pass-ink)" : "var(--tone-stop-ink)";

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg
        className="h-16 w-16 -rotate-90"
        viewBox="0 0 64 64"
        aria-hidden="true"
      >
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="var(--hairline-strong)"
          strokeWidth="4.5"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={strokeVar}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-[17px] font-bold tracking-tight text-ink-1 tabular-nums">
          {score.toFixed(1)}
        </span>
        <span className="mt-0.5 text-[9.5px] font-medium text-ink-3 tabular-nums">
          / 5.0
        </span>
      </div>
    </div>
  );
}

export function WelcomeGate({
  onSignInGoogle,
  onExploreDemo,
  signingIn,
  authError,
}: WelcomeGateProps) {
  const [previewTab, setPreviewTab] = useState<PreviewTab>("fit");
  const [selectedRoleId, setSelectedRoleId] = useState<SampleRoleId>("meridian");

  const activeRole = SAMPLE_ROLES[selectedRoleId];

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-x-clip bg-surface-canvas text-ink-1">
      {/* Subtle Dual-Theme Ambient Glow (reads live --ydy-tint-rgb tokens) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(56% 44% at 78% 6%, rgba(var(--ydy-tint-rgb), 0.16), transparent 66%), radial-gradient(46% 38% at 14% 24%, rgba(var(--ydy-tint-2-rgb), 0.10), transparent 64%), radial-gradient(50% 40% at 52% 96%, rgba(var(--ydy-tint-rgb), 0.08), transparent 68%)",
        }}
      />

      {/* Restrained Floating macOS 27 Glass Nav Capsule */}
      <header className="relative z-30 mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6">
        <div className="ydy-glass-bar flex items-center justify-between gap-3 rounded-full px-3.5 py-2 sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="ydy-app-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] font-display text-[12px] font-extrabold tracking-tight text-white sm:h-9 sm:w-9 sm:text-[13px]">
              YDY
            </div>
            <span className="truncate font-display text-[15px] font-bold tracking-[-0.025em] text-ink-1 sm:text-base">
              YouDoYou
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onExploreDemo}
              className="rounded-full border border-hairline bg-surface-well px-3.5 py-1.5 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tone-info-border"
            >
              Explore Demo
            </button>
            <GlassStudioControl compact />
          </div>
        </div>
      </header>

      {/* Asymmetric 12-Column Editorial Hero */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-10 sm:px-6 lg:py-14">
        <div className="grid w-full grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Editorial Column */}
          <div className="min-w-0 lg:col-span-5">
            <h1 className="text-balance font-display text-4xl font-bold leading-[1.04] tracking-[-0.035em] text-ink-1 sm:text-[46px] lg:text-[52px]">
              Filter harder. Tailor honestly. You press submit.
            </h1>

            <p className="mt-5 max-w-[46ch] text-[15px] leading-relaxed text-ink-2">
              Drop your resume once into YouDoYouCanvas. Score live roles 1–5
              with Real-Talk Liz, build zero-fabrication ATS PDFs backed by
              citations, and stay in control of every application.
            </p>

            {authError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-xl border border-tone-stop-border bg-tone-stop-bg px-3.5 py-2.5 text-xs leading-relaxed text-tone-stop-ink"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 break-words">
                  Sign-in issue: {authError}
                </span>
              </div>
            )}

            {/* Primary & Secondary CTAs */}
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                disabled={signingIn}
                onClick={onSignInGoogle}
                className="inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-ink-1 px-6 py-3 text-[13.5px] font-semibold text-surface-canvas shadow-lg transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tone-info-border focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas disabled:opacity-60 sm:w-auto"
              >
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                {signingIn ? "Connecting to Google..." : "Continue with Google"}
              </button>

              <button
                type="button"
                onClick={onExploreDemo}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-hairline-strong bg-surface-well px-5 py-3 text-[13.5px] font-semibold text-ink-1 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tone-info-border sm:w-auto"
              >
                Explore Interactive Demo
                <ArrowRight className="h-3.5 w-3.5 text-ink-2" />
              </button>
            </div>

            {/* Quiet Architectural Guarantees */}
            <ul className="mt-8 space-y-2.5 border-t border-hairline pt-6">
              {GUARANTEES.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  className="flex min-w-0 items-center gap-2.5 text-[12.5px] text-ink-2"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-tone-pass-ink" />
                  <span className="min-w-0 truncate">{label}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Column: Interactive macOS 27 Studio Showcase Window */}
          <div className="min-w-0 lg:col-span-7">
            <section
              aria-label="YouDoYou Studio interactive preview"
              className="overflow-hidden rounded-[22px] border border-hairline-strong bg-surface-panel shadow-2xl"
            >
              {/* macOS Window Chrome + Segmented Preview Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-hairline bg-surface-well px-3.5 py-2.5 sm:px-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex shrink-0 items-center gap-1.5"
                    aria-hidden="true"
                  >
                    <span className="h-2.5 w-2.5 rounded-full bg-hairline-strong" />
                    <span className="h-2.5 w-2.5 rounded-full bg-hairline-strong" />
                    <span className="h-2.5 w-2.5 rounded-full bg-hairline-strong" />
                  </div>
                  <span className="hidden truncate text-[11px] font-medium text-ink-3 sm:inline">
                    YouDoYou Studio
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Preview studio rooms"
                  className="ydy-segmented inline-flex max-w-full items-center gap-0.5 rounded-xl p-1"
                >
                  {PREVIEW_TABS.map((tab) => {
                    const active = previewTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setPreviewTab(tab.id)}
                        className={`rounded-[9px] px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                          active
                            ? "ydy-segmented-active"
                            : "text-ink-2 hover:text-ink-1"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Studio Viewport Body */}
              <div className="p-4 sm:p-5">
                {previewTab === "fit" && (
                  <div role="tabpanel" aria-label="Fit Score preview">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      {/* Primary Calm Verdict Panel */}
                      <div className="min-w-0 rounded-xl border border-hairline bg-surface-well p-4 sm:col-span-8">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-ink-3 tabular-nums">
                              {activeRole.meta}
                            </p>
                            <h2 className="mt-0.5 truncate font-display text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
                              {activeRole.title}
                            </h2>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                              activeRole.tone === "pass"
                                ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                                : "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink"
                            }`}
                          >
                            {activeRole.verdictLabel}
                          </span>
                        </div>

                        <div className="mt-4 flex items-center gap-4">
                          <ScoreRing
                            score={activeRole.score}
                            tone={activeRole.tone}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs leading-relaxed text-ink-2">
                              {activeRole.lizSummary}
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-ink-3 tabular-nums">
                              {activeRole.metrics.map((metric) => (
                                <span
                                  key={metric.label}
                                  className={
                                    metric.highlight
                                      ? "text-tone-pass-ink"
                                      : undefined
                                  }
                                >
                                  {metric.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Muted Queue Comparison Sidebar */}
                      <div className="flex min-w-0 flex-col gap-2 sm:col-span-4">
                        <div className="flex items-center justify-between px-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-3 tabular-nums">
                          <span>Scored Queue</span>
                          <span>2</span>
                        </div>

                        {(["meridian", "stealth"] as SampleRoleId[]).map(
                          (roleId) => {
                            const item = SAMPLE_ROLES[roleId];
                            const selected = roleId === selectedRoleId;
                            return (
                              <button
                                key={roleId}
                                type="button"
                                onClick={() => setSelectedRoleId(roleId)}
                                className={`min-w-0 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                                  selected
                                    ? "border-tone-info-border bg-surface-selected"
                                    : "border-hairline bg-surface-well hover:border-hairline-strong hover:bg-surface-hover"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`truncate text-[11.5px] font-semibold ${
                                      selected ? "text-ink-1" : "text-ink-2"
                                    }`}
                                  >
                                    {item.company}
                                  </span>
                                  <span
                                    className={`shrink-0 text-[11.5px] font-bold tabular-nums ${
                                      item.tone === "pass"
                                        ? "text-tone-pass-ink"
                                        : "text-tone-stop-ink"
                                    }`}
                                  >
                                    {item.score.toFixed(1)}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-2">
                                  <span className="truncate text-[10.5px] text-ink-3">
                                    {roleId === "meridian"
                                      ? "Staff AI Architect"
                                      : "Unicorn spec"}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold leading-none whitespace-nowrap ${
                                      item.tone === "pass"
                                        ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                                        : "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink"
                                    }`}
                                  >
                                    {item.shortStatus}
                                  </span>
                                </div>
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>

                    {/* Hairline-Divided Verified Evidence Rows */}
                    <div className="mt-3.5 overflow-hidden rounded-xl border border-hairline bg-surface-well">
                      <div className="flex items-center justify-between border-b border-hairline px-3.5 py-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                        <span>
                          {activeRole.tone === "pass"
                            ? "Verified Résumé Evidence"
                            : "Honest Dealbreaker Flags"}
                        </span>
                        <span className="tabular-nums">2 citations</span>
                      </div>
                      <div className="divide-y divide-hairline">
                        {activeRole.evidence.map((row) => (
                          <div
                            key={row.id}
                            className="flex items-start justify-between gap-3 px-3.5 py-2.5"
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              {row.positive ? (
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tone-pass-ink" />
                              ) : (
                                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tone-stop-ink" />
                              )}
                              <p className="min-w-0 text-xs leading-relaxed text-ink-1">
                                {row.text}
                              </p>
                            </div>
                            <span className="hidden shrink-0 font-mono text-[10.5px] text-ink-3 sm:inline">
                              {row.source}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {previewTab === "canvas" && (
                  <div
                    role="tabpanel"
                    aria-label="YouDoYouCanvas preview"
                    className="ydy-canvas-surface relative overflow-hidden rounded-xl border border-hairline p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-ink-3 tabular-nums">
                        YouDoYouCanvas · 14 verified career nodes
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-medium text-tone-info-ink">
                        <span className="nebula-dot h-2 w-2 rounded-full" />
                        Live scorer memory
                      </span>
                    </div>

                    <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <article className="ydy-canvas-tile min-w-0 rounded-xl p-3.5">
                        <span className="inline-flex items-center rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-semibold text-tone-pass-ink">
                          Quantified Win
                        </span>
                        <h3 className="mt-2 font-display text-xs font-semibold text-ink-1">
                          42% faster enterprise RAG
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                          Hybrid BM25 + vector reranker cut p95 latency from
                          840ms to 485ms across 1.4M docs.
                        </p>
                        <p className="mt-2.5 font-mono text-[10px] text-ink-3 tabular-nums">
                          Cited in 3 tailored PDFs
                        </p>
                      </article>

                      <article className="ydy-canvas-tile min-w-0 rounded-xl p-3.5 sm:translate-y-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 text-[10px] font-semibold text-tone-info-ink">
                          <span className="nebula-dot h-1.5 w-1.5 rounded-full" />
                          Real-Talk Liz Note
                        </span>
                        <h3 className="mt-2 font-display text-xs font-semibold text-ink-1">
                          Lead with revenue scope
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                          &ldquo;Stop burying the $1.8M ARR expansion under
                          infra bullets. Put exec scoping on line one.&rdquo;
                        </p>
                        <p className="mt-2.5 font-mono text-[10px] text-ink-3 tabular-nums">
                          Voice note · 01:18
                        </p>
                      </article>

                      <article className="ydy-canvas-tile min-w-0 rounded-xl p-3.5">
                        <span className="inline-flex items-center rounded-full border border-tone-warn-border bg-tone-warn-bg px-2 py-0.5 text-[10px] font-semibold text-tone-warn-ink">
                          Architecture Proof
                        </span>
                        <h3 className="mt-2 font-display text-xs font-semibold text-ink-1">
                          Zero-trust VPC isolation
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                          Per-tenant Postgres RLS and KMS envelope keys cleared
                          3 Fortune 500 security audits.
                        </p>
                        <p className="mt-2.5 font-mono text-[10px] text-ink-3">
                          Verified · Master §4
                        </p>
                      </article>
                    </div>

                    {/* Mini Floating Liquid Glass Canvas Dock */}
                    <div className="mt-5 flex justify-center">
                      <div className="ydy-canvas-dock inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-medium text-ink-2">
                        <span className="inline-flex items-center gap-1 text-ink-1">
                          <Plus className="h-3 w-3 text-tone-info-ink" />
                          Pin Win
                        </span>
                        <span
                          aria-hidden="true"
                          className="h-3 w-px bg-hairline-strong"
                        />
                        <span className="inline-flex items-center gap-1.5">
                          <span className="nebula-dot h-2 w-2 rounded-full" />
                          Ask Liz
                        </span>
                        <span
                          aria-hidden="true"
                          className="h-3 w-px bg-hairline-strong"
                        />
                        <span className="font-mono text-[10.5px] text-ink-3 tabular-nums">
                          100%
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {previewTab === "diff" && (
                  <div role="tabpanel" aria-label="ATS Diff preview">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-display text-xs font-semibold text-ink-1">
                          Meridian Cloud · Experience Bullet #2
                        </p>
                        <p className="text-[11px] text-ink-3">
                          Zero-fabrication rewrite · Every claim mapped to your
                          source record
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2.5 py-0.5 text-[11px] font-semibold text-tone-pass-ink tabular-nums">
                        <Check className="h-3 w-3" />
                        8/8 ATS lint checks passed
                      </span>
                    </div>

                    <div className="mt-3.5 space-y-2.5">
                      {/* Removed Generic Bullet */}
                      <div className="min-w-0 rounded-xl border border-tone-stop-border bg-tone-stop-bg px-3.5 py-3">
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-tone-stop-ink">
                          <span className="font-mono uppercase tracking-[0.04em]">
                            − Original (Generic)
                          </span>
                          <span>Unquantified scope</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-2 line-through decoration-tone-stop-ink/50">
                          Worked with enterprise clients to build AI search
                          features and improve backend latency across customer
                          deployments.
                        </p>
                      </div>

                      {/* Tailored Cited Bullet */}
                      <div className="min-w-0 rounded-xl border border-tone-pass-border bg-tone-pass-bg px-3.5 py-3">
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-tone-pass-ink">
                          <span className="font-mono uppercase tracking-[0.04em]">
                            + Tailored (Verified Citation)
                          </span>
                          <span className="tabular-nums">0 fabricated claims</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-1">
                          Architected multi-tenant RAG search across 1.4M
                          enterprise documents, cutting p95 latency 42% (840ms →
                          485ms) and driving $1.8M ARR expansion.
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-tone-pass-border pt-2 font-mono text-[10px] text-tone-pass-ink">
                          <span>Master Resume §2</span>
                          <span aria-hidden="true">·</span>
                          <span>YouDoYouCanvas Win #14</span>
                        </div>
                      </div>
                    </div>

                    {/* ATS Structural Lint Strip */}
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {ATS_LINT_CHECKS.map((check) => (
                        <div
                          key={check}
                          className="flex min-w-0 items-center justify-between gap-1.5 rounded-xl border border-hairline bg-surface-well px-2.5 py-1.5 text-[11px] font-medium text-ink-2"
                        >
                          <span className="truncate">{check}</span>
                          <Check className="h-3 w-3 shrink-0 text-tone-pass-ink" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Explicit "You Press Submit" Manual Gate Window Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface-well px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-tone-pass-ink" />
                  <span className="text-xs font-semibold text-ink-1 whitespace-nowrap">
                    You Press Submit
                  </span>
                  <span
                    aria-hidden="true"
                    className="hidden text-ink-3 sm:inline"
                  >
                    ·
                  </span>
                  <span className="truncate text-[11px] text-ink-3">
                    {activeRole.gateHint}
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface-panel px-2.5 py-0.5 text-[10.5px] font-medium text-ink-2">
                  Manual Gate
                  <ArrowUpRight className="h-3 w-3 text-ink-3" />
                </span>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Quiet Minimal MIT Attribution Footer */}
      <footer className="relative z-10 border-t border-hairline px-4 py-4 text-center text-xs text-ink-3 sm:px-6">
        Independent MIT-licensed studio based on{" "}
        <a
          href="https://github.com/career-ops-hq/career-ops"
          target="_blank"
          rel="noreferrer"
          className="text-ink-2 underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-ink-1"
        >
          career-ops
        </a>{" "}
        and{" "}
        <a
          href="https://github.com/joewilsonai/d2h2"
          target="_blank"
          rel="noreferrer"
          className="text-ink-2 underline decoration-hairline-strong underline-offset-2 transition-colors hover:text-ink-1"
        >
          Dumped2Hire
        </a>
        .
      </footer>
    </div>
  );
}
