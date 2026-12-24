"use client";

import React from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import type { StoredAiSettings } from "@/lib/storage";
import type { ByokProvider } from "@/lib/types";

interface SettingsModalProps {
  open: boolean;
  settings: StoredAiSettings;
  quota: {
    hostedKeyAvailable: boolean;
    ipRemaining: number;
    ipLimit: number;
    globalRemaining: number;
  } | null;
  onChange: (next: StoredAiSettings) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  settings,
  quota,
  onChange,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              AI Engine & Bring Your Own Key
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Instant Demo works free forever. For live custom resumes and jobs, use free daily hosted runs or paste your own key.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChange({ ...settings, mode: "free_hosted" })}
              className={`rounded-xl border p-3.5 text-left transition ${
                settings.mode !== "byok"
                  ? "border-[#1D4ED8] bg-blue-50/70"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="text-xs font-bold text-slate-900">
                Free Hosted Trial
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                {quota?.hostedKeyAvailable
                  ? `${quota.ipRemaining}/${quota.ipLimit} live runs left today (Gemini)`
                  : "Server free tier paused — use BYOK"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChange({ ...settings, mode: "byok" })}
              className={`rounded-xl border p-3.5 text-left transition ${
                settings.mode === "byok"
                  ? "border-[#1D4ED8] bg-blue-50/70"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <KeyRound className="h-3.5 w-3.5 text-[#1D4ED8]" />
                Bring Your Own Key
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                Unlimited runs · Anthropic, OpenAI, or Gemini
              </div>
            </button>
          </div>

          {settings.mode === "byok" && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <label className="text-xs font-semibold text-slate-800">
                  Provider
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(["anthropic", "openai", "gemini"] as ByokProvider[]).map(
                    (p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onChange({ ...settings, provider: p })}
                        className={`rounded-lg border py-1.5 text-xs font-semibold capitalize ${
                          settings.provider === p
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-800">
                  API Key (stored only in your browser)
                </label>
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) =>
                    onChange({ ...settings, apiKey: e.target.value })
                  }
                  placeholder={
                    settings.provider === "anthropic"
                      ? "sk-ant-..."
                      : settings.provider === "openai"
                      ? "sk-..."
                      : "AIza..."
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-800">
                  Optional Custom Model ID
                </label>
                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) =>
                    onChange({ ...settings, model: e.target.value })
                  }
                  placeholder={
                    settings.provider === "anthropic"
                      ? "Default: claude-sonnet-4-20250514"
                      : settings.provider === "openai"
                      ? "Default: gpt-4o-mini"
                      : "Default: gemini-2.5-flash"
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
            <span>
              <strong>Zero server storage:</strong> Your Master Resume, pipeline tracker, and optional API key stay inside your browser&apos;s local storage. BYOK keys are passed through per request and never logged or stored.
            </span>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
