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
  // Unverified Spill It drafts are visible to the author but never evidence for applications.
  source?: "master_sync" | "user_note" | "voice_nebula" | "spill_draft";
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
    x: Number.isFinite(c.x) ? c.x : LEFT_OFFSET,
    y: Number.isFinite(c.y) ? c.y : TOP_OFFSET,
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

function preferredColumnForCard(card: BrainDumpCard): number {
  if (card.tag === "role") return 0;
  if (card.tag === "metric") return 1;
  return 2;
}

/**
 * Automatically converts any structured Master Resume into a collision-free
 * spatial YouDoYouCanvas board while preserving user-pinned notes & Voice Nebula cards.
 *
 * When `options.preserveUserPositions` is true (e.g. during direct Master Resume edits),
 * custom user cards remain at their exact (x, y) coordinates unless they overlap the
 * newly generated master_sync cards — in which case only colliding cards are gently
 * relocated via `findNonOverlappingSlot`.
 */
export function masterResumeToBoardCards(
  master: MasterResume,
  existingUserCards: BrainDumpCard[] = [],
  timestamp = "2026-12-24T09:00:00.000Z",
  options?: { preserveUserPositions?: boolean }
): BrainDumpCard[] {
  const generated: BrainDumpCard[] = [];
  const now = timestamp;
  const experience = Array.isArray(master.experience) ? master.experience : [];
  const projects = Array.isArray(master.projects) ? master.projects : [];

  experience.forEach((exp, idx) => {
    const bullets = Array.isArray(exp.bullets) ? exp.bullets : [];
    generated.push({
      id: `role-${exp.id || idx}`,
      tag: "role",
      title: exp.role,
      subtitle: `${exp.company} · ${exp.dates}`,
      text: bullets.map((b) => `• ${b}`).join("\n"),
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
  for (const exp of experience) {
    for (const b of exp.bullets || []) {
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

  projects.forEach((proj, idx) => {
    const tech = Array.isArray(proj.tech) ? proj.tech : [];
    generated.push({
      id: `proj-${proj.id || idx}`,
      tag: "project",
      title: proj.name,
      linkUrl: proj.link || "",
      text: `${proj.summary}${
        tech.length ? `\nStack: ${tech.join(", ")}` : ""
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

  if (!options?.preserveUserPositions) {
    return layoutNonOverlappingBoard([...generated, ...customOnly]);
  }

  const laidOutGenerated = layoutNonOverlappingBoard(generated);
  const generatedRects = laidOutGenerated.map((c) => ({
    x: c.x,
    y: c.y,
    w: CARD_WIDTH,
    h: estimateCardHeight(c),
  }));

  const kept: BrainDumpCard[] = [];
  const colliding: BrainDumpCard[] = [];
  let maxZ = laidOutGenerated.reduce((m, c) => Math.max(m, c.z || 0), 0);

  for (const card of customOnly) {
    const hasValidCoords =
      Number.isFinite(card.x) &&
      Number.isFinite(card.y) &&
      card.x >= 0 &&
      card.y >= 0;

    if (!hasValidCoords) {
      colliding.push(card);
      continue;
    }

    const cardRect = {
      x: card.x,
      y: card.y,
      w: CARD_WIDTH,
      h: estimateCardHeight(card),
    };
    const overlapsGenerated = generatedRects.some((r) =>
      rectsOverlap(cardRect, r)
    );

    if (overlapsGenerated) {
      colliding.push(card);
    } else {
      const nextZ = card.z > 0 ? card.z : ++maxZ;
      maxZ = Math.max(maxZ, nextZ);
      kept.push({ ...card, z: nextZ });
    }
  }

  const placed: BrainDumpCard[] = [...laidOutGenerated, ...kept];
  for (const card of colliding) {
    const slot = findNonOverlappingSlot(
      placed,
      card,
      preferredColumnForCard(card)
    );
    const nextZ = card.z > 0 ? card.z : ++maxZ;
    maxZ = Math.max(maxZ, nextZ);
    placed.push({
      ...card,
      x: slot.x,
      y: slot.y,
      z: nextZ,
    });
  }

  return placed;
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

// Earlier clients pinned both speakers, including unfinished turns, together.
// Recognize their serialized notes too, before treating text as evidence.
export function isVoiceTranscriptNote(note: string): boolean {
  return /^\s*\[[a-z_]+:\s*Real-Talk Liz Notes\b/i.test(note) ||
    /\bReal-Talk Liz(?: Notes\s*(?:—|$)|:)/i.test(note);
}

export function isVoiceTranscriptCard(card: BrainDumpCard): boolean {
  return card.source === "voice_nebula" ||
    /^voice-\d+$/.test(card.id) ||
    card.title?.trim() === "Real-Talk Liz Notes" ||
    isVoiceTranscriptNote(card.text);
}

export function isUserNote(card: BrainDumpCard): boolean {
  // Older typed cards may have no source field.
  return (card.source === "user_note" || card.source === undefined) && !isVoiceTranscriptCard(card);
}

function hasCardContent(card: BrainDumpCard): boolean {
  return (
    card.text.trim().length > 0 ||
    (card.title || "").trim().length > 0 ||
    (card.linkUrl || "").trim().length > 0
  );
}

function formatBoardCardNote(c: BrainDumpCard): string {
  const tagLabel = c.tag.toUpperCase();
  const titlePart = c.title?.trim() ? `: ${c.title.trim()}` : "";
  const metricPart = c.metricValue?.trim() ? ` (${c.metricValue.trim()})` : "";
  const body = c.text.trim();
  const linkPart = c.linkUrl?.trim() ? ` (${c.linkUrl.trim()})` : "";
  const content = body ? ` ${body}${linkPart}` : linkPart;
  return `[${tagLabel}${titlePart}${metricPart}]${content}`.trim();
}

/**
 * Returns user-created Canvas cards that have not yet been folded into the Master Resume.
 * Dealbreaker cards are intentionally excluded from Master Resume folding so they remain
 * permanent live non-negotiable job scoring constraints on the Canvas.
 */
export function getUnfoldedCanvasNotes(
  cards: BrainDumpCard[]
): BrainDumpCard[] {
  return cards.filter(
    (c) =>
      isUserNote(c) &&
      !c.folded &&
      c.tag !== "dealbreaker" &&
      hasCardContent(c)
  );
}

/**
 * Formats only unfolded non-dealbreaker Canvas cards into clean strings for `/api/master-resume`.
 */
export function serializeCardsForMasterFold(cards: BrainDumpCard[]): string[] {
  return getUnfoldedCanvasNotes(cards).map(formatBoardCardNote);
}

/**
 * Returns a new cards array with matching card IDs marked `folded: true`.
 */
export function markCanvasNotesFolded(
  cards: BrainDumpCard[],
  foldedIds: string[]
): BrainDumpCard[] {
  if (foldedIds.length === 0) return cards;
  const idSet = new Set(foldedIds);
  return cards.map((card) =>
    idSet.has(card.id) && isUserNote(card) ? { ...card, folded: true } : card
  );
}

/**
 * Returns all active user Canvas notes for live job scoring & tailoring:
 * every unfolded user note plus all dealbreakers (folded non-dealbreaker notes
 * are already represented in the Master Resume so excluding them avoids duplicate noise).
 */
export function serializeLiveBoardNotes(cards: BrainDumpCard[]): string[] {
  return cards
    .filter(
      (c) =>
        isUserNote(c) &&
        (!c.folded || c.tag === "dealbreaker") &&
        hasCardContent(c)
    )
    .map(formatBoardCardNote);
}
