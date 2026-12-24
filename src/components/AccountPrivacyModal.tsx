"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Download,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { StoredAiSettings } from "@/lib/storage";
import type { ByokProvider } from "@/lib/types";

export interface AuthUserInfo {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

interface AccountPrivacyModalProps {
  open: boolean;
  initialTab?: "privacy" | "ai";
  user: AuthUserInfo | null;
  settings: StoredAiSettings;
  quota: {
    hostedKeyAvailable: boolean;
    hostedProvider?: ByokProvider | null;
    ipRemaining: number;
    ipLimit: number;
    globalRemaining: number;
    unlimited?: boolean;
  } | null;
  onChangeSettings: (next: StoredAiSettings) => void;
  onSignInGoogle: () => void;
  onSignOut: () => Promise<void>;
  onExportAllData: () => void;
  onWipeData: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onRestartOnboarding: () => void;
  onClose: () => void;
}

export function AccountPrivacyModal({
  open,
  initialTab = "privacy",
  user,
  settings,
  quota,
  onChangeSettings,
  onSignInGoogle,
  onSignOut,
  onExportAllData,
  onWipeData,
  onDeleteAccount,
  onRestartOnboarding,
  onClose,
}: AccountPrivacyModalProps) {
  const [tab, setTab] = useState<"privacy" | "ai">(initialTab);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<"wipe" | "delete" | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
      <div className="modal-enter studio-card max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[24px] bg-white/95 shadow-[0_32px_84px_-20px_rgba(2,6,23,0.45)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#0F766E]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Account, Privacy & AI Engine
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmWipe(false);
              setConfirmDelete(false);
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean 2-tab macOS segmented glass switch */}
        <div className="border-b border-slate-100 px-6 py-3">
          <div className="ydy-segmented inline-flex gap-1 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setTab("privacy")}
              className={`rounded-[9px] px-3.5 py-1.5 text-xs font-semibold ${
                tab === "privacy"
                  ? "ydy-segmented-active"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              Privacy &amp; Data Control
            </button>
            <button
              type="button"
              onClick={() => setTab("ai")}
              className={`rounded-[9px] px-3.5 py-1.5 text-xs font-semibold ${
                tab === "ai"
                  ? "ydy-segmented-active"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              AI Engine &amp; BYOK
            </button>
          </div>
        </div>

        <div className="p-6">
          {tab === "privacy" && (
            <div className="space-y-5">
              {/* Signed-in identity card */}
              {user ? (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-3">
                    {user.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        className="h-10 w-10 rounded-full border border-slate-200"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                        {user.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {user.name}
                      </div>
                      <div className="text-xs text-slate-500">{user.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRestartOnboarding();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      title="Re-run onboarding wizard"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Wizard
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Exploring Interactive Demo
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Sign in with Google to save your Master CV &amp; YouDoYouCanvas privately across devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              {/* Hard Privacy Vow */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-xs text-teal-950">
                <div className="flex items-center gap-2 font-bold text-[#0F766E]">
                  <Lock className="h-4 w-4" />
                  Strong Privacy Architecture
                </div>
                <ul className="mt-2 space-y-1 leading-relaxed">
                  <li>
                    • <strong>Database Row-Level Security:</strong> Every table enforces{" "}
                    <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[11px]">
                      auth.uid() = user_id
                    </code>{" "}
                    inside Postgres.
                  </li>
                  <li>
                    • <strong>Zero file retention:</strong> Uploaded PDF & DOCX resumes are parsed strictly in memory and discarded immediately.
                  </li>
                  <li>
                    • <strong>Zero selling or training:</strong> Your resume, career board, and pipeline are never sold, shared with recruiters, or used to train models.
                  </li>
                  <li>
                    • <strong>Browser-only BYOK:</strong> Optional API keys live strictly in your browser and are never logged or stored server-side.
                  </li>
                </ul>
              </div>

              {/* Export + Wipe + Permanent Account Delete */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Export All My Data
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Download your Master Resume, YouDoYouCanvas, and entire Pipeline as portable JSON.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onExportAllData}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export JSON
                  </button>
                </div>

                {/* Wipe Data Only */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Wipe All Career Data
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Permanently erases your Master CV, YouDoYouCanvas, and job pipeline so you can start from a clean blank slate.
                      </div>
                    </div>
                    {!confirmWipe ? (
                      <button
                        type="button"
                        onClick={() => setConfirmWipe(true)}
                        className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#B45309] hover:bg-amber-50"
                      >
                        Wipe Data
                      </button>
                    ) : (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmWipe(false)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={async () => {
                            setBusyAction("wipe");
                            try {
                              await onWipeData();
                              setConfirmWipe(false);
                            } finally {
                              setBusyAction(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#B45309] px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                        >
                          {busyAction === "wipe" && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Confirm Wipe
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Permanent Account Deletion */}
                {user && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#BE123C]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Delete Account & All Data Permanently
                        </div>
                        <div className="mt-0.5 text-[11px] text-rose-900/80">
                          Hard-deletes all database records, deletes your YouDoYou auth account immediately, and signs you out. Cannot be undone.
                        </div>
                      </div>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#BE123C] hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Account
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={async () => {
                              setBusyAction("delete");
                              try {
                                await onDeleteAccount();
                                setConfirmDelete(false);
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#BE123C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                          >
                            {busyAction === "delete" && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Delete Forever
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "ai" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, mode: "free_hosted" })
                  }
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
                      ? quota.unlimited
                        ? `Unlimited runs active · Owner testing mode (${
                            quota.hostedProvider === "openrouter"
                              ? "OpenRouter"
                              : "Gemini"
                          })`
                        : `${quota.ipRemaining}/${quota.ipLimit} live runs left today (${
                            quota.hostedProvider === "openrouter"
                              ? "OpenRouter"
                              : "Gemini"
                          })`
                      : "Server free tier paused — use BYOK"}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, mode: "byok" })
                  }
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
                    Unlimited runs · OpenRouter, Anthropic, OpenAI, or Gemini
                  </div>
                </button>
              </div>

              {settings.mode === "byok" && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-800">
                      Provider
                    </label>
                    <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(
                        [
                          { id: "openrouter", label: "OpenRouter" },
                          { id: "anthropic", label: "Anthropic" },
                          { id: "openai", label: "OpenAI" },
                          { id: "gemini", label: "Gemini" },
                        ] as Array<{ id: ByokProvider; label: string }>
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            onChangeSettings({
                              ...settings,
                              provider: p.id,
                              model: "",
                            })
                          }
                          className={`rounded-lg border py-1.5 text-xs font-semibold ${
                            settings.provider === p.id
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-800">
                      API Key (stored strictly in this browser)
                    </label>
                    <input
                      type="password"
                      value={settings.apiKey}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          apiKey: e.target.value,
                        })
                      }
                      placeholder={
                        settings.provider === "openrouter"
                          ? "sk-or-v1-..."
                          : settings.provider === "anthropic"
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
                      Model {settings.provider === "openrouter" ? "(OpenRouter slug)" : "(optional override)"}
                    </label>
                    <input
                      type="text"
                      value={settings.model}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, model: e.target.value })
                      }
                      placeholder={
                        settings.provider === "openrouter"
                          ? "Default: google/gemini-4-neon"
                          : settings.provider === "anthropic"
                          ? "Default: claude-sonnet-4-20250514"
                          : settings.provider === "openai"
                          ? "Default: gpt-4.1-mini"
                          : "Default: gemini-2.5-flash"
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                    />
                    {settings.provider === "openrouter" && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[
                          { id: "google/gemini-4-neon", label: "Gemini 4 Neon" },
                          { id: "google/gemini-helium", label: "Gemini Helium" },
                          { id: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4" },
                          { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini" },
                          { id: "openrouter/auto", label: "Auto" },
                        ].map((preset) => {
                          const active =
                            (settings.model || "google/gemini-4-neon") === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                onChangeSettings({
                                  ...settings,
                                  model: preset.id,
                                })
                              }
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                active
                                  ? "bg-[#1D4ED8] text-white"
                                  : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Reasoning Effort A/B Toggle (applies to hosted OpenRouter and BYOK) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Reasoning Effort (Speed vs. Depth)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Controls OpenRouter / Gemini thinking budget on full evaluations and delta rescores. Default is{" "}
                      <strong>Low</strong> (~20–30s); try <strong>Minimal</strong> for fastest runs.
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: "minimal", label: "Minimal", sub: "Fastest" },
                      { id: "low", label: "Low", sub: "Default" },
                      { id: "medium", label: "Medium", sub: "Deep" },
                      { id: "high", label: "High", sub: "Max" },
                    ] as const
                  ).map((opt) => {
                    const active = (settings.reasoningEffort || "low") === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onChangeSettings({
                            ...settings,
                            reasoningEffort: opt.id,
                          })
                        }
                        className={`rounded-lg border px-2 py-2 text-center transition ${
                          active
                            ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-2xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.label}</div>
                        <div
                          className={`text-[10px] ${
                            active ? "text-blue-100" : "text-slate-400"
                          }`}
                        >
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
