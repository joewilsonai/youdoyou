"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight, Check, ChevronDown, ExternalLink, Minus, X } from "lucide-react";
import {
  navigationUrl,
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import { WARMTH_META } from "@/lib/workspace-utils";
import type { ApplicationWorkspace, EvaluationReport, WorkspaceRefreshScope } from "@/lib/types";
import { CompanyBrief } from "./CompanyBrief";
import { JobFlowHeading } from "./JobFlowHeading";
import "./JobFlow.css";

interface ScorecardTabProps {
  workspace: ApplicationWorkspace;
  onCompanyPage?: (page?: ApplicationWorkspace["companyPage"]) => void;
  isMasterStale?: boolean;
  isRefreshing?: boolean;
  isFindingDirectAuto?: boolean;
  flaggedTermsCount?: number;
  onGoTailor: () => void;
  onMarkSkipped: () => void;
  onFindDirectLink?: (ws: ApplicationWorkspace) => Promise<DirectApplySearchResult | null>;
  onRefreshWorkspace?: (scope: WorkspaceRefreshScope, userNote?: string) => Promise<void>;
  onAddProofAndRescore?: (gapLabel: string, proofText: string) => Promise<void>;
}

function highlights({ job, evaluation }: ApplicationWorkspace) {
  const { blockB_matches: matches, blockC_gaps: gaps, blockG_legitimacy: risk } = evaluation;
  const strength = matches.find(row => row.status === "verified" && row.evidenceQuote)
    ?? matches.find(row => row.status === "partial" && row.evidenceQuote);
  const gap = gaps.find(row => row.severity === "high") ?? gaps[0];
  const concern = job.livenessStatus === "closed" ? "This posting appears to be closed."
    : risk.promptInjectionDetected ? "The posting tries to influence its own score. Check the opening with the employer."
    : risk.trustLevel === "high_risk" ? risk.signals[0] || "Check the employer’s own careers page before sharing personal details."
    : gap?.gap || matches.find(m => m.status !== "verified")?.requirement || risk.signals[0]
      || evaluation.blockF_interview.redFlagQuestionsToAsk[0];
  return { strength, concern };
}

function Requirements({ matches }: { matches: EvaluationReport["blockB_matches"] }) {
  const [gapsOnly, setGapsOnly] = useState(false);
  const matched = matches.filter(row => row.status === "verified").length;
  const partial = matches.filter(row => row.status === "partial").length;
  const hasGaps = matches.length > matched;
  return (
    <section className="flow-section">
      <div className="flow-between">
        <h2>What the job asks for</h2>
        {hasGaps && (
          <label className="flow-check">
            <input type="checkbox" checked={gapsOnly} onChange={e => setGapsOnly(e.target.checked)} />
            Only show gaps and partial matches
          </label>
        )}
      </div>
      <p className="flow-note">
        {matches.length ? <>{matched} matched · {partial} partial · {matches.length - matched - partial} missing</>
          : "No individual requirements were matched. Compare the posting with your resume."}
      </p>
      {matches.map((row, index) => (
        hasGaps && gapsOnly && row.status === "verified" ? null :
        <article className="flow-match" key={index}>
          <div>
            <strong className={row.status === "verified" ? "flow-good" : row.status === "partial" ? "flow-warn" : "flow-bad"}>
              {{ verified: "Match", partial: "Partial", missing: "Missing" }[row.status]}
            </strong>
            <p>{row.requirement}</p>
          </div>
          <div>
            <p>{row.evidenceQuote || "No example found in your material."}</p>
            {row.sourceRole && <p className="flow-note">{row.sourceRole}</p>}
          </div>
        </article>
      ))}
    </section>
  );
}

export function ScorecardTab({
  workspace, onCompanyPage, isMasterStale, isRefreshing, isFindingDirectAuto, flaggedTermsCount = 0,
  onGoTailor, onMarkSkipped, onFindDirectLink, onRefreshWorkspace, onAddProofAndRescore,
}: ScorecardTabProps) {
  const { job, evaluation, relationship, previousOverallScore } = workspace;
  const { overallScore, blockC_gaps: gaps, blockD_compLevel: pay, blockE_tailorPlan: plan, blockG_legitimacy: risk } = evaluation;
  const { strength, concern } = highlights(workspace);
  const [expanded, setExpanded] = useState(false);
  const [findingDirect, setFindingDirect] = useState(false);
  const [proofIndex, setProofIndex] = useState<number | null>(null);
  const original = navigationUrl(job.url);
  const direct = navigationUrl(job.directApplyUrl);
  const busy = findingDirect || isFindingDirectAuto || isRefreshing;
  const skip = evaluation.verdict === "skip" || overallScore < 2.6;
  const verdict = job.livenessStatus === "closed" ? "Likely closed."
    : risk.trustLevel === "high_risk" || risk.promptInjectionDetected ? "Check the employer first."
    : skip ? "Probably skip it." : evaluation.verdict === "strong_apply" ? "Strong fit."
    : evaluation.verdict === "stretch" ? "It’s a stretch." : "Worth a shot.";

  return (
    <section className="flow-screen">
      <JobFlowHeading context={[job.title, job.company].filter(Boolean).join(" at ")}>
        Should I apply? <span>{verdict}</span>
      </JobFlowHeading>
      <div className="flow-verdict">
        <div className="flow-score">
          <strong>{overallScore.toFixed(1)}</strong> <span>out of 5</span>
        </div>
        <div>
          <div className="flow-reason">
            {strength ? <Check className="flow-good" aria-hidden="true" /> : <Minus aria-hidden="true" />}
            <p>
              <span className="sr-only">In your favor. </span>
              {strength?.status === "partial" && <span className="flow-note">Related experience · </span>}
              {strength?.evidenceQuote || "No clear match yet. Check the requirements against your experience."}
            </p>
          </div>
          <div className="flow-reason">
            {concern ? <X className="flow-bad" aria-hidden="true" /> : <Minus aria-hidden="true" />}
            <p><span className="sr-only">Worth checking. </span>{concern || "No obvious gap came up. Double-check the posting before applying."}</p>
          </div>
        </div>
      </div>
      <div className="flow-actions">
        <button type="button" className="flow-primary" onClick={onGoTailor} disabled={busy}>
          {isRefreshing ? "Updating…" : workspace.resumePending ? "Make my resume" : "Open my resume"} <ArrowRight aria-hidden="true" size={19} />
        </button>
        <button type="button" className="flow-button" disabled={busy} onClick={onMarkSkipped}>
          Skip it
        </button>
        <button type="button" className="flow-link" aria-expanded={expanded} aria-controls="score-detail" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Hide the detail" : "Show me why"} <ChevronDown aria-hidden="true" size={17} />
        </button>
      </div>
      {isMasterStale && <p className="flow-note flow-warn">Your resume changed since this score. Open the details to score again.</p>}

      <CompanyBrief workspace={workspace} save={onCompanyPage} />
      <div id="score-detail" hidden={!expanded}>
        <section className="flow-section">
          <h2>{evaluation.verdictHeadline}</h2>
          <p>{evaluation.verdictSummary}</p>
          <p className="flow-note">{[job.location, job.salaryRange].filter(Boolean).join(" · ")}</p>
          {previousOverallScore != null && (
            <p>Previous score {previousOverallScore.toFixed(1)} → {overallScore.toFixed(1)} ({overallScore > previousOverallScore ? "+" : ""}{(overallScore - previousOverallScore).toFixed(1)})</p>
          )}
          {!workspace.resumePending && flaggedTermsCount > 0 && (
            <p className="flow-warn">{flaggedTermsCount} {flaggedTermsCount === 1 ? "detail needs" : "details need"} your review on the next screen.</p>
          )}
          <p className="flow-note">
            {WARMTH_META[relationship?.warmth || "cold"].label} · {relationship?.contacts.length || 0} contacts.
            Manage contacts on the last step.
          </p>
          <div className="flow-inline">
            {original && <a href={original.href} target="_blank" rel="noreferrer" className="flow-link">Posting on {original.hostname} <ExternalLink size={16} aria-hidden="true" /></a>}
            {direct ? <a href={direct.href} target="_blank" rel="noreferrer" className="flow-link">Employer posting on {direct.hostname} <ExternalLink size={16} aria-hidden="true" /></a>
              : !workspace.isDemo && needsDirectApplyLookup(job.url) && onFindDirectLink && (
                <button type="button" className="flow-button" disabled={busy} onClick={async () => {
                  setFindingDirect(true);
                  try { await onFindDirectLink(workspace); } finally { setFindingDirect(false); }
                }}>{findingDirect || isFindingDirectAuto ? "Looking…" : "Find the employer’s posting"}</button>
              )}
            {onRefreshWorkspace && (
              <>
                <button type="button" className="flow-button" disabled={busy} onClick={() => void onRefreshWorkspace("delta_rescore")}>
                  {workspace.resumePending ? "Score again" : "Score again and update resume"}
                </button>
                {isMasterStale && !workspace.resumePending && (
                  <button type="button" className="flow-button" disabled={busy} onClick={() => void onRefreshWorkspace("resume_only")}>Update resume only</button>
                )}
              </>
            )}
          </div>
        </section>
        <section className="flow-section">
          <h2>How the score breaks down</h2>
          <div className="flow-grid">
            {evaluation.axes.map((axis, i) => (
              <div key={i}>
                <div className="flow-between"><strong>{axis.label}</strong><span>{axis.score.toFixed(1)} / 5</span></div>
                <meter min="0" max="5" value={axis.score} aria-label={axis.label} />
                <p>{axis.note}</p>
              </div>
            ))}
          </div>
        </section>
        <Requirements matches={evaluation.blockB_matches} />
        <section className="flow-section">
          <h2>Where you might fall short</h2>
          {!gaps.length && <p>No gaps were flagged against your resume.</p>}
          {gaps.map((gap, index) => (
            <article key={index} className="flow-gap">
              <div className="flow-between">
                <strong>{gap.gap}</strong>
                <span className={gap.severity === "high" ? "flow-bad" : "flow-note"}>{gap.severity} priority</span>
              </div>
              <p>{gap.honestStrategy}</p>
              {onAddProofAndRescore && (
                <button type="button" className="flow-link" disabled={busy} aria-expanded={proofIndex === index}
                  onClick={() => setProofIndex(proofIndex === index ? null : index)}>
                  {proofIndex === index ? "Cancel" : "I have this experience"}
                </button>
              )}
              {proofIndex === index && onAddProofAndRescore && (
                <form onSubmit={async e => {
                  e.preventDefault();
                  const proof = String(new FormData(e.currentTarget).get("proof") || "").trim();
                  if (!proof || busy) return;
                  await onAddProofAndRescore(gap.gap, proof);
                  setProofIndex(null);
                }}>
                  <label>Describe what you did and for how long. Include the field and dates you can verify. Your example will be saved on your notes board.
                    <textarea name="proof" rows={3} required minLength={8} />
                  </label>
                  <button type="submit" className="flow-button" disabled={busy}>Save and score again</button>
                </form>
              )}
            </article>
          ))}
        </section>
        <div className="flow-section flow-grid">
          <section>
            <h2>Pay and responsibilities</h2>
            <dl className="flow-list">
              <dt>Level</dt><dd>{pay.targetLevel}</dd>
              <dt>Your experience</dt><dd>{pay.candidateCalibration}</dd>
              <dt>Pay</dt><dd>{pay.compAssessment}</dd>
              <dt>What the title tells us</dt><dd>{pay.titleSignal}</dd>
            </dl>
          </section>
          <section>
            <h2>What to emphasize</h2>
            <p>{plan.summaryAngle}</p>
            <dl className="flow-list">
              {plan.keywordsToGround.length > 0 && <><dt>Relevant skills</dt><dd>{plan.keywordsToGround.join(" · ")}</dd></>}
              {plan.bulletsToLeadWith.length > 0 && <><dt>Examples to lead with</dt>{plan.bulletsToLeadWith.map((line, i) => <dd key={i}>{line}</dd>)}</>}
              {plan.doNotClaim.length > 0 && <><dt>Leave out unless confirmed</dt>{plan.doNotClaim.map((line, i) => <dd key={i}>{line}</dd>)}</>}
            </dl>
          </section>
          <section>
            <h2>Posting checks</h2>
            <strong className={risk.trustLevel === "high" ? "flow-good" : "flow-warn"}>
              {{ high: "No major warning signs", caution: "Check before applying", high_risk: "High risk" }[risk.trustLevel]}
            </strong>
            {risk.signals.map((signal, i) => <p key={i}>{signal}</p>)}
            {risk.promptInjectionDetected && (
              <div className="flow-warning">
                <AlertTriangle size={18} aria-hidden="true" />
                <p>The posting contains instructions aimed at an AI reviewer.</p>
                {risk.promptInjectionQuote && <blockquote>{risk.promptInjectionQuote}</blockquote>}
              </div>
            )}
          </section>
        </div>
        {job.rawText && <details className="flow-fold"><summary>Original job description</summary><p className="whitespace-pre-wrap">{job.rawText}</p></details>}
      </div>
    </section>
  );
}
