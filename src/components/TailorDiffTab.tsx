"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Pencil, Plus } from "lucide-react";
import { confirmationOptions, type Confirmation } from "@/lib/confirm-facts";
import { runAtsLint } from "@/lib/ats-lint";
import { renderAtsCvHtml } from "@/lib/cv-renderer";
import type { ApplicationWorkspace, CvTemplateId, MasterResume, TailoredResumeResult, WorkspaceRefreshScope } from "@/lib/types";
import { JobFlowHeading } from "./JobFlowHeading";
import { ResumeFeedback } from "./ResumeFeedback";
import { CompanyExample } from "./CompanyBrief";
import { ResumeReader } from "./ResumeReader";
import { forgottenFact, inDraft, restoreMaster, sameRole } from "./resume-review";

export interface LiveEditMasterSyncPayload {
  confirmedKeys?: string[];
  section: Confirmation["kind"] | "all";
  text?: string;
  company?: string;
  role?: string;
  expId?: string;
  tailored: TailoredResumeResult;
}

interface TailorDiffTabProps {
  master: MasterResume;
  workspace: ApplicationWorkspace;
  template: CvTemplateId;
  isMasterStale?: boolean;
  isRefreshing?: boolean;
  onChangeTemplate: (t: CvTemplateId) => void;
  onGoApply: () => void;
  onBack: () => void;
  onEditMaster: () => void;
  onRefreshWorkspace: (scope: WorkspaceRefreshScope, userNote?: string) => Promise<void>;
  onUpdateTailored: (nextTailored: TailoredResumeResult) => void;
  onSaveLiveEditToMaster: (payload: LiveEditMasterSyncPayload) => void;
}

