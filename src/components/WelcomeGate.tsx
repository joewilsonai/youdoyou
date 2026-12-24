"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  FileDiff,
  Gauge,
  Layers,
  Lock,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { GLASS_TINTS, type GlassTintPreset } from "./GlassStudioControl";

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
  const [activeTint, setActiveTint] = useState<GlassTintPreset>(GLASS_TINTS[0]);

  return (
    <div
      className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#040813] text-white"
      style={
        {
          "--ydy-tint-rgb": activeTint.rgb,
          "--ydy-tint-2-rgb": activeTint.rgb2,
          "--ydy-tint-hex": activeTint.hex,
        } as React.CSSProperties
      }
    >
      {/* Ambient Liquid Glass Atmosphere */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          backgroundImage: `radial-gradient(65% 48% at 50% -4%, rgba(${activeTint.rgb}, 0.30), transparent 70%), radial-gradient(46% 38% at 84% 20%, rgba(${activeTint.rgb2}, 0.18), transparent 68%), radial-gradient(46% 36% at 14% 72%, rgba(${activeTint.rgb}, 0.13), transparent 70%)`,
        }}
      />

      {/* Floating macOS 27 Glass Nav Capsule */}
      <header className="relative z-10 mx-auto w-full max-w-5xl px-4 pt-5 sm:px-6">
        <div className="flex items-center justify-between gap-3 rounded-full border border-white/15 bg-white/[0.05] px-4 py-2.5 shadow-[0_18px_44px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-2xl">
          <div className="flex items-center gap-3">
            <div className="ydy-app-icon flex h-9 w-9 items-center justify-center rounded-[11px] font-display text-[13px] font-extrabold tracking-tight text-white">
              YDY
            </div>
            <span className="font-display text-base font-bold tracking-[-0.025em] text-white">
              YouDoYou
            </span>
          </div>

          <button
            type="button"
            onClick={onExploreDemo}
            className="rounded-full border border-white/16 bg-white/[0.07] px-4 py-1.5 text-xs font-semibold text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/[0.13]"
          >
            Explore Demo
          </button>
        </div>
      </header>

      {/* Center Hero Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 py-10 text-center sm:px-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/16 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-slate-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl">
          <span className="nebula-dot h-2 w-2 rounded-full" />
          Not an auto-apply bot · Free &amp; MIT open source
        </div>

        <h1 className="mt-6 max-w-3xl font-display text-4xl font-bold tracking-[-0.035em] text-white sm:text-6xl sm:leading-[1.04]">
          Filter harder. Tailor honestly. You press submit.
        </h1>

        <p className="mt-5 max-w-2xl text-[15.5px] leading-relaxed text-slate-300/90 sm:text-base">
          Drop your existing resume once. YouDoYou turns your career into a
          living YouDoYouCanvas, lets you pull up Real-Talk Liz — your blunt,
          screen-aware voice coach — on any screen, scores live jobs 1–5 so you
          skip bad fits, and builds zero-fabrication ATS resumes.
        </p>

        {authError && (
          <div className="mt-5 max-w-md rounded-2xl border border-rose-400/35 bg-rose-950/70 px-4 py-2.5 text-xs text-rose-200 backdrop-blur-xl">
            Sign-in issue: {authError}
          </div>
        )}

        {/* Primary CTA Cluster */}
        <div className="mt-8 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
          <button
            type="button"
            disabled={signingIn}
            onClick={onSignInGoogle}
            className="inline-flex w-full items-center justify-center gap-3 rounded-full bg-white px-7 py-3.5 text-sm font-semibold text-slate-950 shadow-[0_14px_38px_rgba(255,255,255,0.18),inset_0_1px_0_rgba(255,255,255,1)] hover:bg-slate-100 disabled:opacity-60 sm:w-auto"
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
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/18 bg-white/[0.07] px-6 py-3.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-xl hover:bg-white/[0.13] sm:w-auto"
          >
            Explore Interactive Demo
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Interactive Ambient Glass Tint Swatch Bar (Tuck Me Signature) */}
        <div
          role="group"
          aria-label="Preview studio glass tint"
          className="mt-6 inline-flex items-center gap-3 rounded-full border border-white/12 bg-white/[0.04] px-4 py-1.5 backdrop-blur-xl"
        >
          <span className="text-[11.5px] font-medium text-slate-400">
            Glass Tint:
          </span>
          <div className="flex items-center gap-2">
            {GLASS_TINTS.map((item) => {
              const active = item.id === activeTint.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTint(item)}
                  aria-label={item.label}
                  title={item.label}
                  className={`h-4 w-4 rounded-full transition-transform ${
                    active
                      ? "scale-125 ring-2 ring-white ring-offset-2 ring-offset-[#040813]"
                      : "opacity-75 hover:scale-110 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: item.hex }}
                />
              );
            })}
          </div>
        </div>

        {/* 3 Floating Liquid Glass Pillars */}
        <div className="mt-11 grid w-full gap-4 text-left sm:grid-cols-3">
          <div className="min-w-0 rounded-[22px] border border-white/14 bg-white/[0.05] p-5 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.20)] backdrop-blur-2xl">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-300/25 bg-cyan-400/12 text-cyan-300">
              <Layers className="h-4 w-4" />
            </div>
            <h2 className="mt-3.5 font-display text-[15px] font-semibold tracking-[-0.015em] text-white">
              YouDoYouCanvas + Real-Talk Liz
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300/80">
              Upload your old resume once. Pin wins or talk them out loud with
              Liz anytime — every new note feeds future applications without
              editing a Word doc.
            </p>
          </div>

          <div className="min-w-0 rounded-[22px] border border-white/14 bg-white/[0.05] p-5 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.20)] backdrop-blur-2xl">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-teal-300/25 bg-teal-400/12 text-teal-300">
              <Gauge className="h-4 w-4" />
            </div>
            <h2 className="mt-3.5 font-display text-[15px] font-semibold tracking-[-0.015em] text-white">
              Brutally Honest 1–5 Filter
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300/80">
              Catches unicorn specs, hidden pay, and prompt injections.
              Explicitly tells you when to skip a 2.1/5 trap instead of
              spamming it.
            </p>
          </div>

          <div className="min-w-0 rounded-[22px] border border-white/14 bg-white/[0.05] p-5 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.20)] backdrop-blur-2xl">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-blue-300/25 bg-blue-400/12 text-blue-300">
              <FileDiff className="h-4 w-4" />
            </div>
            <h2 className="mt-3.5 font-display text-[15px] font-semibold tracking-[-0.015em] text-white">
              Zero-Fabrication ATS PDF
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300/80">
              Inspect every side-by-side edit with verified citations, run 8 ATS
              lint checks, prep grounded STAR stories, and press submit
              yourself.
            </p>
          </div>
        </div>

        {/* Frosted Privacy Promise Strip */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-full border border-teal-400/22 bg-teal-500/[0.08] px-5 py-2.5 text-xs text-teal-100/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-teal-300" />
            Strict per-user Postgres RLS isolation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
            Never sold · Never trained on · Parsed in memory
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Trash2 className="h-3.5 w-3.5 text-teal-300" />
            1-click wipe data or delete account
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
