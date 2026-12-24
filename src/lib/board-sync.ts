import type { MasterResume } from "./types";

export type DumpTag =
  | "role"
  | "metric"
  | "win"
  | "project"
  | "leadership"
  | "skill"
  | "dealbreaker"
  | "raw";

export interface BrainDumpCard {
  id: string;
  tag: DumpTag;
  title?: string;
  subtitle?: string;
  metricValue?: string;
  linkUrl?: string;
  text: string;
  x: number;
  y: number;
  z: number;
  createdAt: string;
  source?: "master_sync" | "user_note" | "voice_nebula";
  folded?: boolean;
}

export const CARD_WIDTH = 296;
const COL_GAP = 28;
const ROW_GAP = 20;
const TOP_OFFSET = 52;
const LEFT_OFFSET = 28;

/**
 * Estimates actual rendered card height cleanly so cards NEVER overlap on initial
 * placement, auto-tidy, or when pinning new cards onto YouDoYouCanvas.
 */
export function estimateCardHeight(card: Partial<BrainDumpCard>): number {
  const headerH = 40;
  const titleH = 26;
  const subtitleH = card.subtitle ? 18 : 0;
  const metricH = card.tag === "metric" || card.metricValue ? 40 : 0;
  const linkH = card.tag === "project" || card.linkUrl ? 36 : 0;
  const lines = Math.max(
    card.tag === "role" ? 5 : 4,
    Math.min(
      11,
      Math.ceil((card.text || "").length / 40) +
        ((card.text || "").match(/\n/g)?.length || 0)
    )
  );
  const bodyH = lines * 18 + 26;
  return headerH + titleH + subtitleH + metricH + linkH + bodyH;
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 14
): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

/**
 * Finds the cleanest non-overlapping position on YouDoYouCanvas for any new card.
 */
export function findNonOverlappingSlot(
  existing: BrainDumpCard[],
  newCard: Partial<BrainDumpCard>,
  preferredCol = 2
): { x: number; y: number } {
  const colXs = [
    LEFT_OFFSET,
    LEFT_OFFSET + CARD_WIDTH + COL_GAP,
    LEFT_OFFSET + (CARD_WIDTH + COL_GAP) * 2,
    LEFT_OFFSET + (CARD_WIDTH + COL_GAP) * 3,
  ];
  const targetH = estimateCardHeight(newCard);
  const occupied = existing.map((c) => ({
    x: c.x || LEFT_OFFSET,
    y: c.y || TOP_OFFSET,
    w: CARD_WIDTH,
    h: estimateCardHeight(c),
  }));

  const colOrder = [
    colXs[Math.min(preferredCol, colXs.length - 1)],
    ...colXs.filter((_, i) => i !== preferredCol),
  ];

  for (const cx of colOrder) {
    for (let y = TOP_OFFSET; y <= 3600; y += 24) {
      const candidate = { x: cx, y, w: CARD_WIDTH, h: targetH };
      if (!occupied.some((o) => rectsOverlap(candidate, o))) {
        return { x: cx, y };
      }
    }
  }

  const maxY = occupied.reduce((m, o) => Math.max(m, o.y + o.h), TOP_OFFSET);
  return { x: colXs[2], y: maxY + ROW_GAP };
}

/**
 * Arranges all cards into 3 clean collision-free masonry columns (Roles | Metrics | Proof & Notes)
 * using real height estimates so zero cards ever collide.
 */
export function layoutNonOverlappingBoard(
  cards: BrainDumpCard[]
): BrainDumpCard[] {
  const col1 = cards.filter((c) => c.tag === "role");
  const col2 = cards.filter((c) => c.tag === "metric");
  const col3 = cards.filter((c) => c.tag !== "role" && c.tag !== "metric");

  const cols = [col1, col2, col3];
  const result: BrainDumpCard[] = [];
  let z = 1;

  cols.forEach((colCards, colIdx) => {
    const x = LEFT_OFFSET + colIdx * (CARD_WIDTH + COL_GAP);
    let cursorY = TOP_OFFSET;
    for (const card of colCards) {
      const h = estimateCardHeight(card);
      result.push({
        ...card,
        x,
        y: cursorY,
        z: z++,
      });
      cursorY += h + ROW_GAP;
    }
  });

  return result;
}

