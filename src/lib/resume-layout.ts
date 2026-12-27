import type { TailoredResumeResult } from "./types";

// Keep evidence attached to its employer. A short history can lead without
// pushing skills far down the document. These are layout choices only.
export function experienceLayout({ experience }: Pick<TailoredResumeResult, "experience">) {
  const lead = experience[0]?.bullets[0]?.trim();
  const bullets = experience.flatMap(job => job.bullets);
  const workFirst = Boolean(lead) && experience.length <= 2 && bullets.length <= 8 &&
    bullets.join(" ").length <= 1000;
  return { workFirst, emphasizeLead: workFirst && (lead?.length ?? 0) <= 160 };
}
