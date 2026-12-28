"use client";

import { requestAi } from "@/lib/ai-request-client";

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
  isVoiceTranscriptCard,
  type BrainDumpCard,
  type DumpTag,
} from "@/lib/board-sync";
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
    label: "Job",
    pill: "bg-surface-well text-ink-1 border-hairline-strong",
    accent: "border-t-ink-2",
    bg: "bg-surface-panel",
  },
  metric: {
    label: "Result",
    pill: "bg-tone-pass-bg text-tone-pass-ink border-tone-pass-border",
    accent: "border-t-tone-pass-solid",
    bg: "bg-surface-panel",
  },
  win: {
    label: "Win",
    pill: "bg-tone-info-bg text-tone-info-ink border-tone-info-border",
    accent: "border-t-tone-info-solid",
    bg: "bg-surface-panel",
  },
  project: {
    label: "Project",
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
    label: "Skill",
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
    label: "Note",
    pill: "bg-tone-warn-bg text-tone-warn-ink border-tone-warn-border",
    accent: "border-t-tone-warn-solid",
    bg: "bg-tone-warn-bg",
  },
};

const GUIDED_STARTERS: GuidedStarter[] = [
  {
    id: "mess",
    chipLabel: "+ A problem I solved",
    tag: "win",
    title: "A problem I solved",
    focusField: "text",
    icon: Wrench,
    iconHoverClass: "group-hover:text-tone-info-ink",
  },
  {
    id: "metric",
    chipLabel: "+ A result I can measure",
    tag: "metric",
    title: "Result in numbers",
    metricValue: "",
    focusField: "metric",
    icon: BarChart3,
    iconHoverClass: "group-hover:text-tone-pass-ink",
  },
  {
    id: "proof",
    chipLabel: "+ Project link",
    tag: "project",
    title: "Project",
    linkUrl: "",
    focusField: "link",
    icon: Link2,
    iconHoverClass: "group-hover:text-tone-info-ink",
  },
  {
    id: "skill",
    chipLabel: "+ A skill I forgot",
    tag: "skill",
    title: "Skill or tool",
    focusField: "text",
    icon: Code2,
    iconHoverClass: "group-hover:text-tone-pass-ink",
  },
  {
    id: "dealbreaker",
    chipLabel: "+ What I need in a job",
    tag: "dealbreaker",
    title: "Job requirement",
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
      return "What did you fix? What changed afterward?";
    case "metric":
      return "What was the starting point? What did you change?";
    case "project":
      return "What did you contribute? Add a public link above if you have one.";
    case "skill":
      return "What skill did you use, and where?";
    case "dealbreaker":
      return "For example, a weekday shift or a minimum salary";
    case "role":
      return "What were you responsible for? What did you achieve?";
    case "leadership":
      return "Who did you lead or train? What changed for the team?";
    default:
      return "What do you want to remember?";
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
  onNotify?: (kind: "ok" | "error", text: string) => void;
}

export function BrainDumpCanvas({
  cards,
  aiSettings,
  onChangeCards,
  onNotify,
}: BrainDumpCanvasProps) {
  const [draft, setDraft] = useState("");
  const [selectedTag, setSelectedTag] = useState<DumpTag>("win");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [fetchingCardId, setFetchingCardId] = useState<string | null>(null);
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
            behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "instant" : "smooth",
          });
        }
      } else if (activeNode) {
        activeNode.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "instant" : "smooth", block: "center" });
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
    const original = cardsRef.current.find(card => card.id === cardId);
    if (!cleanUrl || !original || isVoiceTranscriptCard(original) || fetchingCardId) return;
    setFetchingCardId(cardId);
    try {
      const res = await requestAi("fetch-proof", aiSettings, {
        url: cleanUrl,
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
        throw new Error(json.error || "We couldn’t read this link.");
      }

      if (cardsRef.current.find(card => card.id === cardId) !== original) {
        onNotify?.("error", "This note changed while the link was loading. Your edits are still here.");
        return;
      }
      const details = [json.title, json.summary, json.metricHighlight].filter(Boolean).join("\n\n");
      if (!details || !window.confirm(
        "Does this excerpt describe your own work? Confirm to replace this note’s title and text.\n\n" + details
      )) return;
      onChangeCards(
        cardsRef.current.map((c) =>
          c.id === cardId && !isVoiceTranscriptCard(c)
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
      onNotify?.("ok", "Added the excerpt you confirmed.");
    } catch (err) {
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
        ? "Result in numbers"
        : effectiveTag === "dealbreaker"
        ? "Job requirement"
        : effectiveTag === "project"
        ? "Project"
        : effectiveTag === "skill"
        ? "Skill or tool"
        : effectiveTag === "role"
        ? "Job"
        : effectiveTag === "win"
        ? "Accomplishment"
        : "Note";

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
        c.id === id && !isVoiceTranscriptCard(c)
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

  const renderSourceBadge = (card: BrainDumpCard, transcript: boolean) => {
    if (transcript) {
      return (
        <span className="whitespace-nowrap rounded-full border border-hairline bg-surface-well px-2 py-0.5 text-sm font-semibold text-ink-2">
          Read only
        </span>
      );
    }
    if (card.source === "master_sync") {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-hairline bg-surface-well px-2 py-0.5 text-sm font-semibold tracking-wide text-ink-3"
          title="From your résumé"
        >
          Résumé
        </span>
      );
    }
    if (card.tag === "dealbreaker") {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-tone-stop-border bg-tone-stop-bg px-2 py-0.5 text-sm font-semibold tracking-wide text-tone-stop-ink"
          title="What you need in a job"
        >
          Preference
        </span>
      );
    }
    if (card.folded) {
      return (
        <span
          className="whitespace-nowrap rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-semibold tracking-wide text-tone-pass-ink"
          title="Already added to your résumé"
        >
          Added ✓
        </span>
      );
    }
    return (
      <span
        className="whitespace-nowrap rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 text-sm font-semibold tracking-wide text-tone-info-ink"
        title="Review this note before adding it to your résumé"
      >
        New note
      </span>
    );
  };

  const renderCardBody = (card: BrainDumpCard, transcript: boolean) => {
    if (transcript) {
      return (
        <div className="min-w-0 space-y-2 p-3">
          <p className="text-sm leading-snug text-ink-2">
            We don’t use this transcript for your résumé or job scores.
          </p>
          <textarea
            aria-label="Saved coaching transcript"
            readOnly
            rows={4}
            value={[card.title, card.subtitle, card.metricValue, card.linkUrl, card.text].filter(Boolean).join("\n")}
            className="w-full min-w-0 resize-none border-0 bg-transparent p-0 text-sm leading-snug text-ink-1"
          />
        </div>
      );
    }
    const isFetchingThis = fetchingCardId === card.id;
    const linkCandidate = card.linkUrl || detectFirstUrl(card.text);

    return (
      <div className="min-w-0 space-y-2 p-3">
        <input
          aria-label="Note title"
          data-card-field="title"
          value={card.title || ""}
          onChange={(e) => updateCard(card.id, { title: e.target.value })}
          placeholder="Note title"
          className="w-full min-w-0 border-0 bg-transparent p-0 font-display text-sm font-bold tracking-[-0.01em] text-ink-1 placeholder:text-ink-3 focus:outline-none"
        />

        {card.subtitle && (
          <div className="font-mono text-sm text-ink-3 tabular-nums">
            {card.subtitle}
          </div>
        )}

        {(card.tag === "metric" || card.metricValue !== undefined) && (
          <input
            aria-label="Result in numbers"
            data-card-field="metric"
            value={card.metricValue || ""}
            onChange={(e) =>
              updateCard(card.id, { metricValue: e.target.value })
            }
            placeholder="For example, trained 12 employees"
            className="w-full min-w-0 rounded-[10px] border border-tone-pass-border bg-tone-pass-bg px-2.5 py-1.5 font-display text-sm font-extrabold text-tone-pass-ink tabular-nums placeholder:font-sans placeholder:text-sm placeholder:font-medium placeholder:text-ink-3 transition-colors focus:border-tone-pass-solid focus:bg-surface-input focus:outline-none focus:ring-2 focus:ring-tone-pass-bg"
          />
        )}

        {(card.tag === "project" || card.linkUrl !== undefined) && (
          <div className="flex min-w-0 items-center gap-1.5">
            <input
              aria-label="Public project link"
              data-card-field="link"
              value={card.linkUrl || ""}
              onChange={(e) => updateCard(card.id, { linkUrl: e.target.value })}
              placeholder="Public project link"
              className="w-full min-w-0 flex-1 rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1 font-mono text-sm text-tone-info-ink placeholder:font-sans placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
            />
            <button
              type="button"
              disabled={fetchingCardId !== null || !linkCandidate}
              onClick={() =>
                linkCandidate &&
                void pullAndOptimizeLink(card.id, linkCandidate)
              }
              className="ydy-tint-btn inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 py-1 text-sm font-semibold disabled:opacity-40"
              title="Use one AI run to find an excerpt from this page"
            >
              {isFetchingThis ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Globe className="h-3 w-3 text-white/90" />
              )}
              Excerpt · 1 AI run
            </button>
          </div>
        )}

        {card.tag !== "project" &&
          card.linkUrl === undefined &&
          linkCandidate && (
            <button
              type="button"
              disabled={fetchingCardId !== null}
              onClick={() => void pullAndOptimizeLink(card.id, linkCandidate)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-tone-info-border bg-tone-info-bg px-2.5 py-1 text-sm font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover disabled:opacity-50"
            >
              {isFetchingThis ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              Get excerpt · 1 AI run
            </button>
          )}

        <textarea
          aria-label="Note details"
          data-card-field="text"
          rows={card.tag === "role" ? 5 : 4}
          value={card.text}
          onChange={(e) => updateCard(card.id, { text: e.target.value })}
          placeholder={getCardTextareaPlaceholder(card)}
          className="w-full min-w-0 resize-none border-0 bg-transparent p-0 text-sm leading-[1.55] text-ink-2 placeholder:text-ink-3 transition-colors focus:text-ink-1 focus:outline-none"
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
            className="h-9 shrink-0 whitespace-nowrap rounded-[10px] border border-hairline bg-surface-input px-3 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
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
            aria-label="New note"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addQuickCapture();
              }
            }}
            placeholder="Add an accomplishment, skill or public link…"
            className="h-9 min-w-0 w-full flex-1 rounded-[10px] border border-hairline bg-surface-input px-3.5 text-sm text-ink-1 placeholder:text-ink-3 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={addQuickCapture}
            className="ydy-tint-btn inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-4 text-sm font-semibold disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Add note</span>
          </button>
        </div>

        {/* 1-Click Guided Capture Starters */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-hairline pt-2">
          <span className="mr-1 whitespace-nowrap text-sm font-medium text-ink-3">
            Quick add
          </span>
          {GUIDED_STARTERS.map((starter) => {
            const Icon = starter.icon;
            return (
              <button
                key={starter.id}
                type="button"
                onClick={() => spawnFromStarter(starter)}
                className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-hairline bg-surface-well px-3 py-1 text-sm font-medium text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
        <div className="z-10 flex shrink-0 flex-row items-center gap-1 overflow-x-auto p-2 md:w-[86px] md:flex-col md:py-3 md:pl-3 md:pr-0">
          <div className="ydy-canvas-dock flex flex-row items-center gap-1 rounded-[18px] p-1.5 md:flex-col md:py-2.5">
            <button
              type="button"
              onClick={() => spawnCard("raw", "", { autoFocus: true })}
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Note"
            >
              <StickyNote className="h-4 w-4 text-tone-warn-ink" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("metric", "", {
                  title: "Result in numbers",
                  metricValue: "",
                  focusField: "metric",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Result in numbers"
            >
              <BarChart3 className="h-4 w-4 text-tone-pass-ink" />
              <span>Result</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("project", "", {
                  title: "Project",
                  linkUrl: "",
                  focusField: "link",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Add a project"
            >
              <Link2 className="h-4 w-4 text-tone-info-ink" />
              <span>Link</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("role", "", {
                  title: "Job",
                  focusField: "title",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Add a job"
            >
              <Briefcase className="h-4 w-4 text-ink-1" />
              <span>Role</span>
            </button>
            <button
              type="button"
              onClick={() =>
                spawnCard("dealbreaker", "", {
                  title: "Job requirement",
                  focusField: "text",
                  autoFocus: true,
                })
              }
              className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] p-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
              title="Pin Dealbreaker"
            >
              <Ban className="h-4 w-4 text-tone-stop-ink" />
              <span>No-Go</span>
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
                What would you like to remember?
              </h3>
              <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-ink-2">
                Start a note about a project, a result or something you need in your next job.
              </p>

              <div className="mt-6 flex max-w-xl flex-wrap items-center justify-center gap-2">
                {GUIDED_STARTERS.map((starter) => {
                  const Icon = starter.icon;
                  return (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => spawnFromStarter(starter)}
                      className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-hairline bg-surface-panel px-3 py-2 text-sm font-medium text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                <p className="text-sm text-ink-3">
                  Type a note above or choose a prompt.
                </p>
              </div>
            </div>
          ) : (
            <div
              data-canvas-surface="true"
              className="relative hidden md:block"
              style={{ width: `${boardWidth}px`, height: `${boardHeight}px` }}
            >
              <div className="pointer-events-none absolute top-4 left-[28px] flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3" />
                <span>Jobs from your résumé</span>
              </div>
              <div className="pointer-events-none absolute top-4 left-[352px] flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tone-pass-solid" />
                <span>Results</span>
              </div>
              <div className="pointer-events-none absolute top-4 left-[676px] flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tone-info-solid" />
                <span>Links and notes</span>
                <span className="font-normal opacity-65">· Double-click grid to add</span>
              </div>

              {cards.map((card) => {
                const transcript = isVoiceTranscriptCard(card);
                const meta = transcript ? TAG_META.raw : TAG_META[card.tag] || TAG_META.raw;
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
                          className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-sm font-semibold ${meta.pill}`}
                        >
                          {transcript ? "Transcript" : meta.label}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {renderSourceBadge(card, transcript)}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => deleteCard(card.id)}
                          className="rounded-[10px] p-1 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                          title={transcript ? "Delete transcript card" : "Delete card"}
                          aria-label={transcript ? "Delete transcript card" : "Delete card"}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {renderCardBody(card, transcript)}
                  </article>
                );
              })}
            </div>
          )}

          {/* First-Class Mobile Stacked Fallback */}
          {cards.length > 0 && (
            <div className="grid min-w-0 gap-3 p-4 md:hidden">
              {cards.map((card) => {
                const transcript = isVoiceTranscriptCard(card);
                const meta = transcript ? TAG_META.raw : TAG_META[card.tag] || TAG_META.raw;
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
                        className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-sm font-semibold ${meta.pill}`}
                      >
                        {transcript ? "Transcript" : meta.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {renderSourceBadge(card, transcript)}
                        <button
                          type="button"
                          onClick={() => deleteCard(card.id)}
                          className="rounded-[10px] p-1 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                          title={transcript ? "Delete transcript card" : "Delete card"}
                          aria-label={transcript ? "Delete transcript card" : "Delete card"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {renderCardBody(card, transcript)}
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

