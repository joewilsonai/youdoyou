"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Ban,
  BarChart3,
  Briefcase,
  Code2,
  Globe,
  GripHorizontal,
  Link2,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
  Wrench,
} from "lucide-react";
import {
  CARD_WIDTH,
  estimateCardHeight,
  findNonOverlappingSlot,
  type BrainDumpCard,
  type DumpTag,
} from "@/lib/board-sync";
import {
  DEFAULT_PROOF_TITLE,
  PULLING_PROOF_TITLE,
  titleAfterFailedPull,
} from "@/lib/proof-link";
import type { StoredAiSettings } from "@/lib/storage";

type FocusField = "title" | "metric" | "link" | "text";

interface GuidedStarter {
  id: string;
  chipLabel: string;
  tag: DumpTag;
  title: string;
  metricValue?: string;
  linkUrl?: string;
  focusField: FocusField;
  icon: React.ComponentType<{ className?: string }>;
  iconHoverClass: string;
}

const TAG_META: Record<
  DumpTag,
  { label: string; pill: string; accent: string; bg: string }
> = {
  role: {
    label: "Career Role",
    pill: "bg-surface-well text-ink-1 border-hairline-strong",
    accent: "border-t-ink-2",
    bg: "bg-surface-panel",
  },
  metric: {
    label: "Big Metric",
    pill: "bg-tone-pass-bg text-tone-pass-ink border-tone-pass-border",
    accent: "border-t-tone-pass-solid",
    bg: "bg-surface-panel",
  },
  win: {
    label: "New Win",
    pill: "bg-tone-info-bg text-tone-info-ink border-tone-info-border",
    accent: "border-t-tone-info-solid",
    bg: "bg-surface-panel",
  },
  project: {
    label: "Shipped Proof",
    pill: "bg-tone-info-bg text-tone-info-ink border-tone-info-border",
    accent: "border-t-tone-info-solid",
    bg: "bg-surface-panel",
  },
  leadership: {
    label: "Leadership",
    pill: "bg-surface-well text-ink-2 border-hairline",
    accent: "border-t-ink-3",
    bg: "bg-surface-panel",
  },
  skill: {
    label: "Verified Skill",
    pill: "bg-tone-pass-bg text-tone-pass-ink border-tone-pass-border",
    accent: "border-t-tone-pass-solid",
    bg: "bg-surface-panel",
  },
  dealbreaker: {
    label: "Dealbreaker",
    pill: "bg-tone-stop-bg text-tone-stop-ink border-tone-stop-border",
    accent: "border-t-tone-stop-solid",
    bg: "bg-tone-stop-bg",
  },
  raw: {
    label: "Quick Note",
    pill: "bg-tone-warn-bg text-tone-warn-ink border-tone-warn-border",
    accent: "border-t-tone-warn-solid",
    bg: "bg-tone-warn-bg",
  },
};

const GUIDED_STARTERS: GuidedStarter[] = [
  {
    id: "mess",
    chipLabel: "+ Mess I cleaned up",
    tag: "win",
    title: "Mess I cleaned up",
    focusField: "text",
    icon: Wrench,
    iconHoverClass: "group-hover:text-tone-info-ink",
  },
  {
    id: "metric",
    chipLabel: "+ Metric / Scale Win",
    tag: "metric",
    title: "Big Metric / Scale",
    metricValue: "",
    focusField: "metric",
    icon: BarChart3,
    iconHoverClass: "group-hover:text-tone-pass-ink",
  },
  {
    id: "proof",
    chipLabel: "+ GitHub / Proof Link",
    tag: "project",
    title: "Shipped Proof",
    linkUrl: "",
    focusField: "link",
    icon: Link2,
    iconHoverClass: "group-hover:text-tone-info-ink",
  },
  {
    id: "skill",
    chipLabel: "+ Skill I forgot to list",
    tag: "skill",
    title: "Verified Skill / Tool",
    focusField: "text",
    icon: Code2,
    iconHoverClass: "group-hover:text-tone-pass-ink",
  },
  {
    id: "dealbreaker",
    chipLabel: "+ Hard dealbreaker",
    tag: "dealbreaker",
    title: "Hard Dealbreaker",
    focusField: "text",
    icon: Ban,
    iconHoverClass: "group-hover:text-tone-stop-ink",
  },
];

function detectFirstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s)]+/i);
  return m ? m[0] : null;
}

