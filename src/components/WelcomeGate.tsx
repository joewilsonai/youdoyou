"use client";

import { AlertCircle, ArrowDown, ArrowRight, Puzzle, Users, Sparkles } from "lucide-react";
import type { PreviewDemoId } from "@/lib/preview-demos";
import { ExtensionTour } from "./ExtensionTour";
import { GlassStudioControl } from "./GlassStudioControl";

export interface WelcomeGateProps {
  onSignInGoogle: () => void;
  onExploreDemo?: () => void;
  onPreviewDemo?: (id: PreviewDemoId) => void;
  signingIn: boolean;
  authError?: string | null;
}

export function WelcomeGate({
  onSignInGoogle,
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
              onClick={onSignInGoogle}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-hairline-strong bg-surface-well px-5 py-3 text-sm font-semibold text-ink-1 hover:bg-surface-hover disabled:opacity-60 sm:w-auto"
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
              {signingIn ? "Connecting to Google..." : "Sign in with Google"}
            </button>
          </div>

          <div className="mt-4 space-y-2.5 text-sm leading-relaxed text-ink-2">
            <p className="flex items-start gap-2">
              <Users className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              The preview has room for 50 accounts. After that, you can join the waiting list.
            </p>
            <p className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              The default is 3 AI runs per account per day. AI may pause when the shared budget runs out.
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
