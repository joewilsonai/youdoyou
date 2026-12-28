"use client";

import { AlertCircle, ArrowDown, ArrowRight, Puzzle, LockKeyhole, Sparkles } from "lucide-react";
import type { PreviewDemoId } from "@/lib/preview-demos";
import { ExtensionTour } from "./ExtensionTour";
import { GlassStudioControl } from "./GlassStudioControl";

export interface WelcomeGateProps {
  onSignIn: () => void;
  onExploreDemo?: () => void;
  onPreviewDemo?: (id: PreviewDemoId) => void;
  signingIn: boolean;
  authError?: string | null;
}

export function WelcomeGate({
  onSignIn,
  onPreviewDemo,
  signingIn,
  authError,
}: WelcomeGateProps) {
  return (
    <div className="relative flex min-h-dvh flex-col text-ink-1">
      <header className="relative z-30 mx-auto w-full max-w-[90rem] px-4 pt-4 sm:px-6 sm:pt-6">
        <div className="ydy-glass-bar flex items-center gap-2.5 rounded-full px-3.5 py-2 sm:px-4 sm:py-2.5">
          <div className="ydy-app-icon flex size-8 items-center justify-center rounded-[10px] font-display text-sm font-extrabold text-white sm:size-9">
            YDY
          </div>
          <span className="flex-1 font-display font-bold">YouDoYou</span>
          <span className="hidden text-sm font-medium text-ink-2 lg:inline">Preview</span>
          <a href="#web-sign-in" className="inline-flex min-h-11 items-center text-sm font-semibold text-tone-info-ink lg:hidden">Sign in</a>
          <GlassStudioControl compact />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[82rem] flex-1 content-center gap-y-4 px-4 py-5 lg:gap-y-6 sm:px-6 lg:grid-cols-12 lg:gap-x-12 lg:py-12">
        <div className="min-w-0 self-end lg:col-span-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-tone-pass-ink">
            <Puzzle className="size-5" aria-hidden="true" /> Chrome extension · Private preview
          </p>
          <h1 className="mt-4 text-balance font-display text-[clamp(2.1rem,4vw,3.5rem)] font-extrabold leading-[1.06] tracking-[-0.045em]">
            Save the job. <span className="block text-tone-warn-ink">Skip the retyping.</span>
          </h1>
          <p className="mt-4 max-w-[48ch] text-base leading-relaxed text-ink-2 sm:text-lg">
            Save a LinkedIn posting, tailor your résumé and choose which fields to fill on the employer’s form. <strong className="font-semibold text-ink-1">You press Submit.</strong>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 text-sm font-semibold">
            <a href="#sample-preview" className="inline-flex min-h-11 items-center gap-2 text-tone-pass-ink hover:underline lg:hidden">
              Try it <ArrowDown className="size-4" aria-hidden="true" />
            </a>
            <a href="/extension" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-tone-pass-ink">
              How the extension works <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="min-w-0 self-center lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
          <ExtensionTour onPreviewDemo={onPreviewDemo} />
        </div>

        <div className="min-w-0 self-start border-t border-hairline pt-5 lg:col-span-5 lg:col-start-1 lg:row-start-2">
          <p className="text-sm leading-relaxed text-ink-2">
            Use the web app with your own résumé and jobs on any device. No extension required.
          </p>
          {authError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-xl border border-tone-stop-border bg-tone-stop-bg px-3.5 py-2.5 text-sm text-tone-stop-ink"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 wrap-anywhere">{authError}</span>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              id="web-sign-in"
              type="button"
              disabled={signingIn}
              onClick={onSignIn}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-hairline-strong bg-surface-well px-5 py-3 text-sm font-semibold text-ink-1 hover:bg-surface-hover disabled:opacity-60 sm:w-auto"
            >
              <LockKeyhole className="size-4" aria-hidden="true" />
              {signingIn ? "Opening sign-in…" : "Owner sign-in"}
            </button>
          </div>

          <div className="mt-4 space-y-2.5 text-sm leading-relaxed text-ink-2">
            <p className="flex items-start gap-2">
              <LockKeyhole className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              This workspace is private. Registration is closed.
            </p>
            <p className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              AI may pause when the daily budget runs out. You can still view your saved work.
            </p>
          </div>
        </div>
      </main>

      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-hairline px-4 py-4 text-center text-sm text-ink-2 sm:px-6">
        <a className="py-2 underline underline-offset-4 hover:text-ink-1" href="/privacy">Privacy</a>
        <a className="py-2 underline underline-offset-4 hover:text-ink-1" href="/terms">Terms</a>
        <span>
          Based on{" "}
          <a href="https://github.com/career-ops-hq/career-ops" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink-1">career-ops</a>
          {" "}and{" "}
          <a href="https://github.com/joewilsonai/d2h2" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink-1">Dumped2Hire</a>
        </span>
      </footer>
    </div>
  );
}
