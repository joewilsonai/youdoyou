"use client";

import React, { useRef, useState } from "react";
import {
  Ban,
  BarChart3,
  Briefcase,
  GripHorizontal,
  LayoutGrid,
  Link2,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
  Upload,
} from "lucide-react";
import type { BrainDumpCard, DumpTag } from "@/lib/board-sync";

const TAG_META: Record<
  DumpTag,
  { label: string; pill: string; accent: string; bg: string }
> = {
  role: {
    label: "Career Role",
    pill: "bg-slate-900 text-white border-slate-900",
    accent: "border-t-slate-900",
    bg: "bg-white",
  },
  metric: {
    label: "Big Metric",
    pill: "bg-teal-50 text-[#0F766E] border-teal-200",
    accent: "border-t-[#0F766E]",
    bg: "bg-white",
  },
  win: {
    label: "New Win",
    pill: "bg-blue-50 text-[#1D4ED8] border-blue-200",
    accent: "border-t-[#1D4ED8]",
    bg: "bg-white",
  },
  project: {
    label: "Shipped Proof",
    pill: "bg-indigo-50 text-indigo-700 border-indigo-200",
    accent: "border-t-indigo-600",
    bg: "bg-white",
  },
  leadership: {
    label: "Leadership",
    pill: "bg-slate-100 text-slate-800 border-slate-300",
    accent: "border-t-slate-700",
    bg: "bg-white",
  },
  skill: {
    label: "Tool / Stack",
    pill: "bg-sky-50 text-sky-800 border-sky-200",
    accent: "border-t-sky-600",
    bg: "bg-white",
  },
  dealbreaker: {
    label: "Dealbreaker",
    pill: "bg-rose-50 text-[#BE123C] border-rose-200",
    accent: "border-t-[#BE123C]",
    bg: "bg-rose-50/45",
  },
  raw: {
    label: "Quick Note",
    pill: "bg-amber-50 text-[#B45309] border-amber-200",
    accent: "border-t-amber-500",
    bg: "bg-amber-50/40",
  },
};

interface BrainDumpCanvasProps {
  cards: BrainDumpCard[];
  onChangeCards: (next: BrainDumpCard[]) => void;
  onSyncBoardToMaster: () => Promise<void>;
  onOpenImportResumes: () => void;
  onLaunchVoice: () => void;
  isSyncing: boolean;
}