/**
 * Automatically converts any structured Master Resume into a collision-free
 * spatial YouDoYouCanvas board while preserving user-pinned notes & Voice Nebula cards.
 */
export function masterResumeToBoardCards(
  master: MasterResume,
  existingUserCards: BrainDumpCard[] = [],
  timestamp = "2026-12-24T09:00:00.000Z"
): BrainDumpCard[] {
  const generated: BrainDumpCard[] = [];
  const now = timestamp;

  master.experience.forEach((exp, idx) => {
    generated.push({
      id: `role-${exp.id || idx}`,
      tag: "role",
      title: exp.role,
      subtitle: `${exp.company} · ${exp.dates}`,
      text: exp.bullets.map((b) => `• ${b}`).join("\n"),
      x: LEFT_OFFSET,
      y: TOP_OFFSET,
      z: idx + 1,
      createdAt: now,
      source: "master_sync",
      folded: true,
    });
  });

  const metricMatches: Array<{ title: string; metric: string; context: string }> =
    [];
  for (const exp of master.experience) {
    for (const b of exp.bullets) {
      const m = b.match(/(\$[\d,.]+[MBK]?|\d+(?:\.\d+)?%|\d+(?:\.\d+)?[MK]\+?)/i);
      if (m && metricMatches.length < 3) {
        metricMatches.push({
          title: exp.company,
          metric: m[1],
          context: b,
        });
      }
    }
  }

  metricMatches.forEach((item, idx) => {
    generated.push({
      id: `metric-auto-${idx}`,
      tag: "metric",
      title: item.title,
      metricValue: item.metric,
      text: item.context,
      x: LEFT_OFFSET + CARD_WIDTH + COL_GAP,
      y: TOP_OFFSET,
      z: 10 + idx,
      createdAt: now,
      source: "master_sync",
      folded: true,
    });
  });

  master.projects.forEach((proj, idx) => {
    generated.push({
      id: `proj-${proj.id || idx}`,
      tag: "project",
      title: proj.name,
      linkUrl: proj.link || "",
      text: `${proj.summary}${
        proj.tech.length ? `\nStack: ${proj.tech.join(", ")}` : ""
      }`,
      x: LEFT_OFFSET + (CARD_WIDTH + COL_GAP) * 2,
      y: TOP_OFFSET,
      z: 20 + idx,
      createdAt: now,
      source: "master_sync",
      folded: true,
    });
  });

  const customOnly = existingUserCards.filter(
    (c) => c.source !== "master_sync"
  );

  return layoutNonOverlappingBoard([...generated, ...customOnly]);
}

export function buildDemoBoardCards(master: MasterResume): BrainDumpCard[] {
  const userStickies: BrainDumpCard[] = [
    {
      id: "sticky-halcyon",
      tag: "win",
      title: "New Win (Not in Old CV Yet)",
      metricValue: "68% · $6.4M ACV",
      text: "Oh wait—at Halcyon Data Partners our POV-to-closed-won rate was 68% across 30+ accounts (~$6.4M ACV). Dropped here so YouDoYou uses it automatically.",
      x: 680,
      y: 280,
      z: 30,
      createdAt: "2026-12-24T08:15:00.000Z",
      source: "user_note",
      folded: false,
    },
    {
      id: "sticky-dealbreaker",
      tag: "dealbreaker",
      title: "Hard No List",
      text: "No 5-6 day SF on-site. No unlisted base salary. Remote US or Chicago hybrid (max 2 days/wk), $205k+ base.",
      x: 680,
      y: 520,
      z: 31,
      createdAt: "2026-12-24T08:55:00.000Z",
      source: "user_note",
      folded: false,
    },
  ];
  return masterResumeToBoardCards(master, userStickies);
}

export function serializeLiveBoardNotes(cards: BrainDumpCard[]): string[] {
  return cards
    .filter((c) => c.source !== "master_sync" && c.text.trim().length > 0)
    .map(
      (c) =>
        `[${c.tag.toUpperCase()}${c.title ? `: ${c.title}` : ""}${
          c.metricValue ? ` (${c.metricValue})` : ""
        }] ${c.text.trim()}${c.linkUrl ? ` (${c.linkUrl})` : ""}`
    );
}