function SelectFacts({ pending, onSave }: { pending: Confirmation[]; onSave: (keys: string[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const current = pending.filter(entry => selected.includes(entry.key)).map(entry => entry.key);
  return (
    <>
      <button type="button" className="flow-button" onClick={() => {
        setSelected([]);
        dialog.current?.showModal();
      }}>Choose edits to save ({pending.length})</button>
      <dialog ref={dialog} aria-labelledby="review-title" className="flow-dialog">
        <h2 id="review-title" className="text-xl font-semibold">Choose what to keep for future jobs</h2>
        <p className="flow-note my-3">
          Check only the lines you can confirm. A checked headline or summary replaces the original.
          Unchecked lines stay in this draft.
        </p>
        {pending.map(entry => (
          <label key={entry.key} className="flow-check border-t border-hairline py-3">
            <input type="checkbox" checked={current.includes(entry.key)}
              onChange={e => setSelected(e.target.checked ? [...current, entry.key] : current.filter(k => k !== entry.key))} />
            <span><strong className="flow-accent block">{entry.label}</strong>{entry.text}</span>
          </label>
        ))}
        <div className="flow-inline">
          <button type="button" className="flow-button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="flow-primary" disabled={!current.length} onClick={() => {
            if (!current.length) return;
            dialog.current?.close();
            onSave(current);
          }}>Save selected ({current.length})</button>
        </div>
      </dialog>
    </>
  );
}

export function TailorDiffTab({
  master, workspace, template, isMasterStale, isRefreshing,
  onChangeTemplate, onGoApply, onBack, onEditMaster, onRefreshWorkspace,
  onUpdateTailored, onSaveLiveEditToMaster,
}: TailorDiffTabProps) {
  const { tailored: draft, job } = workspace;
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [forgot, setForgot] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState(false);
  const [target, setTarget] = useState<string | undefined>();
  const reader = useRef<HTMLDivElement>(null);
  const roles = draft.experience.filter(e => sameRole(master, e));
  const selectedRole = target ?? roles[0]?.id ?? "";
  const destination = roles.find(role => role.id === selectedRole);
  const destinationName = destination
    ? [destination.role, destination.company, destination.dates, destination.location].filter(Boolean).join(" · ")
    : selectedRole ? "Choose a role" : "Skills";
  const html = useMemo(() => renderAtsCvHtml(master, draft, template, job), [master, draft, template, job]);
  // Match the actual export boundary. An unsaved note alone cannot unlock a file.
  const lint = useMemo(() => runAtsLint(master, draft, html), [master, draft, html]);
  const issues = (lint.flaggedItems || []).flatMap(item => item.locations);
  // A cleared or previously saved empty row still needs cleanup, but is not a claim.
  const flags = issues.filter(f => !(f.section === "experience" && f.bulletIdx != null && !f.excerpt.trim()));
  const hasEmptyRows = issues.length > flags.length;
  const duplicate = inDraft(draft, selectedRole || null, forgot);
  const pending = useMemo(() => confirmationOptions(master, draft), [master, draft]);
  const blocked = Boolean(issues.length || workspace.resumePending || isRefreshing || (forgot.trim() && !duplicate));
  const jumpToQuestion = () => {
    const first = reader.current?.querySelector<HTMLElement>("[data-review-question]");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "center" });
  };

  function keep(entry: Confirmation, tailored = draft) {
    const role = tailored.experience.find(e => e.id === entry.roleId);
    onSaveLiveEditToMaster({
      section: entry.kind, text: entry.text, expId: entry.roleId,
      company: role?.company, role: role?.role, tailored,
    });
  }

  if (workspace.resumePending) {
    return <section className="flow-screen"><p role="status">Finish making your resume before reviewing it.</p>
      <button type="button" className="flow-button" onClick={onBack}>Back</button>
    </section>;
  }

  return (
    <section className="flow-screen flow-review">
      <div className="flow-between">
        <JobFlowHeading context={"Your resume for " + job.company}>Is this all true?</JobFlowHeading>
        <button type="button" className="flow-button" aria-pressed={editing} disabled={isRefreshing}
          onClick={() => setEditing(!editing)}>
          {editing ? <Check size={17} aria-hidden="true" /> : <Pencil size={17} aria-hidden="true" />}
          {editing ? "Done editing" : "Edit resume"}
        </button>
      </div>
      <div className="flow-between my-3">
        <p className="flow-note">{editing ? "Edits go into this draft. Choose which lines to keep for future jobs."
          : "Check each line. If it’s underlined, select it to compare with your original."}</p>
        <div className="flow-inline">
          <a className="flow-link" href="#forgot">Add a fact ↓</a>
          {flags.length > 0 && <button type="button" className="flow-link flow-warn" onClick={jumpToQuestion}>
            Check {flags.length} {flags.length === 1 ? "detail" : "details"} ↓
          </button>}
        </div>
      </div>
      {isMasterStale && <p className="flow-warning">Your original resume or notes changed. Use the update options below to refresh this draft.</p>}

      <CompanyExample workspace={workspace} master={master} />
      <fieldset disabled={isRefreshing} className="min-w-0">
        <legend className="sr-only">Review your resume</legend>
        <div ref={reader}>
          <ResumeReader key={editing ? "edit" : "read"} master={master} draft={draft} flags={flags} pending={pending} editing={editing}
            update={onUpdateTailored} keep={keep} editMaster={onEditMaster} />
        </div>
        <form className="flow-forgot" onSubmit={event => {
          event.preventDefault();
          if (isRefreshing) return;
          const addition = forgottenFact(master, draft, selectedRole || null, forgot);
          if ("error" in addition) {
            if (addition.duplicate) setForgot("");
            setNotice(addition.error);
            return;
          }
          onUpdateTailored(addition.draft);
          if (addition.option) keep(addition.option, addition.draft);
          setForgot("");
          const added = selectedRole
            ? addition.draft.experience.find(role => role.id === selectedRole)?.bullets.at(-1)
            : addition.draft.coreCompetencies.at(-1);
          const confirmation = !addition.option ? "Restored from My resume."
            : workspace.isDemo ? "Added to this practice resume."
            : "Added to this draft and My resume.";
          setNotice(confirmation + " “" + added + "”");
        }}>
          <label htmlFor="forgot" className="font-semibold">Add something you forgot</label>
          <div className="flow-inline">
            <label className="flow-select">
              <span className="flow-selection" aria-hidden="true">{destinationName}</span>
              <select value={selectedRole} aria-label="Where to save this fact" onChange={e => { setTarget(e.target.value); setNotice(""); }}>
                {selectedRole && !destination && <option value={selectedRole} disabled>Choose a role</option>}
                {roles.map(role => <option key={role.id} value={role.id}>
                  {[role.role, role.company, role.dates, role.location].filter(Boolean).join(" · ")}
                </option>)}
                <option value="">Skills</option>
              </select>
            </label>
            <input type="text" id="forgot" className="scroll-mt-40" value={forgot} aria-describedby="forgot-note"
              placeholder={selectedRole ? "What did you do in this role?" : "Which skill did you use?"}
              onChange={e => { setForgot(e.target.value); setNotice(""); }} />
            <button type="submit" className="flow-button"><Plus size={18} aria-hidden="true" /> Add it</button>
            {forgot && <button type="button" className="flow-link" onClick={() => {
              setForgot("");
              setNotice("Canceled. Your resumes haven’t changed.");
            }}>Cancel addition</button>}
          </div>
          <p id="forgot-note" role="status" className="flow-note">
            {duplicate ? "That’s already in this resume. There’s no need to add it again." : notice || (workspace.isDemo ? "Adds to this practice resume and its original."
              : "Adds only what you type to this draft and your master resume.")}
          </p>
        </form>
      </fieldset>

      <div className="flow-actions">
        <button className="flow-primary" type="button" disabled={blocked} aria-describedby={blocked ? "review-status" : undefined}
          onClick={() => { if (!blocked) onGoApply(); }}>Yes, it’s all true <ArrowRight size={18} aria-hidden="true" /></button>
        <button type="button" className="flow-button" disabled={isRefreshing} onClick={onBack}><ArrowLeft size={17} aria-hidden="true" /> Back</button>
        {flags.length > 0 && <button type="button" className="flow-link" onClick={jumpToQuestion}>Go to first question</button>}
        {hasEmptyRows && <button type="button" className="flow-link" disabled={isRefreshing} onClick={() => onUpdateTailored({
          ...draft, experience: draft.experience.map(role => ({ ...role, bullets: role.bullets.filter(text => text.trim()) })),
        })}>Remove empty bullets</button>}
      </div>
      <p role="status" id="review-status" className="flow-note">
        {isRefreshing ? "Updating your resume…" : flags.length ? "Confirm, edit or remove the highlighted details to continue."
          : hasEmptyRows ? "Finish or remove empty bullets to continue."
          : forgot.trim() && !duplicate ? "Add your new detail or cancel the addition to continue." : "Next, download Word or PDF and review your cover letter."}
      </p>

      <div className="flow-more">
        {pending.length > 0 && (
          <details className="flow-fold">
            <summary>Keep selected edits in my master resume</summary>
            <SelectFacts pending={pending} onSave={confirmedKeys => onSaveLiveEditToMaster({ section: "all", tailored: draft, confirmedKeys })} />
          </details>
        )}
        <details className="flow-fold">
          <summary>Original changes and sources ({draft.diffs.length})</summary>
          <p className="flow-note">These are the changes from when this resume was made, before any edits you added.</p>
          {draft.diffs.map((diff, i) => (
            <section key={diff.id + i} className="flow-section">
              <h3 className="font-semibold">{[diff.section, diff.role, diff.kind].filter(Boolean).join(" · ")}</h3>
              <dl className="flow-list">
                <dt>Original</dt><dd>{diff.before || "No previous text."}</dd>
                <dt>Draft</dt><dd>{diff.after || "Left out of this version."}</dd>
                <dt>Why</dt><dd>{diff.reason}</dd>
                <dt>Source</dt><dd>{diff.verifiedSource}</dd>
              </dl>
            </section>
          ))}
        </details>
        <details className="flow-fold" onToggle={e => setPreview(e.currentTarget.open)}>
          <summary>Preview and formatting checks ({lint.passed}/{lint.total})</summary>
          <label className="flow-inline">Web version
            <select value={template} onChange={e => onChangeTemplate(e.target.value as CvTemplateId)}>
              <option value="modern">Modern</option><option value="executive">Executive</option><option value="compact">Compact</option>
            </select>
          </label>
          <p className="flow-note mt-2">Word and PDF use their own layout.</p>
          {preview && <iframe title="Web resume preview" sandbox="" srcDoc={html} className="mt-4 h-[65vh] w-full rounded-lg" />}
          <div className="flow-grid">
            {lint.findings.map(finding => (
              <div key={finding.id}>
                <strong className={finding.status === "pass" ? "flow-good" : "flow-warn"}>
                  {finding.status === "pass" ? "Passed" : "Check"} · {finding.rule}
                </strong>
                <p className="flow-note">{finding.detail}</p>
              </div>
            ))}
          </div>
        </details>
        <details className="flow-fold">
          <summary>Update this draft or start over</summary>
          <p className="flow-note">Updating replaces this draft. Save any new facts you want to keep first.</p>
          <label>What should the new version emphasize?
            <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <div className="flow-inline">
            <button type="button" className="flow-button" disabled={isRefreshing}
              onClick={() => void onRefreshWorkspace("resume_only", note.trim() || undefined)}>Update resume only</button>
            <button type="button" className="flow-button" disabled={isRefreshing}
              onClick={() => void onRefreshWorkspace("delta_rescore", note.trim() || undefined)}>Score again and update resume</button>
            <button type="button" className="flow-link" disabled={isRefreshing} onClick={() => {
              if (!window.confirm("Replace this draft with the current master resume? Unsaved draft edits will be lost.")) return;
              onUpdateTailored(restoreMaster(master));
              setEditing(false);
            }}>Restore master version</button>
          </div>
        </details>
      </div>
      {!workspace.isDemo && <ResumeFeedback workspaceId={workspace.id} lastRefreshedAt={workspace.lastRefreshedAt} />}
    </section>
  );
}
