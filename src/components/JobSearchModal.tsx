"use client";

import React, { useState } from "react";
import {
  Building2,
  Calendar,
  Puzzle,
  DollarSign,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { LiveJobSearchHit } from "@/app/api/search-jobs/route";
import { COMPANY_COUNT } from "@/lib/job-sources";
import type { JobPosting, MasterResume } from "@/lib/types";

interface JobSearchModalProps {
  open: boolean;
  master: MasterResume | null;
  onClose: () => void;
  onEvaluateHit: (job: JobPosting) => Promise<boolean>;
  onOpenLinkedInImport?: () => void;
  linkedInQueueCount?: number;
  isEvaluating: boolean;
}

// These feeds ask for a visible credit that links back to them.
const REMOTE_FEEDS = [
  ["Himalayas", "https://himalayas.app"],
  ["Jobicy", "https://jobicy.com"],
  ["Remote OK", "https://remoteok.com"],
  ["Remotive", "https://remotive.com"],
];

const LOCATION_PRESETS = ["US", "New York", "San Francisco", "Austin", "Europe"];

export function JobSearchModal({
  open,
  master,
  onClose,
  onEvaluateHit,
  onOpenLinkedInImport,
  linkedInQueueCount = 0,
  isEvaluating,
}: JobSearchModalProps) {
  const defaultQuery =
    master?.targetRoles?.[0] || master?.headline?.split("·")[0]?.trim() || "";
  const [queryDraft, setQueryDraft] = useState<string | null>(null);
  const query = queryDraft ?? defaultQuery;
  const setQuery = (next: string) => setQueryDraft(next);
  const [location, setLocation] = useState("");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [results, setResults] = useState<LiveJobSearchHit[]>([]);
  const [sourcesChecked, setSourcesChecked] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);

  if (!open) return null;

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setErrorMsg("");
    setHasSearched(true);
    try {
      const res = await fetch("/api/search-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          location: location.trim(),
          remoteOnly,
          skills: master?.coreCompetencies || [],
        }),
      });
      const json = (await res.json()) as {
        jobs?: LiveJobSearchHit[];
        sourcesChecked?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Live job search failed.");
      }
      setResults(json.jobs || []);
      setSourcesChecked(json.sourcesChecked || 0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not search live job boards."
      );
    } finally {
      setSearching(false);
    }
  };

  const handleEvaluate = async (hit: LiveJobSearchHit) => {
    setEvaluatingId(hit.id);
    setErrorMsg("");
    try {
      const ok = await onEvaluateHit({
        id: hit.id,
        title: hit.title,
        company: hit.company,
        location: hit.location,
        salaryRange: hit.salaryRange,
        url: hit.url,
        sourceAts: hit.sourceAts,
        rawText: hit.rawText || `${hit.title} at ${hit.company}\n${hit.snippet}`,
        fetchedAt: new Date().toISOString(),
        livenessStatus: "active",
      });
      if (ok) onClose();
    } finally {
      setEvaluatingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-search-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-5"
    >
      <div className="modal-enter ydy-modal-shell flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id="job-search-title"
              className="font-display text-lg font-bold text-ink-1"
            >
              Search Live Open Jobs
            </h2>
            <p className="mt-0.5 text-xs text-ink-2">
              Searches {COMPANY_COUNT} companies&rsquo; own job boards plus four remote job feeds, ranked against your Master Resume &amp; YouDoYouCanvas.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenLinkedInImport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLinkedInImport();
                }}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-tone-info-border bg-tone-info-bg px-3 py-1.5 text-xs font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
              >
                <Puzzle className="h-3.5 w-3.5" />
                LinkedIn Clipper
                {linkedInQueueCount > 0 && (
                  <span className="rounded-full bg-tone-info-solid px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {linkedInQueueCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-transparent text-ink-3 transition-colors hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search form */}
        <form
          onSubmit={(e) => void runSearch(e)}
          className="border-b border-hairline bg-surface-well px-5 py-4 sm:px-6"
        >
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Role or keyword (e.g. Solutions Architect, AI Engineer, Product Manager)..."
              className="min-w-0 flex-1 rounded-[10px] border border-hairline bg-surface-input px-3.5 py-2.5 text-sm text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
            />
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location (e.g. US, NYC, Austin)"
              className="w-full min-w-0 rounded-[10px] border border-hairline bg-surface-input px-3.5 py-2.5 text-sm text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg sm:w-52"
            />
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="ydy-tint-btn inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] px-5 py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              {searching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning Boards...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Search Live Jobs
                </>
              )}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-hairline bg-surface-panel px-2.5 py-1 font-medium text-ink-2 transition-colors hover:border-hairline-strong hover:text-ink-1">
                <input
                  type="checkbox"
                  checked={remoteOnly}
                  onChange={(e) => setRemoteOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-hairline accent-tone-info-solid"
                />
                Remote roles only
              </label>

              <div className="flex flex-wrap items-center gap-1">
                {LOCATION_PRESETS.map((preset) => {
                  const active =
                    location.trim().toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLocation(active ? "" : preset)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                          : "border-hairline bg-surface-panel text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasSearched && !searching && (
              <span className="text-ink-2 tabular-nums">
                Found <strong className="text-ink-1">{results.length}</strong> live matches across{" "}
                {sourcesChecked} live boards
              </span>
            )}
          </div>
        </form>

        {/* Results */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {errorMsg && (
            <div className="mb-4 rounded-xl border border-tone-stop-border bg-tone-stop-bg px-4 py-3 text-xs text-tone-stop-ink">
              {errorMsg}
            </div>
          )}

          {!hasSearched ? (
            <div className="py-12 text-center">
              <Search className="mx-auto h-8 w-8 text-ink-3" />
              <p className="mt-3 text-sm font-semibold text-ink-1">
                Ready to scan {COMPANY_COUNT} companies and four remote job feeds
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-2">
                Pick any result to run a full 1–5 honest A–H Fit Scorecard against your Master Resume before spending a single minute applying.
              </p>
              <p className="mx-auto mt-2 max-w-md text-xs text-ink-3">
                Remote feeds:{" "}
                {REMOTE_FEEDS.map(([name, href], i) => (
                  <React.Fragment key={href}>
                    {i > 0 && ", "}
                    <a href={href} target="_blank" rel="noopener" className="underline">
                      {name}
                    </a>
                  </React.Fragment>
                ))}
              </p>
              {onOpenLinkedInImport && (
                <p className="mt-4 text-xs text-ink-2">
                  Browsing LinkedIn Jobs instead?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLinkedInImport();
                    }}
                    className="font-semibold text-tone-info-ink hover:underline"
                  >
                    Save jobs with the YouDoYou LinkedIn Chrome Extension
                  </button>
                </p>
              )}
            </div>
          ) : searching ? (
            <div className="flex flex-col items-center justify-center py-14 text-xs text-ink-2">
              <Loader2 className="h-6 w-6 animate-spin text-tone-info-ink" />
              <p className="mt-3 font-medium">
                Scanning live employer ATS boards in parallel...
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-ink-2">
              No live matches for &ldquo;{query}&rdquo;
              {location ? ` in ${location}` : ""}
              {remoteOnly ? " (remote only)" : ""}. Try a broader title like{" "}
              <strong className="text-ink-1">Architect</strong>,{" "}
              <strong className="text-ink-1">Engineer</strong>,{" "}
              <strong className="text-ink-1">Product</strong>, or adjust your location / Remote filter.
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((hit) => {
                const busyThis = evaluatingId === hit.id;
                const hasSalary =
                  Boolean(hit.salaryRange) &&
                  hit.salaryRange.toLowerCase() !== "not listed";
                const scoreStyle =
                  hit.matchScoreHint >= 75
                    ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                    : hit.matchScoreHint >= 52
                    ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                    : "border-hairline bg-surface-well text-ink-2";
                return (
                  <article
                    key={hit.id}
                    className="studio-card studio-card-interactive flex flex-col justify-between gap-4 rounded-[18px] p-4 sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-ink-1">
                          {hit.title}
                        </h3>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${scoreStyle}`}
                        >
                          {hit.matchScoreHint}% match
                        </span>
                        <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink-2">
                          {hit.sourceName || hit.sourceAts}
                        </span>
                        {hit.isRemote && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-semibold text-tone-pass-ink">
                            <Globe className="h-2.5 w-2.5" />
                            Remote
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-ink-2">
                        <span className="inline-flex items-center gap-1 font-semibold text-ink-1">
                          <Building2 className="h-3.5 w-3.5 text-ink-3" />
                          {hit.company}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-ink-3" />
                          {hit.location}
                        </span>
                        {hasSalary && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-tone-pass-ink tabular-nums">
                            <DollarSign className="h-3.5 w-3.5" />
                            {hit.salaryRange.replace(/^\$/, "")}
                          </span>
                        )}
                        {hit.publishedAt && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-ink-3 tabular-nums">
                            <Calendar className="h-3 w-3" />
                            {hit.publishedAt}
                          </span>
                        )}
                      </div>

                      {hit.snippet && (
                        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-2">
                          {hit.snippet}
                        </p>
                      )}

                      {hit.matchedTerms.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">
                            Matched:
                          </span>
                          {hit.matchedTerms.map((term) => (
                            <span
                              key={term}
                              className="rounded-md border border-hairline bg-surface-well px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-2"
                            >
                              {term}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:pt-0.5">
                      <a
                        href={hit.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-well px-3 py-2 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                      >
                        View
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        disabled={isEvaluating || busyThis}
                        onClick={() => void handleEvaluate(hit)}
                        className="ydy-tint-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        {busyThis ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Scoring...
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" />
                            Evaluate Fit
                          </>
                        )}
                      </button>
                    </div>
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
