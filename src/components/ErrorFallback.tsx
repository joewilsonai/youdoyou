"use client";

import { useEffect, useRef } from "react";
import { errorCode, sendFeedback } from "@/lib/feedback";

export type BoundaryProps = { error: unknown; retry: () => void };

// Root layout errors have no app stylesheet, fonts, or router context.
export function ErrorFallback({ error, retry, scope }: BoundaryProps & { scope: "PAGE" | "ROOT" }) {
  const code = errorCode(scope, error);
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (reported.current === code) return;
    reported.current = code;
    void sendFeedback({ kind: "error", code });
  }, [code]);

  return (
    <main style={{
      display: "grid", placeItems: "center", minHeight: "100dvh", boxSizing: "border-box",
      padding: "2rem 1.5rem", background: "var(--surface-canvas, #050914)",
      color: "var(--ink-1, #f1f5f9)", fontFamily: "system-ui, sans-serif",
    }}>
      <section aria-labelledby="error-title" style={{ width: "100%", maxWidth: "29rem" }}>
        <p style={{ fontWeight: 700, color: "var(--tone-info-ink, #93c5fd)" }}>YouDoYou</p>
        <h1 id="error-title" style={{ fontSize: "clamp(1.8rem, 5vw, 2.5rem)", lineHeight: 1.15, margin: "1rem 0", fontWeight: 750 }}>
          {scope === "PAGE" ? "This page couldn’t load." : "YouDoYou couldn’t start."}
        </h1>
        <p style={{ lineHeight: 1.6, color: "var(--ink-2, #a8b7cc)" }}>
          Try loading it again. If that doesn’t work, return home and reopen your saved work.
          You may lose unsaved changes.
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: "1.5rem", flexWrap: "wrap", margin: "1.5rem 0" }}>
          <button type="button" onClick={() => retry()} style={{
            border: 0, borderRadius: "0.75rem", background: "#1d4ed8", color: "white",
            font: "inherit", fontWeight: 650, padding: "0.8rem 1.3rem", cursor: "pointer",
          }}>
            Try again
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Recovery must work even if the router failed. */}
          <a href="/" style={{ textDecoration: "underline", textUnderlineOffset: 4, color: "inherit" }}>Return home</a>
        </div>
        <p style={{ fontSize: "0.875rem", lineHeight: 1.6, color: "var(--ink-2, #a8b7cc)" }}>
          Reference <code>{code}</code>
          <br />Error reports use this code and leave out your resume.
        </p>
      </section>
    </main>
  );
}
