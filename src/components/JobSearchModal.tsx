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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
      <div className="modal-enter studio-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white/95 shadow-[0_32px_84px_-20px_rgba(2,6,23,0.45)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Search Live Open Jobs
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Queries direct employer Greenhouse &amp; Ashby ATS boards plus live remote tech feeds—ranked against your Master Resume &amp; YouDoYouCanvas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenLinkedInImport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLinkedInImport();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"
              >
                <Puzzle className="h-3.5 w-3.5" />
                LinkedIn Clipper
                {linkedInQueueCount > 0 && (
                  <span className="rounded-full bg-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {linkedInQueueCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search form */}
        <form
          onSubmit={(e) => void runSearch(e)}
          className="border-b border-slate-100 bg-slate-50/80 px-6 py-4"
        >
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Role or keyword (e.g. Solutions Architect, AI Engineer, Product Manager)..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location (e.g. US, NYC, Austin)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 sm:w-52 focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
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
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-slate-300">
                <input
                  type="checkbox"
                  checked={remoteOnly}
                  onChange={(e) => setRemoteOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1D4ED8]"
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
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? "bg-slate-900 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasSearched && !searching && (
              <span className="text-slate-500">
                Found <strong>{results.length}</strong> live matches across{" "}
                {sourcesChecked} live boards
              </span>
            )}
          </div>
        </form>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-6">
          {errorMsg && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-[#BE123C]">
              {errorMsg}
            </div>
          )}

          {!hasSearched ? (
            <div className="py-12 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                Ready to scan live Greenhouse, Ashby &amp; remote job feeds
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                Pick any result to run a full 1–5 honest A–H Fit Scorecard against your Master Resume before spending a single minute applying.
              </p>
              {onOpenLinkedInImport && (
                <p className="mt-4 text-xs text-slate-500">
                  Browsing LinkedIn Jobs instead?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLinkedInImport();
                    }}
                    className="font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Save jobs with the YouDoYou LinkedIn Chrome Extension
                  </button>
                </p>
              )}
            </div>
          ) : searching ? (
            <div className="flex flex-col items-center justify-center py-14 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-[#1D4ED8]" />
              <p className="mt-3 font-medium">
                Scanning live employer ATS boards in parallel...
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No live matches for &ldquo;{query}&rdquo;
              {location ? ` in ${location}` : ""}
              {remoteOnly ? " (remote only)" : ""}. Try a broader title like{" "}
              <strong>Architect</strong>, <strong>Engineer</strong>,{" "}
              <strong>Product</strong>, or adjust your location / Remote filter.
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
                    ? "bg-teal-50 text-[#0F766E] border-teal-200/80"
                    : hit.matchScoreHint >= 52
                    ? "bg-blue-50 text-[#1D4ED8] border-blue-200/80"
                    : "bg-slate-100 text-slate-700 border-slate-200";
                return (
                  <article
                    key={hit.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-slate-300 hover:shadow-sm sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-slate-900">
                          {hit.title}
                        </h3>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${scoreStyle}`}
                        >
                          {hit.matchScoreHint}% match
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-600">
                          {hit.sourceName || hit.sourceAts}
                        </span>
                        {hit.isRemote && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <Globe className="h-2.5 w-2.5" />
                            Remote
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          {hit.company}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {hit.location}
                        </span>
                        {hasSalary && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                            <DollarSign className="h-3.5 w-3.5" />
                            {hit.salaryRange.replace(/^\$/, "")}
                          </span>
                        )}
                        {hit.publishedAt && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Calendar className="h-3 w-3" />
                            {hit.publishedAt}
                          </span>
                        )}
                      </div>

                      {hit.snippet && (
                        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">
                          {hit.snippet}
                        </p>
                      )}

                      {hit.matchedTerms.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Matched:
                          </span>
                          {hit.matchedTerms.map((term) => (
                            <span
                              key={term}
                              className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700"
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
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        View
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        disabled={isEvaluating || busyThis}
                        onClick={() => void handleEvaluate(hit)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {busyThis ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Scoring...
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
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
