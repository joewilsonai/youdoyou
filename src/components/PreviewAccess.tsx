"use client";

import { ArrowUpRight, CircleCheck, Clock3, LockKeyhole, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ownerSignInPath, readPreviewAccess, signOutPreview, type PreviewAccess } from "@/lib/preview-client";

type Access = PreviewAccess | "checking" | "unavailable";

export function PreviewBoundary({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Access>("checking");

  useEffect(() => {
    let current = true;
    readPreviewAccess().then(
      (result) => { if (current) setAccess(result); },
      () => { if (current) setAccess("unavailable"); }
    );
    return () => { current = false; };
  }, []);

  return <PreviewView access={access}>{children}</PreviewView>;
}

export function PreviewView({ access, children }: { access: Access; children: ReactNode }) {
  if (access === "checking") {
    return (
      <main className="grid min-h-dvh place-items-center">
        <p role="status" className="flex items-center gap-3 text-sm text-ink-2">
          <span className="nebula-dot size-3" aria-hidden="true" /> Opening YouDoYou…
        </p>
      </main>
    );
  }
  if (access === "unavailable") return <AccessMessage reason="unavailable" />;
  if (access.status === "waiting" || access.status === "closed") {
    return <AccessMessage reason={access.status} />;
  }
  if (access.status === "guest") return (
    <main className="grid min-h-dvh place-items-center p-6">
      <section className="ydy-glass-bar max-w-md rounded-3xl p-9">
        <h1 className="font-display text-3xl font-bold">Private workspace</h1>
        <p className="mt-3 text-ink-2">Only the owner can open YouDoYou. Registration is closed.</p>
        <Link className="mt-5 inline-flex min-h-11 items-center font-semibold text-tone-info-ink underline" href={ownerSignInPath()} prefetch={false}>
          Owner sign-in
        </Link>
      </section>
    </main>
  );

  return (
    <>
      {(access.owner || !access.enabled) && (
        <div className="border-b border-hairline bg-surface-panel">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 px-4 text-sm sm:px-6">
            <p className="py-3 text-ink-2">
              {access.enabled ? (access.owner ? "Owner access" : "Preview access") : "AI is paused. You can still view your saved work."}
            </p>
            {access.owner && (
              <Link href="/owner" prefetch={false} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-tone-info-ink hover:underline">
                Owner dashboard <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
      {children}
    </>
  );
}

const messages = {
  waiting: {
    title: "You’re on the waitlist",
    body: "All 50 preview spots are taken. We’ve saved your place. Sign in with this same account to check for an opening.",
    icon: CircleCheck,
  },
  closed: {
    title: "The preview is closed",
    body: "Only the owner has access. Sign out to switch accounts.",
    icon: LockKeyhole,
  },
  unavailable: {
    title: "We couldn’t check your access",
    body: "Check your connection and try again. Your workspace stays closed until we can verify your access.",
    icon: Clock3,
  },
};

function AccessMessage({ reason }: { reason: keyof typeof messages }) {
  const [signOut, setSignOut] = useState<"idle" | "pending" | "failed">("idle");
  const { title, body, icon: Icon } = messages[reason];
  const pending = signOut === "pending";
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <section className="ydy-glass-bar w-full max-w-md rounded-3xl p-6 sm:p-9">
        <div className="mb-9 flex items-center gap-2.5 font-display text-lg font-bold">
          <span className="ydy-app-icon grid size-9 place-items-center rounded-xl text-sm text-white" aria-hidden="true">YDY</span>
          YouDoYou
        </div>
        <Icon size={32} className="mb-4 text-tone-info-ink" aria-hidden="true" />
        <h1 className="font-display text-2xl font-bold text-balance sm:text-3xl">{title}</h1>
        <p className="mt-3 leading-relaxed text-ink-2">{body}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" disabled={pending} onClick={() => window.location.reload()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
            <RefreshCw size={16} aria-hidden="true" />
            {reason === "unavailable" ? "Try again" : "Check again"}
          </button>
          {reason !== "unavailable" && (
            <button type="button" disabled={pending}
              onClick={() => {
                setSignOut("pending");
                void signOutPreview().catch(() => setSignOut("failed"));
              }}
              className="min-h-11 rounded-xl border border-hairline-strong px-4 py-2 text-sm font-semibold hover:bg-surface-hover">
              {pending ? "Signing out…" : "Sign out"}
            </button>
          )}
        </div>
        {signOut === "failed" && <p role="alert" className="mt-4 text-sm text-tone-warn-ink">We couldn’t confirm sign-out. Please try again.</p>}
      </section>
    </main>
  );
}
