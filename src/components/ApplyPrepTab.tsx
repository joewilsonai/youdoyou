"use client";

import { useState } from "react";
import { ArrowLeft, Check, Copy, Download, ExternalLink, FileText, Mail, Plus, Search } from "lucide-react";
import { companyBrief } from "@/lib/company-brief";
import { letterFields, letterRequirements, type LetterField } from "@/lib/letter-requirements";
import { applicationCopy, personalReason } from "@/lib/application-copy";
import { exportCareerOpsKitZip } from "@/lib/career-ops-export";
import { buildResumeFilename, renderAtsCvHtml } from "@/lib/cv-renderer";
import { navigationUrl, needsDirectApplyLookup, type DirectApplySearchResult } from "@/lib/direct-apply-utils";
import { assessResumeEvidence } from "@/lib/resume-evidence";
import { jobFitLabel, needsFitReview, WARMTH_META } from "@/lib/workspace-utils";
import type { ApplicationWorkspace, CvTemplateId, MasterResume, SubmitChecklist } from "@/lib/types";
import { JobFlowHeading } from "./JobFlowHeading";
import type { StoredAiSettings } from "@/lib/storage";
import { ReviewReason } from "./ReasonReview";
import { ApplicationCopy } from "./ApplicationCopy";
import { JobRelationshipJournal } from "./JobRelationshipJournal";

interface ApplyPrepTabProps {
  aiSettings?: StoredAiSettings;
  master: MasterResume;
  workspace: ApplicationWorkspace;
  template: CvTemplateId;
  isFindingDirectAuto?: boolean;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  onFindDirectLink: (ws: ApplicationWorkspace) => Promise<DirectApplySearchResult | null>;
  onGoTracker: () => void;
  onGoTailor: () => void;
  onAddJob: () => void;
}

const CHECKLIST_ITEMS: Array<{ key: keyof SubmitChecklist; label: string }> = [
  { key: "reviewedScorecard", label: "I checked the fit, gaps and warning signs." },
  { key: "verifiedZeroFabrications", label: "I checked the skills, numbers and claims in my resume." },
  { key: "checkedAtsLint", label: "I checked the layout and my downloaded file." },
  { key: "reviewedCoverNote", label: "I checked the form’s requirements and reviewed any letter or answers." },
  { key: "readyToPressSubmitMyself", label: "I’ll submit the application myself." },
];

type Format = "pdf" | "docx" | "html" | "zip";

function CopyButton({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState("");
  return (
    <div className="flow-inline">
      <button type="button" className="flow-button" aria-label={"Copy " + label} onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setMessage("Copied");
        } catch {
          setMessage("Select the text and copy it manually.");
        }
      }}>
        {message === "Copied" ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
        {message === "Copied" ? "Copied" : "Copy"}
      </button>
      <span role="status" className={message === "Copied" ? "sr-only" : "flow-note"}>{message}</span>
    </div>
  );
}

