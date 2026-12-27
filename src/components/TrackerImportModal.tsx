"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FileText, Upload, X } from "lucide-react";
import {
  findImportConflicts,
  parseApplicationsMarkdown,
  workspaceFromTrackerRow,
} from "@/lib/tracker-import";
import type { ApplicationWorkspace } from "@/lib/types";
import { TRACKER_STATUS_LABELS } from "@/lib/workspace-utils";

const MAX_FILE_BYTES = 2 * 1024 * 1024;

const CONFLICT_LABELS = {
  in_pipeline: "Already in Pipeline",
  repeated: "Repeated in file",
};

interface TrackerImportModalProps {
  workspaces: ApplicationWorkspace[];
  onClose: () => void;
  onImport: (imported: ApplicationWorkspace[]) => void;
}

export function TrackerImportModal({
  workspaces,
  onClose,
  onImport,
}: TrackerImportModalProps) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  // Rows whose tick the user changed; the rest follow the duplicate check
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const parsed = useMemo(() => parseApplicationsMarkdown(text), [text]);
  const conflicts = useMemo(
    () => findImportConflicts(parsed.rows, workspaces),
    [parsed, workspaces]
  );
  const isChosen = (index: number) =>
    (conflicts[index] === null) !== flipped.has(index);
  const chosen = parsed.rows.filter((_, index) => isChosen(index));
  const duplicateCount = conflicts.filter(Boolean).length;
  const unknownStatusCount = parsed.rows.filter((r) => !r.statusKnown).length;

  const changeText = (next: string, name = "") => {
    setText(next);
    setFileName(name);
    setFileError("");
    setFlipped(new Set());
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError(`${file.name} is over 2 MB, too big for a tracker file.`);
      return;
    }
    try {
      changeText(await file.text(), file.name);
    } catch {
      setFileError(`Could not read ${file.name}.`);
    }
  };

  const toggle = (index: number) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(index)) next.add(index);
      return next;
    });

  const setAll = (wanted: boolean) =>
    setFlipped(
      new Set(
        parsed.rows
          .map((_, index) => index)
          .filter((index) => (conflicts[index] === null) !== wanted)
      )
    );

  const handleImport = () => {
    if (chosen.length === 0) return;
    const now = new Date().toISOString();
    onImport(chosen.map((row, i) => workspaceFromTrackerRow(row, now, i)));
  };

  const hasRows = parsed.rows.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tracker-import-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ydy-modal-shell modal-enter flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[20px]"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 pt-5 pb-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id="tracker-import-title"
              className="font-display text-lg font-bold tracking-tight text-ink-1"
            >
              Import your old tracker
            </h2>
            <p className="mt-0.5 text-xs text-ink-2">
              Choose your applications.md, check the list, then add the jobs you
              want to your Pipeline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-3 transition-colors hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            aria-label="Tracker file"
            className="hidden"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {hasRows ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink-1">
                <FileText className="h-3.5 w-3.5 shrink-0 text-ink-2" />
                <span className="truncate">{fileName || "Pasted table"}</span>
                <span className="font-normal text-ink-2 tabular-nums">
                  · {parsed.rows.length} job{parsed.rows.length === 1 ? "" : "s"}{" "}
                  found
                </span>
              </span>
              <div className="flex items-center gap-3 font-semibold text-tone-info-ink">
                <button type="button" onClick={() => setAll(true)} className="hover:underline">
                  Select all
                </button>
                <button type="button" onClick={() => setAll(false)} className="hover:underline">
                  Select none
                </button>
                <button type="button" onClick={() => changeText("")} className="hover:underline">
                  {fileName ? "Use another file" : "Start over"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void readFile(e.dataTransfer.files[0]);
              }}
              className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-hairline-strong bg-surface-well px-4 py-8 text-center transition-colors hover:bg-surface-hover"
            >
              <Upload className="h-5 w-5 text-tone-info-ink" />
              <span className="text-sm font-semibold text-ink-1">
                Choose applications.md
              </span>
              <span className="text-xs text-ink-2">or drop it here</span>
            </button>
          )}

          {/* Stays while the preview shows, so a table can be typed or pasted in parts */}
          {!(hasRows && fileName) && (
            <div>
              <label
                htmlFor="tracker-import-text"
                className="text-xs font-semibold text-ink-1"
              >
                {hasRows ? "Your pasted table" : "Or paste the table"}
              </label>
              <textarea
                id="tracker-import-text"
                rows={5}
                value={text}
                onChange={(e) => changeText(e.target.value)}
                placeholder="| Date | Company | Role | Score | Status | Notes |"
                className="mt-1.5 w-full resize-y rounded-[10px] border border-hairline bg-surface-input px-3.5 py-3 font-mono text-xs leading-relaxed text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:ring-2 focus:ring-tone-info-bg focus:outline-none"
              />
            </div>
          )}

          {fileError && (
            <p role="alert" className="text-xs font-semibold text-tone-stop-ink">
              {fileError}
            </p>
          )}
          {text.trim() && !hasRows && (
            <p role="alert" className="text-xs font-semibold text-tone-stop-ink">
              {parsed.foundTable
                ? "The table has no jobs in it."
                : "No job table found. It needs a header row with Company and Role columns."}
            </p>
          )}

          {unknownStatusCount > 0 && (
            <p className="flex items-start gap-2 rounded-xl border border-tone-warn-border bg-tone-warn-bg px-3.5 py-2.5 text-xs text-tone-warn-ink">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {unknownStatusCount} job{unknownStatusCount === 1 ? " has" : "s have"}{" "}
              a status I don&apos;t recognize, so{" "}
              {unknownStatusCount === 1 ? "it comes" : "they come"} in as
              Evaluated.
            </p>
          )}

          {hasRows && (
            <ul className="divide-y divide-hairline rounded-xl border border-hairline">
              {parsed.rows.map((row, index) => {
                const conflict = conflicts[index];
                const label = TRACKER_STATUS_LABELS[row.status];
                const renamed =
                  row.statusText &&
                  row.statusText.toLowerCase() !== label.toLowerCase();
                return (
                  <li key={row.line}>
                    <label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 hover:bg-surface-hover">
                      <input
                        type="checkbox"
                        checked={isChosen(index)}
                        onChange={() => toggle(index)}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold break-words text-ink-1">
                          {row.title}
                        </span>
                        <span className="block text-xs break-words text-ink-2">
                          {row.company}
                          {row.date && ` · ${row.date.slice(0, 10)}`}
                          {row.score !== null && ` · ${row.score.toFixed(1)}/5`}
                        </span>
                        {conflict && (
                          <span className="mt-0.5 block text-[11px] font-semibold text-tone-warn-ink">
                            {CONFLICT_LABELS[conflict]}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xs font-semibold text-ink-1">
                          {label}
                        </span>
                        {renamed && (
                          <span className="block max-w-36 text-[11px] break-words text-ink-3">
                            File says {row.statusText}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          {parsed.skipped.length > 0 && (
            <details className="text-xs text-ink-2">
              <summary className="cursor-pointer font-semibold text-ink-1">
                {parsed.skipped.length} row
                {parsed.skipped.length === 1 ? "" : "s"} can&apos;t be imported
              </summary>
              <ul className="mt-2 space-y-1.5">
                {parsed.skipped.map((skip) => (
                  <li key={skip.line} className="break-words">
                    Line {skip.line}: {skip.reason}.{" "}
                    <code className="font-mono text-[11px] text-ink-3">
                      {skip.text}
                    </code>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-4 sm:px-6">
          <p className="text-xs text-ink-2">
            {duplicateCount > 0 &&
              `${duplicateCount} duplicate${
                duplicateCount === 1 ? "" : "s"
              } left unticked. Jobs you already have won't change.`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] border border-hairline bg-surface-well px-4 py-2 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={chosen.length === 0}
              onClick={handleImport}
              className="ydy-tint-btn rounded-[10px] px-4 py-2 text-xs font-semibold tabular-nums disabled:opacity-50"
            >
              {chosen.length === 0
                ? "Add jobs"
                : `Add ${chosen.length} job${chosen.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
