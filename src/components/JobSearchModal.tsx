"use client";

import React, { useState } from "react";
import {
  ExternalLink,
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
  onEvaluateHit: (job: JobPosting) => Promise<void>;
  isEvaluating: boolean;
}

export function JobSearchModal({
  open,
  master,
  onClose,
  onEvaluateHit,
  isEvaluating,
}: JobSearchModalProps) {
  const defaultQuery =
    master?.targetRoles?.[0] || master?.headline?.split("·")[0]?.trim() || "";
  const [query, setQuery] = useState(defaultQuery);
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
    try {
      await onEvaluateHit({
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
      onClose();
    } finally {
      setEvaluatingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="modal-enter flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Search Live Open Jobs
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Queries direct employer Greenhouse &amp; Ashby ATS boards plus live remote tech feeds—ranked against your Master Resume &amp; YouDoYouCanvas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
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
              placeholder="Location (optional)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 sm:w-44 focus:border-[#1D4ED8] focus:outline-none"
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

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={remoteOnly}
                onChange={(e) => setRemoteOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#1D4ED8]"
              />
              Remote roles only
            </label>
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
              <p className="mt-1 text-xs text-slate-500">
                Pick any result to run a full 1–5 honest A–H Fit Scorecard against your Master Resume before spending a single minute applying.
              </p>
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
              No live matches for &ldquo;{query}&rdquo;. Try a broader title like{" "}
              <strong>Architect</strong>, <strong>Engineer</strong>,{" "}
              <strong>Product</strong>, or uncheck Remote only.
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((hit) => {
                const busyThis = evaluatingId === hit.id;
                return (
                  <article
                    key={hit.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4 transition hover:border-slate-300 hover:bg-white sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-slate-900">
                          {hit.title}
                        </span>
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700">
                          {hit.sourceAts}
                        </span>
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F766E]">
                          {hit.matchScoreHint}% keyword fit
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <strong className="text-slate-800">{hit.company}</strong>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {hit.location}
                        </span>
                        <span>{hit.salaryRange}</span>
                      </div>

                      {hit.snippet && (
                        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">
                          {hit.snippet}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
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
