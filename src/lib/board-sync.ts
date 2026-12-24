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

/**
 * Automatically converts any structured Master Resume into a spatial Milanote-style
 * career board (Role cards, Big Metric callouts, Shipped Proof, and Skills) while
 * preserving any user-pinned sticky notes and Voice Nebula takeaways.
 */
export function masterResumeToBoardCards(
  master: MasterResume,
  existingUserCards: BrainDumpCard[] = [],
  timestamp = "2026-12-24T09:00:00.000Z"
): BrainDumpCard[] {
  const generated: BrainDumpCard[] = [];
  const now = timestamp;
  let z = 1;

  // Column 1 (x=28): Career Role Cards straight from Master Resume
  master.experience.forEach((exp, idx) => {
    generated.push({
      id: `role-${exp.id || idx}`,
      tag: "role",
      title: exp.role,
      subtitle: `${exp.company} · ${exp.dates}`,
      text: exp.bullets.map((b) => `• ${b}`).join("\n"),
      x: 28,
      y: 52 + idx * 244,
      z: z++,
      createdAt: now,
      source: "master_sync",
      folded: true,
    });
  });

  // Column 2 (x=344): Extracted Big Metrics & Projects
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
      x: 344,
      y: 52 + idx * 214,
      z: z++,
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
      x: 660,
      y: 52 + idx * 214,
      z: z++,
      createdAt: now,
      source: "master_sync",
      folded: true,
    });
  });

  // Preserve custom user sticky notes & Voice Nebula cards in Column 3 (x=660)
  const customOnly = existingUserCards.filter(
    (c) => c.source !== "master_sync"
  );
  customOnly.forEach((card, idx) => {
    generated.push({
      ...card,
      x: card.x ?? 660,
      y: card.y ?? 272 + idx * 218,
      z: z++,
    });
  });

  return generated;
}

export function buildDemoBoardCards(master: MasterResume): BrainDumpCard[] {
  const userStickies: BrainDumpCard[] = [
    {
      id: "sticky-halcyon",
      tag: "win",
      title: "New Win (Not in Old CV Yet)",
      metricValue: "68% · $6.4M ACV",
      text: "Oh wait—at Halcyon Data Partners our POV-to-closed-won rate was 68% across 30+ accounts (~$6.4M ACV). Dropped here so YouDoYou uses it automatically.",
      x: 660,
      y: 272,
      z: 20,
      createdAt: "2026-12-24T08:15:00.000Z",
      source: "user_note",
      folded: false,
    },
    {
      id: "sticky-dealbreaker",
      tag: "dealbreaker",
      title: "Hard No List",
      text: "No 5-6 day SF on-site. No unlisted base salary. Remote US or Chicago hybrid (max 2 days/wk), $205k+ base.",
      x: 660,
      y: 496,
      z: 21,
      createdAt: "2026-12-24T08:55:00.000Z",
      source: "user_note",
      folded: false,
    },
  ];
  return masterResumeToBoardCards(master, userStickies);
}

/**
 * Formats live user-added Milanote board notes so /api/evaluate automatically
 * treats them as verified ground truth without requiring a manual CV edit.
 */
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
