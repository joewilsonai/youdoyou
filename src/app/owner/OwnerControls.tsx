"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { setPreviewAI } from "@/lib/preview-client";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export function OwnerControls({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [state, setState] = useState<"idle" | "saving" | "unknown">("idle");

  useEffect(() => {
    // Discard a restored dashboard and reauthorize before showing it again.
    function onRestore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    const subscription = getSupabaseBrowserClient()?.auth.onAuthStateChange((event: string) => {
      if (event === "SIGNED_OUT") window.location.replace("/");
    });
    window.addEventListener("pageshow", onRestore);
    return () => {
      window.removeEventListener("pageshow", onRestore);
      subscription?.data.subscription.unsubscribe();
    };
  }, []);

  async function toggle() {
    setState("saving");
    try {
      setEnabled(await setPreviewAI(!enabled));
      setState("idle");
    } catch {
      // A request could have reached the server even if the response never returned.
      setState("unknown");
    }
  }

  return (
    <section aria-label="AI controls" className="ydy-glass-bar flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-lg font-bold">AI access</h2>
        <p className="mt-1 text-sm text-ink-2" role="status">
          {state === "unknown" ? "Status unknown. Refresh before making another change."
            : state === "saving" ? "Saving…"
            : enabled ? "New AI requests are allowed within limits." : "New AI requests are paused for everyone."}
        </p>
      </div>
      <div className="flex items-center gap-4">
        {state !== "unknown" && (
          <button type="button" role="switch" aria-checked={enabled}
            aria-label="Allow new AI requests" disabled={state === "saving"} onClick={toggle}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-1.5 text-sm font-semibold disabled:opacity-60">
            <span aria-hidden="true" className={enabled
              ? "flex h-7 w-12 items-center justify-end rounded-full bg-teal-600 px-1"
              : "flex h-7 w-12 items-center rounded-full bg-slate-500 px-1"}>
              <span className="size-5 rounded-full bg-white" />
            </span>
            {enabled ? "On" : "Off"}
          </button>
        )}
        <button type="button" disabled={state === "saving"} onClick={() => window.location.reload()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-hairline-strong px-4 text-sm font-semibold hover:bg-surface-hover">
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </div>
    </section>
  );
}