function getCardTextareaPlaceholder(card: BrainDumpCard): string {
  switch (card.tag) {
    case "win":
      return "What was broken, what you did to fix it, and the concrete outcome...";
    case "metric":
      return "Context behind this metric — baseline, scope, and what you owned...";
    case "project":
      return "Paste a GitHub repo, case study, talk, or portfolio URL above and click Pull...";
    case "skill":
      return "Tool, framework, or domain skill + where you used it in production...";
    case "dealbreaker":
      return "e.g. Remote US only, $190k+ base, no 5-day on-site...";
    case "role":
      return "Key scope, shipped outcomes, and measurable bullets for this role...";
    case "leadership":
      return "Team size, coaching, cross-functional scope, or org-level impact...";
    default:
      return "Dump raw details, metrics, or paste any link...";
  }
}

function overlapsExistingCards(
  existing: BrainDumpCard[],
  candidate: { x: number; y: number; h: number }
): boolean {
  const pad = 14;
  return existing.some((c) => {
    const ox = c.x || 28;
    const oy = c.y || 52;
    const oh = estimateCardHeight(c);
    return !(
      candidate.x + CARD_WIDTH + pad <= ox ||
      ox + CARD_WIDTH + pad <= candidate.x ||
      candidate.y + candidate.h + pad <= oy ||
      oy + oh + pad <= candidate.y
    );
  });
}

function createEventCardMeta(): { id: string; createdAt: string } {
  const now = Date.now();
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    id: `dump-${now}-${suffix}`,
    createdAt: new Date(now).toISOString(),
  };
}

interface BrainDumpCanvasProps {
  cards: BrainDumpCard[];
  aiSettings: StoredAiSettings;
  onChangeCards: (next: BrainDumpCard[]) => void;
  onLaunchVoice: (focusPrompt?: string) => void;
  onNotify?: (kind: "ok" | "error", text: string) => void;
}

