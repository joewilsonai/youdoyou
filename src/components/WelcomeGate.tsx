"use client";

import React from "react";
import {
  ArrowRight,
  FileDiff,
  Gauge,
  Layers,
  Lock,
  ShieldCheck,
  Trash2,
} from "lucide-react";

interface WelcomeGateProps {
  onSignInGoogle: () => void;
  onExploreDemo: () => void;
  signingIn: boolean;
  authError?: string | null;
}

export function WelcomeGate({
  onSignInGoogle,
  onExploreDemo,
  signingIn,
  authError,
}: WelcomeGateProps) {
  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#050816] text-white">
      {/* Ambient cosmic backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 65% 48% at 50% 0%, rgba(37,99,235,0.28), transparent 70%), radial-gradient(ellipse 40% 35% at 80% 20%, rgba(34,211,238,0.16), transparent 65%)",
        }}
      />

      {/* Minimal top strip */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 font-display text-sm font-extrabold text-white shadow-[0_0_24px_rgba(37,99,235,0.5)]">
            YDY
          </div>
          <span className="font-display text-lg font-extrabold tracking-tight text-white">
            YouDoYou
          </span>
        </div>

        <button
          type="button"
          onClick={onExploreDemo}
          className="rounded-lg border border-white/15 bg-white/6 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/12"
        >
          Explore Demo
        </button>
      </header>

      {/* Center Hero Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-8 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-semibold text-cyan-200">
          <span className="nebula-dot h-2 w-2 rounded-full" />
          Not an auto-apply bot · Free & MIT open source
        </div>

        <h1 className="mt-6 max-w-3xl font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl sm:leading-[1.08]">
          Filter harder. Tailor honestly. You press submit.
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-300">
          Drop your existing resume once. YouDoYou turns your career into a living YouDoYouCanvas, lets you pull up Real-Talk Liz—your blunt, screen-aware voice coach—on any screen, searches live jobs and scores them 1–5 so you skip bad fits, and builds zero-fabrication ATS resumes.
        </p>

        {authError && (
          <div className="mt-5 max-w-md rounded-xl border border-rose-400/40 bg-rose-950/70 px-4 py-2.5 text-xs text-rose-200">
            Sign-in issue: {authError}
          </div>
        )}

        {/* Primary CTA Cluster */}
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
          <button
            type="button"
            disabled={signingIn}
            onClick={onSignInGoogle}
            className="inline-flex items-center justify-center gap-3 rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-slate-950 shadow-[0_0_36px_rgba(255,255,255,0.2)] hover:bg-slate-100 disabled:opacity-60"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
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
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/6 px-5 py-3.5 text-sm font-semibold text-slate-200 hover:bg-white/12"
          >
            Explore Interactive Demo
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Crisp Pillars */}
        <div className="mt-12 grid w-full gap-4 text-left sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
            <Layers className="h-5 w-5 text-cyan-300" />
            <h2 className="mt-3 font-display text-sm font-bold text-white">
              YouDoYouCanvas + Real-Talk Liz
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Upload your old resume once. Pin wins or talk them out loud with Liz anytime—every new note feeds future applications without editing a Word doc.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
            <Gauge className="h-5 w-5 text-teal-300" />
            <h2 className="mt-3 font-display text-sm font-bold text-white">
              Brutally Honest 1–5 Filter
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Catches unicorn specs, hidden pay, and prompt injections. Explicitly tells you when to skip a 2.1/5 trap instead of spamming it.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
            <FileDiff className="h-5 w-5 text-blue-300" />
            <h2 className="mt-3 font-display text-sm font-bold text-white">
              Zero-Fabrication ATS PDF
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Inspect every side-by-side edit with verified citations, run 8 ATS lint checks, prep grounded STAR stories, and press submit yourself.
            </p>
          </div>
        </div>

        {/* Privacy Promise Strip */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-2xl border border-teal-400/20 bg-teal-950/25 px-5 py-3 text-xs text-teal-100/90">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-teal-300" />
            Strict per-user Postgres RLS isolation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
            Never sold · Never trained on · Files parsed in memory only
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Trash2 className="h-3.5 w-3.5 text-teal-300" />
            1-click wipe data or delete account permanently
          </span>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/8 px-6 py-4 text-center text-xs text-slate-500">
        Independent MIT-licensed studio based on{" "}
        <a
          href="https://github.com/career-ops-hq/career-ops"
          target="_blank"
          rel="noreferrer"
          className="text-slate-300 underline decoration-white/20 underline-offset-2 hover:text-white"
        >
          career-ops
        </a>{" "}
        and{" "}
        <a
          href="https://github.com/joewilsonai/d2h2"
          target="_blank"
          rel="noreferrer"
          className="text-slate-300 underline decoration-white/20 underline-offset-2 hover:text-white"
        >
          Dumped2Hire
        </a>
        .
      </footer>
    </div>
  );
}