export function BrainDumpCanvas({
  cards,
  onChangeCards,
  onSyncBoardToMaster,
  onOpenImportResumes,
  onLaunchVoice,
  isSyncing,
}: BrainDumpCanvasProps) {
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState<DumpTag>("win");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef({ dx: 0, dy: 0 });

  const maxZ = cards.reduce((acc, c) => Math.max(acc, c.z || 1), 1);

  const spawnCard = (
    tag: DumpTag,
    text = "",
    coords?: { x: number; y: number }
  ) => {
    const customCount = cards.filter((c) => c.source !== "master_sync").length;
    const defaultX = 660;
    const defaultY = 240 + (customCount % 4) * 190;

    const next: BrainDumpCard = {
      id: `dump-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tag,
      title:
        tag === "metric"
          ? "Measurable Win"
          : tag === "dealbreaker"
          ? "Boundary / Dealbreaker"
          : tag === "project"
          ? "Shipped Proof"
          : tag === "role"
          ? "Role / Experience"
          : "Live Career Note",
      metricValue: tag === "metric" ? "e.g. -42% latency" : undefined,
      linkUrl: tag === "project" ? "" : undefined,
      text,
      x: coords ? Math.max(16, coords.x - 140) : defaultX,
      y: coords ? Math.max(16, coords.y - 36) : defaultY,
      z: maxZ + 1,
      createdAt: new Date().toISOString(),
      source: "user_note",
      folded: false,
    };
    onChangeCards([...cards, next]);
  };

  const addQuickCapture = () => {
    const clean = draft.trim();
    if (!clean) return;
    spawnCard(selectedTag, clean);
    setDraft("");
  };

  const updateCard = (id: string, patch: Partial<BrainDumpCard>) => {
    onChangeCards(
      cards.map((c) =>
        c.id === id
          ? {
              ...c,
              ...patch,
              source: c.source === "master_sync" ? "user_note" : c.source,
              folded: false,
            }
          : c
      )
    );
  };

  const deleteCard = (id: string) => {
    onChangeCards(cards.filter((c) => c.id !== id));
  };

  const tidyBoard = () => {
    const roles = cards.filter((c) => c.tag === "role");
    const metrics = cards.filter((c) => c.tag === "metric");
    const rest = cards.filter((c) => c.tag !== "role" && c.tag !== "metric");

    const arranged: BrainDumpCard[] = [
      ...roles.map((c, i) => ({ ...c, x: 28, y: 54 + i * 244, z: i + 1 })),
      ...metrics.map((c, i) => ({
        ...c,
        x: 344,
        y: 54 + i * 214,
        z: roles.length + i + 1,
      })),
      ...rest.map((c, i) => ({
        ...c,
        x: 660,
        y: 54 + i * 222,
        z: roles.length + metrics.length + i + 1,
      })),
    ];
    onChangeCards(arranged);
  };

  const handleDragStart = (
    e: React.PointerEvent<HTMLDivElement>,
    card: BrainDumpCard
  ) => {
    if (!boardRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = boardRef.current.getBoundingClientRect();
    const pointerX = e.clientX - rect.left + boardRef.current.scrollLeft;
    const pointerY = e.clientY - rect.top + boardRef.current.scrollTop;
    dragOffsetRef.current = {
      dx: pointerX - (card.x || 0),
      dy: pointerY - (card.y || 0),
    };
    setDraggingId(card.id);
    if ((card.z || 1) < maxZ) {
      onChangeCards(
        cards.map((c) => (c.id === card.id ? { ...c, z: maxZ + 1 } : c))
      );
    }
  };

  const handleDragMove = (
    e: React.PointerEvent<HTMLDivElement>,
    cardId: string
  ) => {
    if (draggingId !== cardId || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const pointerX = e.clientX - rect.left + boardRef.current.scrollLeft;
    const pointerY = e.clientY - rect.top + boardRef.current.scrollTop;
    const nextX = Math.max(12, Math.round(pointerX - dragOffsetRef.current.dx));
    const nextY = Math.max(12, Math.round(pointerY - dragOffsetRef.current.dy));
    onChangeCards(
      cards.map((c) => (c.id === cardId ? { ...c, x: nextX, y: nextY } : c))
    );
  };

  const handleDragEnd = (
    e: React.PointerEvent<HTMLDivElement>,
    cardId: string
  ) => {
    if (draggingId === cardId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // already released
      }
      setDraggingId(null);
    }
  };

  const handleDoubleClickBoard = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + boardRef.current.scrollLeft;
    const y = e.clientY - rect.top + boardRef.current.scrollTop;
    spawnCard("raw", "", { x, y });
  };

  const liveUserAdditions = cards.filter((c) => c.source !== "master_sync").length;
  const boardHeight = Math.max(660, ...cards.map((c) => (c.y || 0) + 270));

  return (
    <div className="space-y-4">
      {/* Unified Quick Capture & Bidirectional Sync Bar */}
      <section className="studio-card rounded-2xl p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">
                Milanote Career Board
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                Auto-included in every job score ({liveUserAdditions} live note
                {liveUserAdditions === 1 ? "" : "s"})
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Dump your old resumes in once—we map your whole career onto this board AND keep your{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">
                cv.md
              </code>{" "}
              updated. Keep pinning wins as you work without ever touching your Master Resume file again.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenImportResumes}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
              Dump Resume(s) In
            </button>
            <button
              type="button"
              onClick={tidyBoard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Auto-Tidy
            </button>
            <button
              type="button"
              disabled={isSyncing || cards.length === 0}
              onClick={() => void onSyncBoardToMaster()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
            >
              {isSyncing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Syncing Board → cv.md...
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Sync Board → cv.md
                </>
              )}
            </button>
          </div>
        </div>

        {/* Fast single-box capture */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <select
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value as DumpTag)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
          >
            {(["win", "metric", "project", "dealbreaker", "skill", "raw"] as DumpTag[]).map(
              (t) => (
                <option key={t} value={t}>
                  {TAG_META[t].label}
                </option>
              )
            )}
          </select>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addQuickCapture();
              }
            }}
            placeholder="Shipped something today or remembered a metric? Type it and press Enter—used automatically on your next job evaluation..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={addQuickCapture}
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Pin Card
          </button>
        </div>
      </section>

      {/* Spatial Milanote Studio Board */}
      <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_16px_44px_-22px_rgba(15,23,42,0.18)] md:flex-row">
        {/* Left vertical Milanote tool dock */}
        <div className="flex shrink-0 flex-row items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/90 p-2.5 md:w-[76px] md:flex-col md:border-r md:border-b-0 md:py-4">
          <button
            type="button"
            onClick={() => spawnCard("raw", "")}
            className="flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
            title="Pin Quick Note"
          >
            <StickyNote className="h-4 w-4 text-amber-600" />
            <span>Note</span>
          </button>
          <button
            type="button"
            onClick={() => spawnCard("metric", "")}
            className="flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
            title="Pin Big Metric"
          >
            <BarChart3 className="h-4 w-4 text-[#0F766E]" />
            <span>Metric</span>
          </button>
          <button
            type="button"
            onClick={() => spawnCard("project", "")}
            className="flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
            title="Pin Shipped Proof / Link"
          >
            <Link2 className="h-4 w-4 text-[#1D4ED8]" />
            <span>Proof</span>
          </button>
          <button
            type="button"
            onClick={() => spawnCard("role", "")}
            className="flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
            title="Pin Career Role"
          >
            <Briefcase className="h-4 w-4 text-slate-800" />
            <span>Role</span>
          </button>
          <button
            type="button"
            onClick={() => spawnCard("dealbreaker", "")}
            className="flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
            title="Pin Dealbreaker"
          >
            <Ban className="h-4 w-4 text-[#BE123C]" />
            <span>No-Go</span>
          </button>
          <div className="hidden h-px w-8 bg-slate-200 md:my-2 md:block" />
          <button
            type="button"
            onClick={onLaunchVoice}
            className="flex flex-col items-center gap-1 rounded-xl bg-[#050816] p-2 text-[10px] font-semibold text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.22)] hover:bg-slate-900"
            title="Talk wins onto the board with Gemini Live Voice Nebula"
          >
            <Mic className="h-4 w-4 text-cyan-400" />
            <span>Nebula</span>
          </button>
        </div>

        {/* Dot-Grid Spatial Canvas */}
        <div
          ref={boardRef}
          onDoubleClick={handleDoubleClickBoard}
          className="relative flex-1 overflow-auto"
          style={{
            minHeight: "640px",
            backgroundColor: "#F6F8FC",
            backgroundImage:
              "radial-gradient(circle, rgba(148,163,184,0.45) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
        >
          {/* Desktop Free-Form Spatial Layer */}
          <div
            className="relative hidden md:block"
            style={{ minWidth: "980px", height: `${boardHeight}px` }}
          >
            {/* Subtle spatial lane labels etched on canvas */}
            <div className="pointer-events-none absolute top-4 left-7 flex items-center gap-2 text-[11px] font-bold text-slate-400">
              <span>Career Roles (from Master CV)</span>
            </div>
            <div className="pointer-events-none absolute top-4 left-[344px] flex items-center gap-2 text-[11px] font-bold text-slate-400">
              <span>Verified Metrics</span>
            </div>
            <div className="pointer-events-none absolute top-4 left-[660px] flex items-center gap-2 text-[11px] font-bold text-slate-400">
              <span>Proof & Live Notes (Double-click anywhere to drop)</span>
            </div>

            {cards.map((card) => {
              const meta = TAG_META[card.tag] || TAG_META.raw;
              const isDragging = draggingId === card.id;
              return (
                <article
                  key={card.id}
                  style={{
                    transform: `translate3d(${card.x || 24}px, ${
                      card.y || 52
                    }px, 0) ${isDragging ? "scale(1.025)" : "scale(1)"}`,
                    zIndex: isDragging ? 999 : card.z || 1,
                    width: "294px",
                  }}
                  className={`absolute top-0 left-0 flex flex-col rounded-xl border border-slate-200/90 border-t-4 ${meta.accent} ${meta.bg} transition-shadow ${
                    isDragging
                      ? "shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] ring-2 ring-[#1D4ED8]/35"
                      : "shadow-[0_4px_14px_-4px_rgba(15,23,42,0.08)] hover:shadow-[0_12px_28px_-8px_rgba(15,23,42,0.14)]"
                  }`}
                >
                  {/* Drag Handle */}
                  <div
                    onPointerDown={(e) => handleDragStart(e, card)}
                    onPointerMove={(e) => handleDragMove(e, card.id)}
                    onPointerUp={(e) => handleDragEnd(e, card.id)}
                    onPointerCancel={(e) => handleDragEnd(e, card.id)}
                    className="flex cursor-grab items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 select-none active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-1.5">
                      <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.pill}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {card.source === "master_sync" ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-500">
                          Synced CV
                        </span>
                      ) : (
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#0F766E]">
                          Live
                        </span>
                      )}
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => deleteCard(card.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete card"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="space-y-2 p-3">
                    <input
                      value={card.title || ""}
                      onChange={(e) =>
                        updateCard(card.id, { title: e.target.value })
                      }
                      placeholder="Card title..."
                      className="w-full border-0 bg-transparent p-0 text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />

                    {card.subtitle && (
                      <div className="font-mono text-[10px] text-slate-500">
                        {card.subtitle}
                      </div>
                    )}

                    {(card.tag === "metric" || card.metricValue) && (
                      <input
                        value={card.metricValue || ""}
                        onChange={(e) =>
                          updateCard(card.id, { metricValue: e.target.value })
                        }
                        placeholder="e.g. $2.4M saved / -61% latency"
                        className="w-full rounded-lg border border-teal-200 bg-teal-50/75 px-2.5 py-1 font-display text-sm font-extrabold text-[#0F766E] tabular-nums focus:outline-none"
                      />
                    )}

                    {card.tag === "project" && (
                      <input
                        value={card.linkUrl || ""}
                        onChange={(e) =>
                          updateCard(card.id, { linkUrl: e.target.value })
                        }
                        placeholder="https://github.com/..."
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-[#1D4ED8] focus:outline-none"
                      />
                    )}

                    <textarea
                      rows={card.tag === "role" ? 5 : 4}
                      value={card.text}
                      onChange={(e) =>
                        updateCard(card.id, { text: e.target.value })
                      }
                      placeholder="Dump raw details, metrics, or stories here..."
                      className="w-full resize-none border-0 bg-transparent p-0 text-[11.5px] leading-relaxed text-slate-700 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                </article>
              );
            })}
          </div>

          {/* Mobile Responsive Stacked View */}
          <div className="grid gap-3 p-4 md:hidden">
            {cards.map((card) => {
              const meta = TAG_META[card.tag] || TAG_META.raw;
              return (
                <article
                  key={card.id}
                  className={`rounded-xl border border-slate-200 border-t-4 ${meta.accent} ${meta.bg} p-3.5 shadow-2xs`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.pill}`}
                    >
                      {meta.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteCard(card.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    value={card.title || ""}
                    onChange={(e) =>
                      updateCard(card.id, { title: e.target.value })
                    }
                    className="mt-2 w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={card.text}
                    onChange={(e) =>
                      updateCard(card.id, { text: e.target.value })
                    }
                    className="mt-1 w-full resize-none bg-transparent text-xs leading-relaxed text-slate-700 focus:outline-none"
                  />
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