export function BrainDumpCanvas({
  cards,
  aiSettings,
  onChangeCards,
  onLaunchVoice,
  onNotify,
}: BrainDumpCanvasProps) {
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState<DumpTag>("win");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [fetchingCardId, setFetchingCardId] = useState<string | null>(null);
  // Links that failed: leaving the link box doesn't try them again, Pull does.
  const unreadableLinksRef = useRef(new Set<string>());
  const [recentlySpawnedId, setRecentlySpawnedId] = useState<string | null>(
    null
  );

  const boardRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef({ dx: 0, dy: 0 });
  const cardsRef = useRef(cards);
  const cardNodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pendingFocusRef = useRef<{
    id: string;
    field: FocusField;
    shouldFocus: boolean;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!recentlySpawnedId) return;
    const pending = pendingFocusRef.current;
    if (!pending || pending.id !== recentlySpawnedId) return;
    pendingFocusRef.current = null;

    const card = cardsRef.current.find((c) => c.id === recentlySpawnedId);
    if (!card) return;

    const frameId = window.requestAnimationFrame(() => {
      const desktopNode = cardNodeRefs.current.get(`desktop:${card.id}`);
      const mobileNode = cardNodeRefs.current.get(`mobile:${card.id}`);
      const isDesktopVisible =
        Boolean(desktopNode) && desktopNode?.offsetParent !== null;
      const activeNode = isDesktopVisible ? desktopNode : mobileNode;

      if (isDesktopVisible && boardRef.current) {
        const board = boardRef.current;
        const padX = 48;
        const padY = 64;
        const cardH = estimateCardHeight(card);

        let targetLeft = board.scrollLeft;
        if (card.x < board.scrollLeft + padX) {
          targetLeft = Math.max(0, card.x - padX);
        } else if (
          card.x + CARD_WIDTH + padX >
          board.scrollLeft + board.clientWidth
        ) {
          targetLeft = Math.max(
            0,
            card.x + CARD_WIDTH + padX - board.clientWidth
          );
        }

        let targetTop = board.scrollTop;
        if (card.y < board.scrollTop + padY) {
          targetTop = Math.max(0, card.y - padY);
        } else if (
          card.y + cardH + padY >
          board.scrollTop + board.clientHeight
        ) {
          targetTop = Math.max(
            0,
            card.y + cardH + padY - board.clientHeight
          );
        }

        if (targetLeft !== board.scrollLeft || targetTop !== board.scrollTop) {
          board.scrollTo({
            left: targetLeft,
            top: targetTop,
            behavior: "smooth",
          });
        }
      } else if (activeNode) {
        activeNode.scrollIntoView({ behavior: "smooth", block: "center" });
      }

      if (pending.shouldFocus && activeNode) {
        const fieldTarget = activeNode.querySelector<
          HTMLInputElement | HTMLTextAreaElement
        >(`[data-card-field="${pending.field}"]`);
        const fallbackTarget = activeNode.querySelector<
          HTMLInputElement | HTMLTextAreaElement
        >('[data-card-field="text"], [data-card-field="title"]');
        const focusEl = fieldTarget || fallbackTarget;
        if (focusEl) {
          focusEl.focus({ preventScroll: true });
          if (
            pending.field === "title" &&
            focusEl instanceof HTMLInputElement
          ) {
            focusEl.select();
          }
        }
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [recentlySpawnedId]);

  const registerCardNode = (key: string, el: HTMLElement | null) => {
    if (el) {
      cardNodeRefs.current.set(key, el);
    } else {
      cardNodeRefs.current.delete(key);
    }
  };

  const maxZ = cards.reduce((acc, c) => Math.max(acc, c.z || 1), 1);

  const pullAndOptimizeLink = async (cardId: string, rawUrl: string) => {
    const cleanUrl = rawUrl.trim();
    if (!cleanUrl) return;
    setFetchingCardId(cardId);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const useByok =
        aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
      if (useByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const res = await fetch("/api/fetch-proof", {
        method: "POST",
        headers,
        body: JSON.stringify({
          url: cleanUrl,
          mode: useByok ? "byok" : "free_hosted",
          provider: aiSettings.provider,
          model: aiSettings.model,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        url?: string;
        title?: string;
        summary?: string;
        metricHighlight?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Could not pull link details.");
      }

      onChangeCards(
        cardsRef.current.map((c) =>
          c.id === cardId
            ? {
                ...c,
                linkUrl: json.url || cleanUrl,
                title: json.title || c.title,
                metricValue: json.metricHighlight || c.metricValue,
                text: json.summary || c.text,
                source: "user_note",
                folded: false,
              }
            : c
        )
      );
      onNotify?.("ok", `Pulled & summarized proof from ${cleanUrl}`);
    } catch (err) {
      unreadableLinksRef.current.add(cleanUrl);
      onChangeCards(
        cardsRef.current.map((c) =>
          c.id === cardId ? { ...c, title: titleAfterFailedPull(c.title) } : c
        )
      );
      onNotify?.(
        "error",
        err instanceof Error ? err.message : "Could not fetch link."
      );
    } finally {
      setFetchingCardId(null);
    }
  };

  const spawnCard = (
    tag: DumpTag,
    text = "",
    options?: {
      coords?: { x: number; y: number };
      title?: string;
      metricValue?: string;
      linkUrl?: string;
      focusField?: FocusField;
      autoFocus?: boolean;
    }
  ) => {
    const detectedUrl = detectFirstUrl(text);
    const effectiveTag: DumpTag =
      detectedUrl && (tag === "win" || tag === "raw") ? "project" : tag;

    const preferredCol =
      effectiveTag === "role" ? 0 : effectiveTag === "metric" ? 1 : 2;

    const defaultTitle =
      effectiveTag === "metric"
        ? "Big Metric / Scale"
        : effectiveTag === "dealbreaker"
        ? "Hard Dealbreaker"
        : effectiveTag === "project"
        ? detectedUrl
          ? PULLING_PROOF_TITLE
          : DEFAULT_PROOF_TITLE
        : effectiveTag === "skill"
        ? "Verified Skill / Tool"
        : effectiveTag === "role"
        ? "Role / Experience"
        : effectiveTag === "win"
        ? "New Win"
        : "Live Career Note";

    const resolvedMetricValue =
      options?.metricValue !== undefined
        ? options.metricValue
        : effectiveTag === "metric"
        ? ""
        : undefined;

    const resolvedLinkUrl =
      options?.linkUrl !== undefined
        ? options.linkUrl
        : detectedUrl || (effectiveTag === "project" ? "" : undefined);

    const baseCard: Partial<BrainDumpCard> = {
      tag: effectiveTag,
      title: options?.title ?? defaultTitle,
      metricValue: resolvedMetricValue,
      linkUrl: resolvedLinkUrl,
      text,
    };

    let slot: { x: number; y: number };
    if (options?.coords) {
      const candidateX = Math.max(
        16,
        Math.round(options.coords.x - CARD_WIDTH / 2)
      );
      const candidateY = Math.max(52, Math.round(options.coords.y - 36));
      const candidateH = estimateCardHeight(baseCard);
      slot = overlapsExistingCards(cards, {
        x: candidateX,
        y: candidateY,
        h: candidateH,
      })
        ? findNonOverlappingSlot(cards, baseCard, preferredCol)
        : { x: candidateX, y: candidateY };
    } else {
      slot = findNonOverlappingSlot(cards, baseCard, preferredCol);
    }

    const { id, createdAt } = createEventCardMeta();
    const next: BrainDumpCard = {
      id,
      tag: effectiveTag,
      title: baseCard.title,
      metricValue: baseCard.metricValue,
      linkUrl: baseCard.linkUrl,
      text,
      x: slot.x,
      y: slot.y,
      z: maxZ + 1,
      createdAt,
      source: "user_note",
      folded: false,
    };

    const updated = [...cards, next];
    cardsRef.current = updated;
    onChangeCards(updated);

    const defaultFocusField: FocusField =
      effectiveTag === "metric"
        ? "metric"
        : effectiveTag === "project"
        ? "link"
        : effectiveTag === "role"
        ? "title"
        : "text";

    pendingFocusRef.current = {
      id,
      field: options?.focusField ?? defaultFocusField,
      shouldFocus: options?.autoFocus ?? true,
    };
    setRecentlySpawnedId(id);

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setRecentlySpawnedId((curr) => (curr === id ? null : curr));
    }, 2400);

    // Automatically pull & optimize proof if a URL was dropped in!
    if (detectedUrl) {
      void pullAndOptimizeLink(id, detectedUrl);
    }
  };

  const spawnFromStarter = (starter: GuidedStarter) => {
    spawnCard(starter.tag, "", {
      title: starter.title,
      metricValue: starter.metricValue,
      linkUrl: starter.linkUrl,
      focusField: starter.focusField,
      autoFocus: true,
    });
  };

  const addQuickCapture = () => {
    const clean = draft.trim();
    if (!clean) return;
    spawnCard(selectedTag, clean, { autoFocus: false });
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
    const nextY = Math.max(52, Math.round(pointerY - dragOffsetRef.current.dy));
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
    const target = e.target as HTMLElement | null;
    if (
      target !== boardRef.current &&
      target?.dataset.canvasSurface !== "true"
    ) {
      return;
    }
    if (!boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + boardRef.current.scrollLeft;
    const y = e.clientY - rect.top + boardRef.current.scrollTop;
    spawnCard("raw", "", { coords: { x, y }, autoFocus: true });
  };

  const renderSourceBadge = (card: BrainDumpCard) => {
    if (card.source === "master_sync") {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-hairline bg-surface-well px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-ink-3"
          title="Synced from your Master Resume"
        >
          Master
        </span>
      );
    }
    if (card.tag === "dealbreaker") {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-tone-stop-border bg-tone-stop-bg px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-tone-stop-ink"
          title="Active dealbreaker checked on every job score"
        >
          Boundary
        </span>
      );
    }
    if (card.folded) {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-tone-pass-ink"
          title="Folded into your Master Resume (edit anytime to re-fold)"
        >
          Folded ✓
        </span>
      );
    }
    return (
      <span
        className="whitespace-nowrap rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-tone-info-ink"
        title="Live note included in every job score — ready to fold into Master Resume"
      >
        Live Note
      </span>
    );
  };

  const renderCardBody = (card: BrainDumpCard) => {
    const isFetchingThis = fetchingCardId === card.id;
    const linkCandidate = card.linkUrl || detectFirstUrl(card.text);

    return (
      <div className="min-w-0 space-y-2 p-3">
        <input
          data-card-field="title"
          value={card.title || ""}
          onChange={(e) => updateCard(card.id, { title: e.target.value })}
          placeholder="Card title..."
          className="w-full min-w-0 border-0 bg-transparent p-0 font-display text-[13px] font-bold tracking-[-0.01em] text-ink-1 placeholder:text-ink-3 focus:outline-none"
        />

        {card.subtitle && (
          <div className="font-mono text-[10px] text-ink-3 tabular-nums">
            {card.subtitle}
          </div>
        )}

        {(card.tag === "metric" || card.metricValue !== undefined) && (
          <input
            data-card-field="metric"
            value={card.metricValue || ""}
            onChange={(e) =>
              updateCard(card.id, { metricValue: e.target.value })
            }
            placeholder="e.g. $2.4M ARR, -45% p99 latency, 12-person team"
            className="w-full min-w-0 rounded-[10px] border border-tone-pass-border bg-tone-pass-bg px-2.5 py-1.5 font-display text-sm font-extrabold text-tone-pass-ink tabular-nums placeholder:font-sans placeholder:text-[11px] placeholder:font-medium placeholder:text-ink-3 transition-colors focus:border-tone-pass-solid focus:bg-surface-input focus:outline-none focus:ring-2 focus:ring-tone-pass-bg"
          />
        )}

        {(card.tag === "project" || card.linkUrl !== undefined) && (
          <div className="flex min-w-0 items-center gap-1.5">
            <input
              data-card-field="link"
              value={card.linkUrl || ""}
              onChange={(e) => updateCard(card.id, { linkUrl: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && linkCandidate && !isFetchingThis) {
                  e.preventDefault();
                  void pullAndOptimizeLink(card.id, linkCandidate);
                }
              }}
              onBlur={(e) => {
                const val = e.target.value.trim();
                if (
                  val &&
                  !card.text.trim() &&
                  /^https?:\/\//i.test(val) &&
                  !unreadableLinksRef.current.has(val)
                ) {
                  void pullAndOptimizeLink(card.id, val);
                }
              }}
              placeholder="Paste GitHub / portfolio / talk URL..."
              className="w-full min-w-0 flex-1 rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1 font-mono text-[10px] text-tone-info-ink placeholder:font-sans placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
            />
            <button
              type="button"
              disabled={isFetchingThis || !linkCandidate}
              onClick={() =>
                linkCandidate &&
                void pullAndOptimizeLink(card.id, linkCandidate)
              }
              className="ydy-tint-btn inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 py-1 text-[10px] font-semibold disabled:opacity-40"
              title="Pull from URL & summarize proof"
            >
              {isFetchingThis ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Globe className="h-3 w-3 text-white/90" />
              )}
              Pull
            </button>
          </div>
        )}

        {card.tag !== "project" &&
          card.linkUrl === undefined &&
          linkCandidate && (
            <button
              type="button"
              disabled={isFetchingThis}
              onClick={() => void pullAndOptimizeLink(card.id, linkCandidate)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-tone-info-border bg-tone-info-bg px-2.5 py-1 text-[10.5px] font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover disabled:opacity-50"
            >
              {isFetchingThis ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              Pull &amp; summarize link
            </button>
          )}

        <textarea
          data-card-field="text"
          rows={card.tag === "role" ? 5 : 4}
          value={card.text}
          onChange={(e) => updateCard(card.id, { text: e.target.value })}
          placeholder={getCardTextareaPlaceholder(card)}
          className="w-full min-w-0 resize-none border-0 bg-transparent p-0 text-[11.5px] leading-[1.55] text-ink-2 placeholder:text-ink-3 transition-colors focus:text-ink-1 focus:outline-none"
        />
      </div>
    );
  };

  const boardHeight = Math.max(
    720,
    ...cards.map((c) => (c.y || 0) + estimateCardHeight(c) + 48)
  );
  const boardWidth = Math.max(
    1040,
    ...cards.map((c) => (c.x || 0) + CARD_WIDTH + 48)
  );

  return (
    <div className="min-w-0 space-y-3">
      {/* Smart macOS Spotlight Quick-Drop Bar + 1-Click Guided Capture Starters */}
      <div className="studio-card min-w-0 rounded-[18px] p-2.5 sm:p-3">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="Card category"
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value as DumpTag)}
            className="h-9 shrink-0 whitespace-nowrap rounded-[10px] border border-hairline bg-surface-input px-3 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
          >
            {(
              [
                "win",
                "project",
                "metric",
                "dealbreaker",
                "skill",
                "raw",
              ] as DumpTag[]
            ).map((t) => (
              <option key={t} value={t}>
                {TAG_META[t].label}
              </option>
            ))}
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
            placeholder="Pin any win, metric, or paste a GitHub/project URL (auto-fetches & summarizes proof!)..."
            className="h-9 min-w-0 w-full flex-1 rounded-[10px] border border-hairline bg-surface-input px-3.5 text-xs text-ink-1 placeholder:text-ink-3 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={addQuickCapture}
            className="ydy-tint-btn inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-4 text-xs font-semibold disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Pin to Canvas</span>
          </button>
        </div>

        {/* 1-Click Guided Capture Starters */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-hairline pt-2">
          <span className="mr-1 whitespace-nowrap text-[11px] font-medium text-ink-3">
            Quick add
          </span>
          {GUIDED_STARTERS.map((starter) => {
            const Icon = starter.icon;
            return (
              <button
                key={starter.id}
                type="button"
                onClick={() => spawnFromStarter(starter)}
                className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-hairline bg-surface-well px-3 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
              >
                <Icon
                  className={`h-3.5 w-3.5 text-ink-3 transition-colors ${starter.iconHoverClass}`}
                />
                <span>{starter.chipLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Full-Width Spatial Liquid Glass YouDoYouCanvas */}
      <div
        id="vault-canvas"
        className="ydy-canvas-surface relative flex min-w-0 scroll-mt-4 flex-col overflow-hidden rounded-[18px] border border-hairline shadow-[var(--glass-shadow)] md:flex-row"
      >
        {/* Detached Floating Liquid Glass Left Tool Dock */}
        <div className="z-10 flex shrink-0 flex-row items-center gap-1 overflow-x-auto p-2 md:w-[76px] md:flex-col md:py-3 md:pl-3 md:pr-0">
          <div className="ydy-canvas-dock flex flex-row items-center gap-1 rounded-[18px] p-1.5 md:flex-col md:py-2.5">
            <button
              type="button"
              onClick={() => spawnCard("raw", "", { autoFocus: true })}
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Quick Note"
            >
              <StickyNote className="h-4 w-4 text-tone-warn-ink" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("metric", "", {
                  title: "Big Metric / Scale",
                  metricValue: "",
                  focusField: "metric",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Big Metric"
            >
              <BarChart3 className="h-4 w-4 text-tone-pass-ink" />
              <span>Metric</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("project", "", {
                  title: "Shipped Proof",
                  linkUrl: "",
                  focusField: "link",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Shipped Proof / Auto-Fetch Link"
            >
              <Link2 className="h-4 w-4 text-tone-info-ink" />
              <span>Proof</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("role", "", {
                  title: "Role / Experience",
                  focusField: "title",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Career Role"
            >
              <Briefcase className="h-4 w-4 text-ink-1" />
              <span>Role</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("dealbreaker", "", {
                  title: "Hard Dealbreaker",
                  focusField: "text",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Dealbreaker"
            >
              <Ban className="h-4 w-4 text-tone-stop-ink" />
              <span>No-Go</span>
            </button>
            <div className="hidden h-px w-7 bg-hairline md:my-1.5 md:block" />
            <button
              type="button"
              onClick={() => onLaunchVoice()}
              className="ydy-tint-btn flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-[10px] font-semibold"
              title="Pull up Real-Talk Liz while viewing your canvas"
            >
              <Mic className="h-4 w-4 text-white" />
              <span>Liz</span>
            </button>
          </div>
        </div>

        {/* Dot-Grid Spatial Canvas */}
        <div
          ref={boardRef}
          onDoubleClick={handleDoubleClickBoard}
          className="relative min-w-0 flex-1 overflow-auto"
          style={{
            minHeight: "660px",
          }}
        >
          {cards.length === 0 ? (
            <div
              data-canvas-surface="true"
              className="flex min-h-[600px] min-w-0 flex-col items-center justify-center px-6 py-12 text-center"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-tone-info-border bg-tone-info-bg text-tone-info-ink">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-display text-lg font-bold tracking-tight text-ink-1">
                Your YouDoYouCanvas is a clean blank slate
              </h3>
              <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-ink-2">
                Pin a real win, scale metric, shipped link, or non-negotiable
                boundary below — everything here stays grounded in your actual
                work and feeds your job fit scores automatically.
              </p>

              <div className="mt-6 flex max-w-xl flex-wrap items-center justify-center gap-2">
                {GUIDED_STARTERS.map((starter) => {
                  const Icon = starter.icon;
                  return (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => spawnFromStarter(starter)}
                      className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-hairline bg-surface-panel px-3 py-2 text-xs font-medium text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                    >
                      <Icon
                        className={`h-3.5 w-3.5 text-ink-3 transition-colors ${starter.iconHoverClass}`}
                      />
                      <span>{starter.chipLabel}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 flex flex-col items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    onLaunchVoice(
                      "Help me surface 3 concrete wins, metrics, or shipped projects to pin onto my blank YouDoYouCanvas."
                    )
                  }
                  className="ydy-tint-btn inline-flex items-center gap-2 whitespace-nowrap rounded-[10px] px-4 py-2.5 text-xs font-semibold"
                >
                  <Mic className="h-3.5 w-3.5 text-white" />
                  Talk through wins with Real-Talk Liz
                </button>
                <p className="text-[11px] text-ink-3">
                  Or upload a resume above, drop any URL in the quick-drop bar,
                  or double-click anywhere on the grid.
                </p>
              </div>
            </div>
          ) : (
            <div
              data-canvas-surface="true"
              className="relative hidden md:block"
              style={{ width: `${boardWidth}px`, height: `${boardHeight}px` }}
            >
              <div className="pointer-events-none absolute top-4 left-[28px] flex items-center gap-2 whitespace-nowrap text-[11px] font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3" />
                <span>Career Roles · Synced from Master</span>
              </div>
              <div className="pointer-events-none absolute top-4 left-[352px] flex items-center gap-2 whitespace-nowrap text-[11px] font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tone-pass-solid" />
                <span>Verified Metrics</span>
              </div>
              <div className="pointer-events-none absolute top-4 left-[676px] flex items-center gap-2 whitespace-nowrap text-[11px] font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tone-info-solid" />
                <span>Proof Links &amp; Live Notes</span>
                <span className="font-normal opacity-65">· Double-click grid to add</span>
              </div>

              {cards.map((card) => {
                const meta = TAG_META[card.tag] || TAG_META.raw;
                const isDragging = draggingId === card.id;
                const isRecentlySpawned = recentlySpawnedId === card.id;

                return (
                  <article
                    key={card.id}
                    ref={(el) => registerCardNode(`desktop:${card.id}`, el)}
                    style={{
                      transform: `translate3d(${card.x || 28}px, ${
                        card.y || 52
                      }px, 0) ${isDragging ? "scale(1.02)" : "scale(1)"}`,
                      zIndex: isDragging ? 999 : card.z || 1,
                      width: `${CARD_WIDTH}px`,
                    }}
                    className={`ydy-canvas-tile absolute top-0 left-0 flex min-w-0 flex-col rounded-[18px] border-t-2 ${meta.accent} transition-[box-shadow,border-color] duration-200 ${
                      isDragging
                        ? "shadow-[var(--glass-shadow-hover)] ring-2 ring-tone-info-border"
                        : isRecentlySpawned
                        ? "ring-2 ring-tone-info-border"
                        : "hover:border-hairline-strong"
                    }`}
                  >
                    <div
                      onPointerDown={(e) => handleDragStart(e, card)}
                      onPointerMove={(e) => handleDragMove(e, card.id)}
                      onPointerUp={(e) => handleDragEnd(e, card.id)}
                      onPointerCancel={(e) => handleDragEnd(e, card.id)}
                      className="flex min-w-0 cursor-grab items-center justify-between gap-2 border-b border-hairline px-3 py-2 select-none active:cursor-grabbing"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                        <span
                          className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.pill}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {renderSourceBadge(card)}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => deleteCard(card.id)}
                          className="rounded-[10px] p-1 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                          title="Delete card"
                          aria-label="Delete card"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {renderCardBody(card)}
                  </article>
                );
              })}
            </div>
          )}

          {/* First-Class Mobile Stacked Fallback */}
          {cards.length > 0 && (
            <div className="grid min-w-0 gap-3 p-4 md:hidden">
              {cards.map((card) => {
                const meta = TAG_META[card.tag] || TAG_META.raw;
                const isRecentlySpawned = recentlySpawnedId === card.id;

                return (
                  <article
                    key={card.id}
                    ref={(el) => registerCardNode(`mobile:${card.id}`, el)}
                    className={`ydy-canvas-tile flex min-w-0 flex-col rounded-[18px] border-t-2 ${meta.accent} transition-[box-shadow,border-color] duration-200 ${
                      isRecentlySpawned ? "ring-2 ring-tone-info-border" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center justify-between gap-2 border-b border-hairline px-3 py-2">
                      <span
                        className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.pill}`}
                      >
                        {meta.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {renderSourceBadge(card)}
                        <button
                          type="button"
                          onClick={() => deleteCard(card.id)}
                          className="rounded-[10px] p-1 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                          title="Delete card"
                          aria-label="Delete card"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {renderCardBody(card)}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

