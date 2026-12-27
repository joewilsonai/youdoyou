"use client";

import React, { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";

export type GlassMode = "obsidian" | "airy";
export type GlassTintId = "sapphire" | "amethyst" | "emerald" | "rose" | "amber";

export interface GlassTintPreset {
  id: GlassTintId;
  label: string;
  hex: string;
  rgb: string;
  rgb2: string;
}

export const GLASS_TINTS: GlassTintPreset[] = [
  {
    id: "sapphire",
    label: "Aurora Sapphire",
    hex: "#3B82F6",
    rgb: "59, 130, 246",
    rgb2: "34, 211, 238",
  },
  {
    id: "amethyst",
    label: "Amethyst",
    hex: "#8B5CF6",
    rgb: "139, 92, 246",
    rgb2: "56, 189, 248",
  },
  {
    id: "emerald",
    label: "Emerald",
    hex: "#10B981",
    rgb: "16, 185, 129",
    rgb2: "6, 182, 212",
  },
  {
    id: "rose",
    label: "Rose",
    hex: "#EC4899",
    rgb: "236, 72, 153",
    rgb2: "139, 92, 246",
  },
  {
    id: "amber",
    label: "Amber",
    hex: "#F59E0B",
    rgb: "245, 158, 11",
    rgb2: "244, 114, 182",
  },
];

const MODE_KEY = "youdoyou.glassMode.v2";
const TINT_KEY = "youdoyou.glassTint.v1";

function applyGlassToDocument(
  mode: GlassMode,
  tintId: GlassTintId,
  instant = false,
) {
  if (typeof document === "undefined") return;
  const preset = GLASS_TINTS.find((t) => t.id === tintId) ?? GLASS_TINTS[0];
  const root = document.documentElement;
  if (instant) {
    root.classList.add("ydy-theme-switching");
  }
  root.dataset.theme = mode;
  root.style.setProperty("--ydy-tint-rgb", preset.rgb);
  root.style.setProperty("--ydy-tint-2-rgb", preset.rgb2);
  root.style.setProperty("--ydy-tint-hex", preset.hex);
  if (instant) {
    void root.offsetHeight;
    requestAnimationFrame(() => {
      root.classList.remove("ydy-theme-switching");
    });
  }
}

interface GlassStudioControlProps {
  compact?: boolean;
}

export function GlassStudioControl({ compact = false }: GlassStudioControlProps) {
  const [mode, setMode] = useState<GlassMode>("obsidian");
  const [tint, setTint] = useState<GlassTintId>("sapphire");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const savedMode = window.localStorage.getItem(MODE_KEY);
      const savedTint = window.localStorage.getItem(TINT_KEY);
      const nextMode: GlassMode =
        savedMode === "airy" || savedMode === "obsidian"
          ? savedMode
          : "obsidian";
      const nextTint: GlassTintId = GLASS_TINTS.some((t) => t.id === savedTint)
        ? (savedTint as GlassTintId)
        : "sapphire";
      // Saved look is only known in the browser, so it is read once after the first render.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode(nextMode);
      setTint(nextTint);
      applyGlassToDocument(nextMode, nextTint, true);
    } catch {
      applyGlassToDocument("obsidian", "sapphire", true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selectMode = (next: GlassMode) => {
    setMode(next);
    applyGlassToDocument(next, tint, true);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const selectTint = (next: GlassTintId) => {
    setTint(next);
    applyGlassToDocument(mode, next, false);
    try {
      window.localStorage.setItem(TINT_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const activePreset = GLASS_TINTS.find((t) => t.id === tint) ?? GLASS_TINTS[0];

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Glass appearance and ambient tint"
        title="Appearance: Smoked Obsidian / Ultra-Airy & Ambient Tint"
        className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-hairline bg-surface-well text-xs font-semibold text-ink-1 hover:border-hairline-strong hover:bg-surface-hover ${
          compact ? "h-8 w-8" : "h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5"
        }`}
      >
        {mode === "obsidian" ? (
          <Moon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
        ) : (
          <Sun className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        )}
        {!compact && (
          <span
            className="hidden h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/25 sm:inline-block"
            style={{ backgroundColor: activePreset.hex }}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Glass Appearance Studio"
          className="ydy-popover absolute right-0 z-50 mt-2.5 w-64 rounded-[18px] p-3.5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-ink-2">
              Appearance
            </span>
            <span className="text-[11px] font-medium text-ink-3">
              {mode === "obsidian" ? "Smoked Obsidian" : "Ultra-Airy"}
            </span>
          </div>

          <div className="ydy-segmented mt-2 grid grid-cols-2 gap-1 rounded-xl p-1">
            <button
              type="button"
              onClick={() => selectMode("obsidian")}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] text-xs font-semibold ${
                mode === "obsidian"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              <Moon className="h-3.5 w-3.5 text-cyan-300" />
              Obsidian
            </button>
            <button
              type="button"
              onClick={() => selectMode("airy")}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] text-xs font-semibold ${
                mode === "airy"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              <Sun className="h-3.5 w-3.5 text-amber-500" />
              Airy
            </button>
          </div>

          <div className="mt-3.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-ink-2">
              Ambient Tint
            </span>
            <span className="text-[11px] font-medium text-ink-3">
              {activePreset.label}
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
            {GLASS_TINTS.map((item) => {
              const active = item.id === tint;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTint(item.id)}
                  aria-label={item.label}
                  title={item.label}
                  className={`h-7 w-7 rounded-full transition-transform ${
                    active
                      ? "scale-110 ring-2 ring-ink-1 ring-offset-2 ring-offset-surface-canvas"
                      : "opacity-80 hover:scale-105 hover:opacity-100"
                  }`}
                  style={{
                    background: `radial-gradient(circle at 30% 30%, rgba(255,255,255,0.55), ${item.hex} 60%)`,
                    boxShadow: active ? `0 0 14px ${item.hex}77` : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
