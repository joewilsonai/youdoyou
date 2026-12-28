"use client";

import { useState } from "react";
import { checkedPage, companyBrief, companyExample, suggestedCompanyPage, type CompanyPage } from "@/lib/company-brief";
import { extractCompanyTopics } from "@/lib/company-topics";
import type { ApplicationWorkspace, MasterResume } from "@/lib/types";

export function CompanyBrief({ workspace, save }: {
  workspace: ApplicationWorkspace; save?: (page?: CompanyPage) => void;
}) {
  const { company } = workspace.job;
  const { page, posting } = companyBrief(workspace);
  const [url, setUrl] = useState(page?.url.href ?? suggestedCompanyPage(company));
  const [candidate, setCandidate] = useState<CompanyPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = checkedPage(company,candidate);
  const source = preview ?? page;
  const editable = !workspace.isDemo && !!save && !!company?.trim();
  async function read() {
    if (busy || !editable) return;
    setBusy(true);
    setError("");
    setCandidate(undefined);
    try {
      const res = await fetch("/api/company-research", { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({url:url.trim()}),
        signal: AbortSignal.timeout(14000) });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Couldn’t read this page. Check the address.");
        return;
      }
      const excerpts = extractCompanyTopics(data.text).map(t => t.excerpt);
      const result = { company, url: data.url, checkedAt: data.checkedAt, excerpts };
      if (!checkedPage(company,result)) {
        setError("I didn’t find a clear statement about how this team works. Try a different company page.");
        return;
      }
      setCandidate(result);
    } catch {
      setError("Couldn’t reach the page. Check the final address or try again later.");
    } finally { setBusy(false); }
  }

  return <details className="flow-fold company-brief">
    <summary>Company research · {company || "This employer"}</summary>
    <p className="flow-note">A company describes its own culture. Ask the team what happens in practice.</p>
    {posting.length > 0 && <section>
      <h3>From the job posting</h3>
      {posting.map(t => <p key={t.topic}><strong>{t.topic}</strong> · {t.excerpt}</p>)}
    </section>}
    {editable ? <>
      <label htmlFor="company-source">Company website, About or Careers page</label>
      <div className="flow-inline">
        <input id="company-source" value={url} type="url" disabled={busy} placeholder="https://…" autoComplete="off"
          onChange={e => {setUrl(e.target.value);setCandidate(undefined);setError("");}} />
        <button className="flow-button" type="button" onClick={read} disabled={!url.trim() || busy}>
          {busy ? "Reading…" : "Read company page"}</button>
      </div>
      <p className="flow-note">Only the public URL is sent for lookup. Confirm it belongs to the right company.</p>
      {error && <p role="alert">{error}</p>}
    </> : <p className="flow-note">This sample uses the fictional posting. With a saved job you can check a public company page too.</p>}
    {source && <section>
      <h3>{preview ? "Check this source" : "Your selected source"}</h3>
      <a className="flow-link" target="_blank" rel="noreferrer" href={source.url.href}>{source.url.hostname} ↗</a>
      <span className="flow-note"> · Read {source.checkedAt.slice(0,10)} UTC</span>
      {source.topics.map(t => <article key={t.topic}>
        <strong>{t.topic}</strong><blockquote>{t.excerpt}</blockquote><p>{t.question}</p>
      </article>)}
      {preview ? <div className="flow-inline">
        <button type="button" className="flow-button" onClick={() => {save?.(candidate); setCandidate(undefined);}}>Use for this job</button>
        <button type="button" className="flow-link" onClick={() => setCandidate(undefined)}>Discard</button>
      </div> : <button className="flow-link" type="button" onClick={() => save?.()}>Remove source</button>}
      <p className="flow-note">Using this source helps choose examples and practice questions. Your résumé facts and fit score stay separate.</p>
    </section>}
    {!posting.length && !source && <p>No specific culture or work practices identified yet.</p>}
    {posting.length > 0 && !source && <p><strong>Practice with Liz</strong> · {posting[0].question}</p>}
  </details>;
}

export function CompanyExample({workspace, master}: {workspace: ApplicationWorkspace; master: MasterResume}) {
  const {page} = companyBrief(workspace);
  const example = page && companyExample(master,page.topics);
  if (!page) return null;
  return <details className="flow-fold company-brief">
    <summary>Compare your experience with {workspace.job.company}</summary>
    <p><strong>{(example?.topic ?? page.topics[0]).topic}</strong> · {page.url.hostname}</p>
    {example && <p>Possible example from {example.role.company} · {example.line}</p>}
    <p>{(example?.topic ?? page.topics[0]).question}</p>
    <p className="flow-note">If the example fits, use Edit resume to move it up. Leave out any connection you can’t support.</p>
  </details>;
}
