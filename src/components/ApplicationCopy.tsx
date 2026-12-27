"use client";

import { useState } from "react";
import { ChevronDown, Copy, Download, FileText } from "lucide-react";
import { applicationCopy } from "../lib/application-copy";
import type { ApplicationWorkspace, MasterResume } from "../lib/types";

const pieces = [
  { id: "coverLetter", label: "Cover letter", filename: "cover-letter" },
  { id: "headline", label: "LinkedIn headline", filename: "linkedin-headline" },
  { id: "about", label: "LinkedIn About", filename: "linkedin-about" },
] as const;

export function ApplicationCopy({ master, workspace }: {
  master: MasterResume;
  workspace: ApplicationWorkspace;
}) {
  const drafts = applicationCopy(master, workspace);
  const [active, setActive] = useState<typeof pieces[number]>(pieces[0]);
  const [notice, setNotice] = useState("");
  const value = drafts[active.id];

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(active.label + " copied.");
    } catch {
      setNotice("Select the text above to copy it manually.");
    }
  }

  function save() {
    const url = URL.createObjectURL(new Blob([value + "\n"], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = active.filename + ".txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Download requested for " + link.download + ".");
  }

  return (
    <details className="studio-card group min-w-0 rounded-[18px] p-4 sm:p-5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-tone-info-ink [&::-webkit-details-marker]:hidden">
        <FileText aria-hidden="true" className="size-5 shrink-0 text-tone-info-ink" />
        <span className="flex-1 font-display text-sm font-bold text-ink-1">
          Cover letter &amp; LinkedIn profile
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-2 group-open:rotate-180" />
      </summary>
      {!value ? (
        <p className="mt-3 text-sm text-ink-2">
          Add a role, employer and one example of your work to your master résumé to create these drafts.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Choose a draft" className="mt-3 flex flex-wrap gap-1.5">
            {pieces.map((piece) => (
              <button
                key={piece.id}
                type="button"
                aria-pressed={piece.id === active.id}
                className="min-h-11 rounded-xl border border-hairline px-3 text-sm font-semibold text-ink-2 hover:bg-surface-hover aria-pressed:border-tone-info-border aria-pressed:bg-tone-info-bg aria-pressed:text-tone-info-ink"
                onClick={() => { setNotice(""); setActive(piece); }}
              >
                {piece.label}
              </button>
            ))}
          </div>
          <p className="my-3 text-sm leading-relaxed text-ink-2">
            Built from your master résumé. Review the wording before you share it.
          </p>
          <div
            role="region"
            aria-label={active.label + " draft"}
            tabIndex={0}
            className="select-text whitespace-pre-wrap rounded-xl border border-hairline bg-surface-input p-4 text-sm leading-6 text-ink-1 [overflow-wrap:anywhere]"
          >
            {value}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy} aria-label={"Copy " + active.label}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-tone-info-border bg-tone-info-bg px-4 text-sm font-semibold text-tone-info-ink hover:bg-tone-info-bg-hover">
              <Copy className="size-4" aria-hidden="true" /> Copy
            </button>
            <button type="button" onClick={save} aria-label={"Save " + active.label + " as text"}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-hairline bg-surface-well px-4 text-sm font-semibold text-ink-1 hover:bg-surface-hover">
              <Download className="size-4" aria-hidden="true" /> Save .txt
            </button>
            <span role="status" className="text-sm text-ink-2">{notice}</span>
          </div>
        </>
      )}
    </details>
  );
}
