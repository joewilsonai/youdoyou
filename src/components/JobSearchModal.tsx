"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  Calendar,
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
import { StudioDialog } from "./OnboardingWizard";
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
  const [queryDraft, setQuery] = useState<string | null>(null);
  const query = queryDraft ?? defaultQuery;
  const [location, setLocation] = useState("");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [results, setResults] = useState<{
    query: string;
    location: string;
    remoteOnly: boolean;
    jobs: LiveJobSearchHit[];
    sourcesChecked: number;
  } | null>(null);
  const request = useRef<AbortController | null>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const evaluating = isEvaluating || evaluatingId !== null;

  useEffect(() => {
    return () => request.current?.abort();
  }, [open]);

  if (!open) return null;

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q || searching || evaluating) return;
    const controller = new AbortController();
    request.current = controller;
    const filters = { query: q, location: location.trim(), remoteOnly };
    scrollArea.current?.scrollTo(0, 0);
    setSearching(true);
    setErrorMsg("");
    setResults(null);
    try {
      const res = await fetch("/api/search-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...filters,
          skills: master?.coreCompetencies || [],
        }),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({})) as {
        jobs?: LiveJobSearchHit[];
        sourcesChecked?: number;
        error?: string;
      };
      if (!res.ok || !Array.isArray(json.jobs)) {
        setErrorMsg(json.error || "Couldn’t search job boards. Please try again.");
      } else if (json.sourcesChecked === 0 && !json.jobs.length) {
        setErrorMsg("No job boards responded. Please try again in a few minutes.");
      } else {
        setResults({ ...filters, jobs: json.jobs, sourcesChecked: json.sourcesChecked ?? 0 });
      }
    } catch {
      if (!controller.signal.aborted) setErrorMsg("The search didn’t finish. Check your connection and try again.");
    } finally {
      setSearching(false);
    }
  }

  async function handleEvaluate(hit: LiveJobSearchHit) {
    if (evaluating || searching) return;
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
      else setErrorMsg("Couldn’t evaluate that job. Your search results are still here.");
    } catch {
      setErrorMsg("Couldn’t evaluate that job. Your search results are still here.");
    } finally {
      setEvaluatingId(null);
    }
  }

  return (
    <StudioDialog titleId="job-search-title" onDismiss={evaluating ? undefined : onClose}>
      <div className="ydy-modal-shell modal-enter flex w-full min-w-0 max-w-4xl flex-col overflow-hidden rounded-[20px]">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-4 py-2 sm:px-6 sm:py-3">
          <h2 id="job-search-title" className="font-display text-xl font-bold">Search jobs</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={evaluating}
            aria-label="Close job search"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-hover disabled:opacity-40"
          >
            <X className="size-5" />
          </button>
        </div>

        <div ref={scrollArea} className="min-h-0 overflow-y-auto overscroll-contain">
          <form onSubmit={runSearch} className="space-y-3 border-b border-hairline bg-surface-well p-4 sm:px-6">
            <div className="grid gap-2 sm:grid-cols-[1fr_15rem] sm:gap-3">
              <label className="min-w-0 text-sm font-medium">
                Role or keyword
                <input
                  data-initial-focus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Sales manager, nurse, designer"
                  className="mt-1 block w-full rounded-xl border border-hairline-strong bg-surface-input px-3 py-2.5 text-base font-normal sm:text-sm"
                />
              </label>
              <label className="min-w-0 text-sm font-medium">
                Location <span className="font-normal text-ink-2">(optional)</span>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="City, state or country"
                  list="job-location-presets"
                  className="mt-1 block w-full rounded-xl border border-hairline-strong bg-surface-input px-3 py-2.5 text-base font-normal sm:text-sm"
                />
                <datalist id="job-location-presets">
                  {LOCATION_PRESETS.map(preset => <option key={preset} value={preset} />)}
                </datalist>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={remoteOnly}
                  onChange={(e) => setRemoteOnly(e.target.checked)}
                  className="size-4 accent-tone-info-solid"
                />
                Remote only
              </label>
              <button
                type="submit"
                disabled={searching || evaluating || !query.trim()}
                className="ydy-tint-btn inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
              >
                {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                {searching ? "Searching…" : "Search"}
              </button>
            </div>
            <p className="text-sm leading-relaxed text-ink-2">
              Search up to 12 times a day. Checking your fit uses one AI run.
            </p>
          </form>

          <div className="space-y-3 wrap-anywhere p-4 sm:px-6">
            {errorMsg && (
              <div role="alert" className="rounded-xl border border-tone-stop-border bg-tone-stop-bg p-3 text-sm text-tone-stop-ink">
                {errorMsg}
              </div>
            )}
            {searching ? (
              <p role="status" className="py-5 text-center text-sm text-ink-2">Checking job boards…</p>
            ) : !results && !errorMsg ? (
              <div className="text-sm text-ink-2">
                Search across {COMPANY_COUNT} company job boards and four remote job feeds.
                {onOpenLinkedInImport && linkedInQueueCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLinkedInImport();
                    }}
                    className="ml-2 font-semibold text-tone-info-ink hover:underline"
                  >
                    Review saved jobs ({linkedInQueueCount})
                  </button>
                )}
              </div>
            ) : results && (
              <div className="space-y-3">
                <div role="status" className="text-sm leading-relaxed text-ink-2">
                  <strong className="text-ink-1">
                    {results.jobs.length} {results.jobs.length === 1 ? "match" : "matches"}
                  </strong>{" "}
                  for “{results.query}”{results.location && ` in ${results.location}`}{results.remoteOnly && " (remote only)"}
                  {results.sourcesChecked > 0 && ` · ${results.sourcesChecked} ${results.sourcesChecked === 1 ? "source" : "sources"} checked`}
                  {!results.jobs.length && <p>Try a broader job title or change your location.</p>}
                </div>
                {results.jobs.map((hit) => {
                  const busyThis = evaluatingId === hit.id;
                  const hasSalary =
                    Boolean(hit.salaryRange) &&
                    !/^not listed( in posting)?$/i.test(hit.salaryRange);
                  const scoreStyle =
                    hit.matchScoreHint >= 75
                      ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                      : hit.matchScoreHint >= 52
                      ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                      : "border-hairline bg-surface-well text-ink-2";
                  return (
                    <article
                      key={hit.id}
                      className="studio-card studio-card-interactive flex flex-col justify-between gap-4 rounded-[18px] p-4 md:flex-row md:items-start"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-bold text-ink-1">
                            {hit.title}
                          </h3>
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-sm font-bold tabular-nums ${scoreStyle}`}
                          >
                            Keyword match {hit.matchScoreHint}/100
                          </span>
                          <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-sm font-semibold uppercase text-ink-2">
                            {hit.sourceName || hit.sourceAts}
                          </span>
                          {hit.isRemote && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-semibold text-tone-pass-ink">
                              <Globe className="h-2.5 w-2.5" />
                              Remote
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm text-ink-2">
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
                              {hit.salaryRange}
                            </span>
                          )}
                          {hit.publishedAt && (
                            <span className="inline-flex items-center gap-1 text-sm text-ink-3 tabular-nums">
                              <Calendar className="h-3 w-3" />
                              {hit.publishedAt}
                            </span>
                          )}
                        </div>

                        {hit.snippet && (
                          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-2">
                            {hit.snippet}
                          </p>
                        )}

                        {hit.matchedTerms.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold uppercase tracking-wide text-ink-3">
                              Matching words
                            </span>
                            {hit.matchedTerms.map((term) => (
                              <span
                                key={term}
                                className="rounded-md border border-hairline bg-surface-well px-1.5 py-0.5 font-mono text-sm font-medium text-ink-2"
                              >
                                {term}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-0.5">
                        <a
                          href={hit.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center gap-1 rounded-[10px] border border-hairline bg-surface-well px-3 py-2 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                        >
                          View
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          disabled={evaluating}
                          onClick={() => void handleEvaluate(hit)}
                          className="ydy-tint-btn inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] md:flex-none px-3.5 py-2 text-sm font-semibold disabled:opacity-50"
                        >
                          {busyThis ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Scoring…
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              Check my fit
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <p className="text-sm leading-relaxed text-ink-2">
              Remote feeds include{" "}
              {REMOTE_FEEDS.map(([name, href], i) => (
                <React.Fragment key={href}>
                  {i > 0 && ", "}
                  <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    {name}
                  </a>
                </React.Fragment>
              ))}
            </p>
          </div>
        </div>
      </div>
    </StudioDialog>
  );
}
