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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-privacy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-5"
    >
      <div className="ydy-modal-shell modal-enter flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[20px]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-tone-pass-ink" />
            <h2
              id="account-privacy-modal-title"
              className="font-display truncate text-[15px] font-semibold text-ink-1"
            >
              Account, Privacy &amp; AI Engine
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close account modal"
            onClick={() => {
              setConfirmWipe(false);
              setConfirmDelete(false);
              onClose();
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-3 transition-colors hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean 2-tab macOS segmented glass switch */}
        <div className="shrink-0 border-b border-hairline px-5 py-3 sm:px-6">
          <div className="ydy-segmented inline-flex gap-1 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setTab("privacy")}
              className={`rounded-[9px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                tab === "privacy"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              Privacy &amp; Data Control
            </button>
            <button
              type="button"
              onClick={() => setTab("ai")}
              className={`rounded-[9px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                tab === "ai"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              AI Engine &amp; BYOK
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          {tab === "privacy" && (
            <div className="space-y-5">
              {/* Signed-in identity card */}
              {user ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-well p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    {user.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        className="h-10 w-10 shrink-0 rounded-full border border-hairline"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-tone-info-border bg-tone-info-bg text-xs font-bold text-tone-info-ink">
                        {user.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink-1">
                        {user.name}
                      </div>
                      <div className="truncate text-xs text-ink-2">
                        {user.email}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRestartOnboarding();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                      title="Re-run onboarding wizard"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-ink-2" />
                      Wizard
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                    >
                      <LogOut className="h-3.5 w-3.5 text-ink-2" />
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-tone-info-border bg-tone-info-bg p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-ink-1">
                      Exploring Interactive Demo
                    </div>
                    <p className="mt-0.5 text-xs text-ink-2">
                      Sign in with Google to save your Master CV &amp; YouDoYouCanvas privately across devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="ydy-tint-btn shrink-0 rounded-[10px] px-3.5 py-2 text-xs font-semibold"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              {/* Hard Privacy Vow */}
              <div className="rounded-xl border border-tone-pass-border bg-tone-pass-bg p-4 text-xs text-tone-pass-ink">
                <div className="flex items-center gap-2 font-semibold text-tone-pass-ink">
                  <Lock className="h-4 w-4 shrink-0" />
                  Strong Privacy Architecture
                </div>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-ink-2">
                  <li>
                    • <strong className="font-semibold text-ink-1">Database Row-Level Security:</strong> Every table enforces{" "}
                    <code className="rounded-md border border-hairline bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-tone-pass-ink">
                      auth.uid() = user_id
                    </code>{" "}
                    inside Postgres.
                  </li>
                  <li>
                    • <strong className="font-semibold text-ink-1">Zero file retention:</strong> Uploaded PDF &amp; DOCX resumes are parsed strictly in memory and discarded immediately.
                  </li>
                  <li>
                    • <strong className="font-semibold text-ink-1">Zero selling or training:</strong> Your resume, career board, and pipeline are never sold, shared with recruiters, or used to train models.
                  </li>
                  <li>
                    • <strong className="font-semibold text-ink-1">Browser-only BYOK:</strong> Optional API keys live strictly in your browser and are never logged or stored server-side.
                  </li>
                </ul>
              </div>

              {/* Export + Wipe + Permanent Account Delete */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-well p-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-ink-1">
                      Export All My Data
                    </div>
                    <div className="mt-0.5 text-[11px] text-ink-2">
                      Download your Master Resume, YouDoYouCanvas, and entire Pipeline as portable JSON.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onExportAllData}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                  >
                    <Download className="h-3.5 w-3.5 text-ink-2" />
                    Export JSON
                  </button>
                </div>

                {/* Wipe Data Only */}
                <div className="rounded-xl border border-tone-warn-border bg-tone-warn-bg p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-tone-warn-ink">
                        Wipe All Career Data
                      </div>
                      <div className="mt-0.5 text-[11px] text-ink-2">
                        Permanently erases your Master CV, YouDoYouCanvas, and job pipeline so you can start from a clean blank slate.
                      </div>
                    </div>
                    {!confirmWipe ? (
                      <button
                        type="button"
                        onClick={() => setConfirmWipe(true)}
                        className="shrink-0 rounded-[10px] border border-tone-warn-border bg-tone-warn-bg px-3 py-1.5 text-xs font-semibold text-tone-warn-ink transition-colors hover:bg-tone-warn-bg-hover"
                      >
                        Wipe Data
                      </button>
                    ) : (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmWipe(false)}
                          className="rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                          className="inline-flex items-center gap-1 rounded-[10px] bg-tone-warn-solid px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50"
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
                  <div className="rounded-xl border border-tone-stop-border bg-tone-stop-bg p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-tone-stop-ink">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Delete Account &amp; All Data Permanently
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-2">
                          Hard-deletes all database records, deletes your YouDoYou auth account immediately, and signs you out. Cannot be undone.
                        </div>
                      </div>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-tone-stop-border bg-tone-stop-bg px-3 py-1.5 text-xs font-semibold text-tone-stop-ink transition-colors hover:bg-tone-stop-bg-hover"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Account
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                            className="inline-flex items-center gap-1 rounded-[10px] bg-tone-stop-solid px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50"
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
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, mode: "free_hosted" })
                  }
                  className={`min-w-0 rounded-xl border p-3.5 text-left transition-colors ${
                    settings.mode !== "byok"
                      ? "border-tone-info-border bg-surface-selected"
                      : "border-hairline bg-surface-well hover:border-hairline-strong hover:bg-surface-hover"
                  }`}
                >
                  <div className="text-xs font-semibold text-ink-1">
                    Free Hosted Trial
                  </div>
                  <div className="mt-1 text-[11px] tabular-nums text-ink-2">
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
                  className={`min-w-0 rounded-xl border p-3.5 text-left transition-colors ${
                    settings.mode === "byok"
                      ? "border-tone-info-border bg-surface-selected"
                      : "border-hairline bg-surface-well hover:border-hairline-strong hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-1">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-tone-info-ink" />
                    Bring Your Own Key
                  </div>
                  <div className="mt-1 text-[11px] text-ink-2">
                    Unlimited runs · OpenRouter, Anthropic, OpenAI, or Gemini
                  </div>
                </button>
              </div>

              {settings.mode === "byok" && (
                <div className="space-y-3.5 rounded-xl border border-hairline bg-surface-well p-4">
                  <div>
                    <label className="block text-xs font-semibold text-ink-1">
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
                          className={`min-w-0 rounded-[10px] border py-1.5 text-xs font-semibold transition-colors ${
                            settings.provider === p.id
                              ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                              : "border-hairline bg-surface-input text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-ink-1">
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
                      className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 font-mono text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-ink-1">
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
                      className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 font-mono text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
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
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                                active
                                  ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                                  : "border-hairline bg-surface-input text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
              <div className="rounded-xl border border-hairline bg-surface-well p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-ink-1">
                      Reasoning Effort (Speed vs. Depth)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-ink-2">
                      Controls OpenRouter / Gemini thinking budget on full evaluations and delta rescores. Default is{" "}
                      <strong className="font-semibold text-ink-1">Low</strong> (~20–30s); try{" "}
                      <strong className="font-semibold text-ink-1">Minimal</strong> for fastest runs.
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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
                        className={`min-w-0 rounded-[10px] border px-2 py-2 text-center transition-colors ${
                          active
                            ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                            : "border-hairline bg-surface-input text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div
                          className={`text-[10px] ${
                            active ? "text-tone-info-ink/80" : "text-ink-3"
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