function Interview({ workspace }: { workspace: ApplicationWorkspace }) {
  const company = companyBrief(workspace);
  const { starStories, redFlagQuestionsToAsk, likelyPushback } = workspace.evaluation.blockF_interview;
  const [expanded, setExpanded] = useState<number[]>([0]);
  const all = expanded.length === starStories.length;
  return (
    <details className="flow-fold">
      <summary>Interview prep and questions to ask</summary>
      {company.topics.length > 0 && <section className="company-brief">
        <h3>Questions for this team</h3>
        {company.topics.map(item => <article key={item.topic}>
          <strong>{item.topic}</strong>
          <p className="flow-note">{company.page?.topics.includes(item) ? company.page.url.hostname : "Job posting"} · {item.excerpt}</p>
          <p>Practice · {item.question}</p>
          <p>Ask the team · {item.interview}</p>
        </article>)}
      </section>}
      {starStories.length > 1 && (
        <button type="button" className="flow-link" onClick={() => setExpanded(all ? [] : starStories.map((_, i) => i))}>
          {all ? "Collapse all" : "Expand all"}
        </button>
      )}
      {starStories.map((story, i) => (
        <article key={i} className="flow-gap">
          <p className="flow-note">{story.sourceRole}</p>
          <button type="button" className="flow-link text-left" aria-expanded={expanded.includes(i)}
            onClick={() => setExpanded(expanded.includes(i) ? expanded.filter(n => n !== i) : [...expanded, i])}>
            {story.question}
          </button>
          {expanded.includes(i) ? (
            <dl className="flow-list">
              <dt>Situation</dt><dd>{story.situation}</dd>
              <dt>Task</dt><dd>{story.task}</dd>
              <dt>Action</dt><dd>{story.action}</dd>
              <dt>Result</dt><dd>{story.result}</dd>
            </dl>
          ) : <p>{story.result}</p>}
        </article>
      ))}
      <div className="flow-grid">
        <section><h3 className="font-semibold">Questions for the employer</h3>{redFlagQuestionsToAsk.map((q, i) => <p key={i}>{q}</p>)}</section>
        <section><h3 className="font-semibold">Questions to prepare for</h3>{likelyPushback.map((q, i) => <p key={i}>{q}</p>)}</section>
      </div>
    </details>
  );
}

