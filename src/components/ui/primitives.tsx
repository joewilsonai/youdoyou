"use client";

import React from "react";
import { X } from "lucide-react";

/* ============================================================================
   YouDoYou Shared UI Primitives
   Single source of truth for geometry, radius ladder, tones & AA legibility
   across Smoked Obsidian (default) and Ultra-Airy Daylight.
   ============================================================================ */

export type Tone = "neutral" | "info" | "pass" | "warn" | "stop";

const TONE_PILL_CLASSES: Record<Tone, string> = {
  neutral: "border-hairline bg-surface-well text-ink-2",
  info: "border-tone-info-border bg-tone-info-bg text-tone-info-ink",
  pass: "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink",
  warn: "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink",
  stop: "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink",
};

export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "panel" | "well" | "elevated" | "chrome";
  interactive?: boolean;
}

export function Surface({
  variant = "panel",
  interactive = false,
  className = "",
  children,
  ...rest
}: SurfaceProps) {
  const base =
    variant === "chrome"
      ? "ydy-glass-bar rounded-[18px]"
      : variant === "elevated"
        ? "rounded-[18px] border border-hairline-strong bg-surface-elevated"
        : variant === "well"
          ? "rounded-xl border border-hairline bg-surface-well"
          : "studio-card rounded-[18px]";
  const hover = interactive ? "studio-card-interactive" : "";
  return (
    <div className={`${base} ${hover} min-w-0 ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

export interface PillProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
}

export function Pill({
  tone = "neutral",
  className = "",
  children,
  ...rest
}: PillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight whitespace-nowrap ${TONE_PILL_CLASSES[tone]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "tone-pass" | "tone-warn" | "tone-stop";
  size?: "xs" | "sm" | "md";
}

const BUTTON_VARIANTS: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary: "ydy-tint-btn font-semibold",
  secondary:
    "border border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover font-semibold",
  ghost:
    "border border-transparent bg-transparent text-ink-2 hover:bg-surface-hover hover:text-ink-1 font-medium",
  "tone-pass":
    "border border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink hover:bg-tone-pass-bg-hover font-semibold",
  "tone-warn":
    "border border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover font-semibold",
  "tone-stop":
    "border border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink hover:bg-tone-stop-bg-hover font-semibold",
};

const BUTTON_SIZES: Record<NonNullable<ButtonProps["size"]>, string> = {
  xs: "h-7 rounded-[8px] px-2.5 text-[11px] gap-1",
  sm: "h-8 rounded-[10px] px-3 text-xs gap-1.5",
  md: "h-9 rounded-[10px] px-4 text-xs gap-2",
};

export function Button({
  variant = "secondary",
  size = "sm",
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tone-info-border disabled:pointer-events-none disabled:opacity-50 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  badge?: React.ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`ydy-segmented inline-flex items-center gap-1 rounded-xl p-1 ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] px-3 py-1.5 text-xs font-semibold ${
              active
                ? "ydy-segmented-active"
                : "text-ink-2 hover:text-ink-1"
            }`}
          >
            {opt.label}
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
  className = "",
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${className}`.trim()}
    >
      <div className="min-w-0">
        <h3 className="font-display text-[15px] font-semibold text-ink-1">
          {title}
        </h3>
        {subtitle && (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerRight?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function ModalShell({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerRight,
  maxWidthClass = "max-w-2xl",
  children,
  footer,
}: ModalShellProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`modal-enter ydy-modal-shell flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[20px] ${maxWidthClass}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <div className="shrink-0">{icon}</div>}
            <div className="min-w-0">
              <h2 className="font-display truncate text-[15px] font-semibold text-ink-1">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-transparent text-ink-3 hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {children}
        </div>

        {footer && (
          <div className="border-t border-hairline px-5 py-3.5 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Input({
  className = "",
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg disabled:opacity-50 ${className}`.trim()}
      {...rest}
    />
  );
}

export function Textarea({
  className = "",
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg disabled:opacity-50 ${className}`.trim()}
      {...rest}
    />
  );
}

export function Select({
  className = "",
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`rounded-[10px] border border-hairline bg-surface-input px-2.5 py-2 text-xs text-ink-1 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg disabled:opacity-50 ${className}`.trim()}
      {...rest}
    >
      {children}
    </select>
  );
}
