type Period = [number, number];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const ENDPOINT = String.raw`(?:(?:[A-Za-z]{3,9}[.,]?\s+|\d{1,2}/)?(?:19|20)\d{2}(?:[-/]\d{1,2})?)`;
const RANGE = new RegExp("^(" + ENDPOINT + ")\\s*(?:[-–—−]|\\bto\\b)\\s*(" + ENDPOINT + "|present|current|now|today|ongoing)$", "i");

// Inclusive calendar months. A year without a month gives an interval of
// possible dates, never an automatic January start or December finish.
function months(value: string, current: number): Period | undefined {
  if (/^(present|current|now|today|ongoing)$/i.test(value)) return [current, current];
  const match = value.match(/^(?:([a-z]{3,9})[.,]?\s+|(\d{1,2})\/)?(\d{4})(?:[-/](\d{1,2}))?$/i);
  if (!match || ((match[1] || match[2]) && match[4])) return;
  const base = Number(match[3]) * 12;
  if (base > current) return;
  if (!match[1] && !match[2] && !match[4]) return [base, Math.min(base + 11, current)];
  const name = match[1]?.toLowerCase().replace(/^sept$/, "sep");
  const month = name
    ? MONTHS.findIndex(full => name === full || name === full.slice(0, 3))
    : Number(match[2] || match[4]) - 1;
  if (month < 0 || month > 11 || base + month > current) return;
  return [base + month, base + month];
}

function covered(periods: Period[]) {
  let count = 0, last = 0;
  for (const [start, end] of periods.sort((a, b) => a[0] - b[0])) {
    count += Math.max(0, end - Math.max(start, last + 1) + 1);
    last = Math.max(last, end);
  }
  return count;
}

export function experienceMonths(dates: string[], now = new Date()) {
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const certain: Period[] = [], possible: Period[] = [];
  for (const raw of dates) {
    const match = raw.trim().match(RANGE);
    if (!match) continue;
    const start = months(match[1], current), end = months(match[2], current);
    if (!start || !end || end[1] < start[0]) continue;
    possible.push([start[0], end[1]]);
    if (end[0] >= start[1]) certain.push([start[1], end[0]]);
  }
  return {
    minimum: covered(certain),
    maximum: possible.length === dates.length ? covered(possible) : null,
  };
}