function LetterPanel({ workspace, value, setField, saveReason, download, busy, aiSettings }: {
  aiSettings?: StoredAiSettings;
  workspace: ApplicationWorkspace; value: string; setField: (field: LetterField) => void;
  saveReason: (text: string) => void;
  download: (format: "docx" | "pdf") => void; busy: boolean;
}) {
  const saved = personalReason(workspace);
  const [reason, setReason] = useState(saved);
  const field = workspace.letterField ?? "unknown";
  const topic = companyBrief(workspace).page?.topics[0];
  const advice = letterRequirements(workspace.job.rawText, field);
  const { id: jobId, company, title } = workspace.job;
  const clean = personalReason({job:workspace.job,letterReason:{jobId,company,title,text:reason}});
  const invalid = !!reason.trim() && !clean;
  return <section className="flow-letter-panel" aria-label="Cover letter">
    <div className="flow-between">
      <h2><Mail size={23} aria-hidden="true" /> Cover letter</h2>
      <select className="flow-select" aria-label="What does the application form ask for?" value={field}
        onChange={e => setField(e.target.value as LetterField)}>
        {Object.entries(letterFields).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <p role="status" className={advice.conflict ? "flow-warn" : "flow-note"}>{advice.message}</p>
    {advice.allowDraft && (value ? <>
      <details className="flow-letter">
        <summary>{saved ? "Edit your reason for applying" : "Add why you want this job"}</summary>
        <label htmlFor="letter-reason">What made you stop scrolling? Write one sentence in your own words.</label>
        {topic && <p className="flow-note">From your company research · {topic.excerpt}</p>}
        <textarea id="letter-reason" rows={3} maxLength={360} autoComplete="off" aria-invalid={invalid}
          value={reason} onChange={e => setReason(e.target.value.replace(/[\r\n]+/g," "))} />
        <ReviewReason key={JSON.stringify([jobId, company, title, field, aiSettings?.mode, aiSettings?.provider])}
          settings={aiSettings} demo={!!workspace.isDemo} change={setReason} company={company} title={title} sentence={clean} />
        {invalid && <p role="alert">Check the text. Use a plain sentence about why you want this job.</p>}
        <div className="flow-inline">
          <button type="button" className="flow-button" disabled={invalid || saved === clean}
            onClick={() => {saveReason(clean);setReason(clean);}}>{!clean && saved ? "Remove my sentence" : saved ? "Update letter" : "Add to letter"}</button>
          {reason !== saved && <button type="button" className="flow-link" onClick={() => setReason(saved)}>Cancel</button>}
        </div>
      </details>
      {reason !== saved && <span className="flow-note">Unsaved changes stay out of copies and downloads.</span>}
      <details className="flow-letter">
        <summary>Read letter · {value.length.toLocaleString("en-US")} characters</summary>
        <p className="whitespace-pre-wrap select-text">{value}</p>
        <p className="flow-note">Check every detail, follow the employer’s instructions on AI and answer every prompt.</p>
      </details>
      <div className="flow-inline">
        <CopyButton key={value} label="cover letter" value={value} />
        {(["docx","pdf"] as const).map(format => <button key={format} type="button" className="flow-button"
          aria-label={"Download cover letter as " + (format === "pdf" ? "PDF" : "Word")}
          disabled={busy} onClick={() => download(format)}>
          <Download size={17} aria-hidden="true" /> {format === "pdf" ? "PDF" : "Word"}
        </button>)}
      </div>
    </> : <p className="flow-note">Add a role, employer and a work example to your master resume to draft a letter.</p>)}
  </section>;
}

export function ApplyPrepTab(props: ApplyPrepTabProps) {
  const { workspace, master, onGoTailor } = props;
  if (workspace.resumePending || assessResumeEvidence(master, workspace.tailored).length > 0) {
    return (
      <section className="flow-screen">
        <p role="alert">Finish reviewing your resume to continue.</p>
        <button type="button" className="flow-button" onClick={onGoTailor}>Review my resume</button>
      </section>
    );
  }
  return <SendMaterials {...props} />;
}

function SendMaterials({
  master, workspace, template, isFindingDirectAuto, onUpdateWorkspace, aiSettings,
  onFindDirectLink, onGoTracker, onGoTailor, onAddJob,
}: ApplyPrepTabProps) {
  const { job, evaluation, checklist, tailored, relationship, isDemo } = workspace;
  const { coverNote, outreachMessage, applicationQuestions } = evaluation.blockH_application;
  const { coverLetter } = applicationCopy(master, workspace);
  const [unlock, setUnlock] = useState(false);
  const [busy, setBusy] = useState<Format | null>(null);
  const [notice, setNotice] = useState("");
  const [finding, setFinding] = useState(false);
  const [result, setResult] = useState<DirectApplySearchResult | null>(null);
  const original = navigationUrl(job.url);
  const direct = navigationUrl(job.directApplyUrl);
  const target = direct ?? original;
  const fallback = navigationUrl(result?.googleFallbackUrl);
  const searching = finding || isFindingDirectAuto;
  const filename = buildResumeFilename(master.fullName, job);
  const checked = CHECKLIST_ITEMS.filter(item => checklist[item.key]).length;
  const mark = (trackerStatus: ApplicationWorkspace["trackerStatus"]) => {
    onUpdateWorkspace({ ...workspace, trackerStatus, updatedAt: new Date().toISOString() });
    onGoTracker();
  };

  async function find() {
    if (searching || isDemo) return;
    setFinding(true);
    try { setResult(await onFindDirectLink(workspace)); } finally { setFinding(false); }
  }

  async function download(format: Format, letter = false) {
    if (letter && !coverLetter) return;
    if (busy || workspace.resumePending || assessResumeEvidence(master, tailored).length > 0) return;
    setBusy(format);
    setNotice("");
    try {
      const blob = letter && (format === "docx" || format === "pdf")
        ? await (await import("@/lib/resume-documents")).letterDocument(coverLetter, format)
        : format === "zip" ? await exportCareerOpsKitZip(master, workspace, template)
        : format === "html" ? new Blob([renderAtsCvHtml(master, tailored, template, job)], { type: "text/html" })
        : await (await import("@/lib/resume-documents")).resumeDocument(master, tailored, format);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (letter ? filename.replace(/_Resume$/i, "") + "_Cover_Letter" : filename) + "." + format;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      setNotice("Download requested for " + a.download + ".");
    } catch {
      setNotice(format === "pdf" ? "Couldn’t prepare the PDF. Try Word to preserve all characters."
        : "Couldn’t prepare that file. Your edits are still here. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function file(format: Format, label: string) {
    return (
      <button type="button" className="flow-button" disabled={!!busy} onClick={() => void download(format)}
        aria-label={label.startsWith("Download") ? label : "Download " + label}>
        <Download size={17} aria-hidden="true" /> {busy === format ? "Preparing…" : label}
      </button>
    );
  }

  return (
    <section className="flow-screen">
      <JobFlowHeading context={"Ready for " + job.company}>Send it.</JobFlowHeading>
      <p className="flow-subtitle">You press submit. We never do.</p>
      <div className="flow-delivery">
        <div className="flow-between">
          <h2><FileText size={23} aria-hidden="true" /> Resume</h2>
          <div className="flow-inline">{file("docx", "Word")}{file("pdf", "PDF")}</div>
        </div>
        <LetterPanel aiSettings={aiSettings} workspace={workspace} value={coverLetter} busy={!!busy} download={format => void download(format, true)}
          saveReason={text => onUpdateWorkspace({ ...workspace, updatedAt: new Date().toISOString(),
            letterReason: text ? { jobId: job.id, company: job.company, title: job.title, text } : undefined,
            checklist: { ...checklist, reviewedCoverNote: false } })}
          setField={letterField => onUpdateWorkspace({ ...workspace, letterField, updatedAt: new Date().toISOString(),
            checklist: { ...checklist, reviewedCoverNote: false } })} />
      </div>
      <p role="status" className="flow-note">{notice}</p>
      {evaluation.blockG_legitimacy.trustLevel === "high_risk" && (
        <p className="flow-warning">Check this opening with the employer before sharing personal details.</p>
      )}
      {job.livenessStatus === "closed" && <p className="flow-warning">This posting appears to be closed.</p>}
      {isDemo ? <p className="flow-note">This is a fictional practice job. There’s no application to submit.</p>
        : target && <p className="flow-note">Opens {target.hostname} in a new tab.</p>}
      <div className="flow-actions">
        {isDemo ? (
          <button type="button" className="flow-primary" onClick={onAddJob}><Plus size={18} aria-hidden="true" /> Add a real job</button>
        ) : target ? (
          <a className="flow-primary" href={target.href} target="_blank" rel="noreferrer">
            Open the application <ExternalLink size={18} aria-hidden="true" />
          </a>
        ) : (
          <button type="button" className="flow-primary" disabled={searching} onClick={() => void find()}>
            <Search size={18} aria-hidden="true" /> {searching ? "Looking…" : "Find the application"}
          </button>
        )}
        <button type="button" className="flow-button" onClick={onGoTailor}><ArrowLeft size={17} aria-hidden="true" /> Back</button>
        {!isDemo && target && !direct && needsDirectApplyLookup(job.url) && (
          <button type="button" className="flow-link" disabled={searching} onClick={() => void find()}>
            {searching ? "Looking…" : "Find the employer’s link"}
          </button>
        )}
      </div>
      {result && !direct && <p role="status" className="flow-note">{result.note}</p>}

      <div className="flow-more">
        {!isDemo && (
          <details key={result ? "searched" : "initial"} open={result && !direct ? true : undefined} className="flow-fold">
            <summary>Posting links and other matches</summary>
            <p>{[job.title, job.location, job.salaryRange].filter(Boolean).join(" · ")}</p>
            {direct && <p className="flow-note">Found on {job.directApplySource || direct.hostname}</p>}
            {original && <a className="flow-link" href={original.href} target="_blank" rel="noreferrer">Original posting on {original.hostname}</a>}
            <button type="button" className="flow-button" disabled={searching} onClick={() => void find()}>
              {searching ? "Looking…" : "Search for a direct link"}
            </button>
            {result && direct && <p>{result.note}</p>}
            {result?.candidates.map(candidate => {
              const link = navigationUrl(candidate.url);
              if (!link) return null;
              return (
                <div className="flow-between" key={candidate.url}>
                  <a className="flow-link" href={link.href} target="_blank" rel="noreferrer">{link.hostname} · {candidate.title}</a>
                  {target?.href !== link.href && (
                    <button type="button" className="flow-button" onClick={() => {
                      const now = new Date().toISOString();
                      onUpdateWorkspace({ ...workspace, updatedAt: now, job: {
                        ...job, directApplyUrl: link.href, directApplySource: link.hostname, directApplyCheckedAt: now,
                      } });
                    }}>Use link</button>
                  )}
                </div>
              );
            })}
            {fallback && <a className="flow-link" href={fallback.href} target="_blank" rel="noreferrer">Search for this job on {fallback.hostname}</a>}
          </details>
        )}
        <details className="flow-fold flow-extra">
          <summary>Checklist, LinkedIn profile, interview prep and more</summary>
          <details className="flow-fold">
            <summary>My application checklist ({checked}/{CHECKLIST_ITEMS.length})</summary>
            {CHECKLIST_ITEMS.map(item => (
              <label className="flow-check" key={item.key}>
                <input type="checkbox" checked={checklist[item.key]} onChange={() => onUpdateWorkspace({
                  ...workspace, checklist: { ...checklist, [item.key]: !checklist[item.key] }, updatedAt: new Date().toISOString(),
                })} />{item.label}
              </label>
            ))}
            {workspace.trackerStatus === "applied" ?
              <button type="button" className="flow-button" onClick={onGoTracker}>Applied · View in tracker</button> :
              <button type="button" className="flow-button" onClick={() => mark("applied")}>I submitted it · Mark applied</button>}
          </details>
          <details className="flow-fold">
            <summary>Short note, outreach and form answers</summary>
            {(!evaluation.applyThresholdMet || needsFitReview(evaluation)) && !unlock ? (
              <>
                <p>{jobFitLabel(workspace)}. Review the gaps before using the extra drafts.</p>
                <div className="flow-inline">
                  <button type="button" className="flow-button" onClick={() => mark("skipped")}>Skip this job</button>
                  <button type="button" className="flow-button" onClick={() => setUnlock(true)}>Show drafts anyway</button>
                </div>
              </>
            ) : (
              <>
                <div className="flow-between"><label htmlFor="short-note">Short note for application forms</label>
                  <CopyButton key={coverNote} label="short note" value={coverNote} /></div>
                <textarea id="short-note" rows={5} value={coverNote} onChange={e => onUpdateWorkspace({
                  ...workspace, evaluation: { ...evaluation, blockH_application: { ...evaluation.blockH_application, coverNote: e.target.value } },
                })} />
                <div className="flow-between"><strong>Message for the hiring manager</strong><CopyButton label="message" value={outreachMessage} /></div>
                <p>{outreachMessage}</p>
                {applicationQuestions.map((qa, i) => (
                  <article key={i} className="flow-gap">
                    <div className="flow-between"><strong>{qa.question}</strong><CopyButton label={"answer " + (i + 1)} value={qa.answer} /></div>
                    <p>{qa.answer}</p>
                  </article>
                ))}
              </>
            )}
          </details>
          <Interview workspace={workspace} />
          <details className="flow-fold">
            <summary>Contacts, referrals and activity</summary>
            {relationship && relationship.warmth !== "cold" && (
              <p>{WARMTH_META[relationship.warmth].label} · Consider checking in before applying. {relationship.routingNote}</p>
            )}
            <JobRelationshipJournal workspace={workspace} onUpdateWorkspace={onUpdateWorkspace} sections="relationship" />
            <JobRelationshipJournal workspace={workspace} onUpdateWorkspace={onUpdateWorkspace} sections="journal_and_timeline" />
          </details>
          <details className="flow-fold">
            <summary>Other file formats and the full application folder</summary>
            <div className="flow-between"><span>{filename}.pdf</span><CopyButton label="PDF filename" value={filename + ".pdf"} /></div>
            <p className="flow-note my-3">The zip includes personal files for your records. It contains your master resume, profile, score report, web resume, {coverLetter ? "letter, " : ""}notes and interview prep.</p>
            <div className="flow-inline">{file("html", "Download HTML")}{file("zip", "Download .zip")}</div>
          </details>
          <ApplicationCopy workspace={workspace} master={master} />
        </details>
      </div>
    </section>
  );
}
