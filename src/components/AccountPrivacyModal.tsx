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
import { changeProvider } from "@/lib/ai-request-client";
import { defaultModel, PROVIDER_MODELS } from "@/lib/provider-models";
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
    remaining: number;
    dailyLimit: number;
    globalRemaining: number;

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
      onKeyDown={event => {
        if (event.key !== "Escape" || busyAction) return;
        event.stopPropagation();
        if (confirmDelete || confirmWipe) {
          setConfirmDelete(false);
          setConfirmWipe(false);
        } else onClose();
      }}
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
              Account settings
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
              aria-pressed={tab === "privacy"}
              onClick={() => setTab("privacy")}
              className={`rounded-[9px] px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                tab === "privacy"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              Your data
            </button>
            <button
              type="button"
              aria-pressed={tab === "ai"}
              onClick={() => { setConfirmDelete(false); setConfirmWipe(false); setTab("ai"); }}
              className={`rounded-[9px] px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                tab === "ai"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              AI settings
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
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-tone-info-border bg-tone-info-bg text-sm font-bold text-tone-info-ink">
                        {user.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink-1">
                        {user.name}
                      </div>
                      <div className="wrap-anywhere text-sm text-ink-2">
                        {user.email}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRestartOnboarding();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-2.5 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                      title="Add a résumé from a file or pasted text"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-ink-2" />
                      Add résumé
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-2.5 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                    >
                      <LogOut className="h-3.5 w-3.5 text-ink-2" />
                      Sign out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-tone-info-border bg-tone-info-bg p-4">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-sm font-semibold text-ink-1">
                      Sample account
                    </div>
                    <p className="mt-0.5 text-sm text-ink-2">
                      Sign in with Google to save your résumé, notes and jobs across devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="ydy-tint-btn shrink-0 rounded-[10px] px-3.5 py-2 text-sm font-semibold"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-tone-pass-border bg-tone-pass-bg p-4 text-sm text-tone-pass-ink">
                <div className="flex items-center gap-2 font-semibold text-ink-1">
                  <Lock className="h-4 w-4 shrink-0" />
                  How your data is used
                </div>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed text-ink-2">
                  <li>We extract résumé text in memory. When you sign in, your résumé, notes and jobs are saved to your account.</li>
                  <li>AI requests can include your résumé, contact details, job posts and notes. Hosted runs go through OpenRouter. Each provider sets its own retention and training policies.</li>
                  <li>Your optional API key is saved in this browser. When you use it, our server forwards it to the provider you select.</li>
                  <li>Résumé feedback is linked to your saved job. If a page fails, we count the error by code.</li>
                </ul>
              </div>

              {/* Export + Wipe + Permanent Account Delete */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-well p-3.5">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-sm font-semibold text-ink-1">
                      Keep a copy
                    </div>
                    <div className="mt-0.5 text-sm text-ink-2">
                      Download your résumé, notes and job history together in a JSON file.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onExportAllData}
                    className="inline-flex flex-wrap items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-elevated px-3 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                  >
                    <Download className="h-3.5 w-3.5 text-ink-2" />
                    Download my data
                  </button>
                </div>

                {/* Wipe Data Only */}
                <div className="rounded-xl border border-tone-warn-border bg-tone-warn-bg p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="text-sm font-semibold text-tone-warn-ink">
                        Start over
                      </div>
                      <div className="mt-0.5 text-sm text-ink-2">
                        {user ? "Delete your résumé, notes, jobs and résumé feedback. You keep your account and daily limits. This cannot be undone." : "Remove the sample work and your edits from this browser."}
                      </div>
                    </div>
                    {!confirmWipe ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => { setConfirmDelete(false); setConfirmWipe(true); }}
                        className="shrink-0 rounded-[10px] border border-tone-warn-border bg-tone-warn-bg px-3 py-1.5 text-sm font-semibold text-tone-warn-ink transition-colors hover:bg-tone-warn-bg-hover"
                      >
                        Clear saved work
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmWipe(false)}
                          className="rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-sm font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                          className="inline-flex items-center gap-1 rounded-[10px] bg-tone-warn-solid px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                        >
                          {busyAction === "wipe" && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Confirm clear
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Permanent Account Deletion */}
                {user && (
                  <div className="rounded-xl border border-tone-stop-border bg-tone-stop-bg p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-tone-stop-ink">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Leave YouDoYou
                        </div>
                        <div className="mt-0.5 text-sm text-ink-2">
                          Delete your YouDoYou account and saved work, then sign out. Your Google account stays open. This cannot be undone.
                        </div>
                      </div>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => { setConfirmWipe(false); setConfirmDelete(true); }}
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-[10px] border border-tone-stop-border bg-tone-stop-bg px-3 py-1.5 text-sm font-semibold text-tone-stop-ink transition-colors hover:bg-tone-stop-bg-hover"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete account
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-sm font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                            className="inline-flex items-center gap-1 rounded-[10px] bg-tone-stop-solid px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                          >
                            {busyAction === "delete" && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Delete permanently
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
                  aria-pressed={settings.mode === "free_hosted"}
                  onClick={() =>
                    onChangeSettings({ ...settings, mode: "free_hosted" })
                  }
                  className={`min-w-0 rounded-xl border p-3.5 text-left transition-colors ${
                    settings.mode !== "byok"
                      ? "border-tone-info-border bg-surface-selected"
                      : "border-hairline bg-surface-well hover:border-hairline-strong hover:bg-surface-hover"
                  }`}
                >
                  <div className="text-sm font-semibold text-ink-1">
                    Use free AI runs
                  </div>
                  <div className="mt-1 text-sm tabular-nums text-ink-2">
                    {!quota
                      ? "Run balance unavailable."
                      : !quota.hostedKeyAvailable
                        ? "Hosted AI is paused."
                        : !quota.globalRemaining
                          ? "The shared budget is used up for today."
                          : `${Math.min(quota.remaining, quota.globalRemaining)}/${quota.dailyLimit} hosted runs available today, subject to the shared budget. Resets at midnight Central.`}
                  </div>
                </button>

                <button
                  type="button"
                  aria-pressed={settings.mode === "byok"}
                  onClick={() =>
                    onChangeSettings({ ...settings, mode: "byok" })
                  }
                  className={`min-w-0 rounded-xl border p-3.5 text-left transition-colors ${
                    settings.mode === "byok"
                      ? "border-tone-info-border bg-surface-selected"
                      : "border-hairline bg-surface-well hover:border-hairline-strong hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-1">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-tone-info-ink" />
                    Use my own API key
                  </div>
                  <div className="mt-1 text-sm text-ink-2">
                    Up to 30 runs a day. Your provider may charge you.
                  </div>
                </button>
              </div>

              <p className="text-sm leading-relaxed text-ink-2">
                We count a run before it starts, even if it fails. Free runs count toward a shared daily budget.
                You can still use your own key when that runs out. All AI features stop if the owner pauses AI.
              </p>

              {settings.mode === "byok" && (
                <div className="space-y-3.5 rounded-xl border border-hairline bg-surface-well p-4">
                  <div>
                    <label className="block text-sm font-semibold text-ink-1">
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
                          aria-pressed={settings.provider === p.id}
                          onClick={() => onChangeSettings(changeProvider(settings, p.id))}
                          className={`min-w-0 rounded-[10px] border py-1.5 text-sm font-semibold transition-colors ${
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
                    <label htmlFor="byok-key" className="block text-sm font-semibold text-ink-1">
                      API key
                    </label>
                    <input
                      id="byok-key"
                      aria-describedby="byok-key-hint"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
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
                      className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 font-mono text-sm text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                    <p id="byok-key-hint" className="mt-1.5 text-sm leading-relaxed text-ink-2">
                      Your key is saved in this browser and sent through our server to your provider for each run.
                      Changing providers clears the saved key.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="byok-model" className="block text-sm font-semibold text-ink-1">
                      Choose a model or enter its ID
                    </label>
                    <input
                      id="byok-model"
                      type="text"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={settings.model}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, model: e.target.value })
                      }
                      placeholder={`Default: ${defaultModel(settings.provider)}`}
                      className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 font-mono text-sm text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {PROVIDER_MODELS[settings.provider].map((preset) => {
                        const active =
                          (settings.model.trim() || defaultModel(settings.provider)) === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              onChangeSettings({ ...settings, model: preset.id })
                            }
                            className={`rounded-full border px-2.5 py-0.5 text-sm font-semibold transition-colors ${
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
                  </div>
                </div>
              )}

              {settings.mode === "byok" && settings.provider === "openrouter" && (
                <div className="rounded-xl border border-hairline bg-surface-well p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink-1">
                        Reasoning effort
                      </div>
                      <p className="mt-0.5 text-sm leading-relaxed text-ink-2">
                        Used for job evaluations and rescoring with your OpenRouter key. Support varies by model.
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
                          aria-pressed={active}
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
                          <div className="text-sm font-semibold">{opt.label}</div>
                          <div
                            className={`text-sm ${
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
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
