import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import type { Confirmation } from "@/lib/confirm-facts";
import { writingOptions } from "@/lib/resume-writing";
import { cleanText, restoreOpening } from "@/lib/resume-evidence";
import type { ExperienceItem, FlaggedTermLocation, MasterResume, ProjectItem, ResumeDiffItem, TailoredResumeResult } from "@/lib/types";

interface ReaderProps {
  master: MasterResume;
  draft: TailoredResumeResult;
  flags: FlaggedTermLocation[];
  pending: Confirmation[];
  editing: boolean;
  update: (draft: TailoredResumeResult) => void;
  keep: (entry: Confirmation) => void;
  editMaster: () => void;
}

function Change({ children, before, source, reason, restore }: {
  children: ReactNode; before?: string; source?: string; reason: string; restore?: () => void;
}) {
  return (
    <details className="flow-change">
      <summary><span>{children}</span> <ChevronDown aria-hidden="true" size={17} /><span className="sr-only"> Show original and reason</span></summary>
      <dl>
        <dt>Original</dt><dd>{before || "No original line."}</dd>
        <dt>Why</dt><dd>{reason}</dd>
        {source && <><dt>Source</dt><dd>{source}</dd></>}
      </dl>
      {restore && <button type="button" className="flow-link" onClick={restore}>Use my original wording</button>}
    </details>
  );
}

function Question({ entry, keep, remove, editMaster, children, label }: {
  entry?: Confirmation; keep: ReaderProps["keep"]; remove: () => void;
  editMaster: () => void; children?: ReactNode; label?: string;
}) {
  return (
    <div className="flow-question" data-review-question="" tabIndex={-1} role="group"
      aria-label={entry ? [entry.label, entry.text].join(" · ") : "Compare with the original"}>
      {children}
      {entry ? (
        <>
          <p>This isn’t in your master resume. Is it true?</p>
          <p className="flow-note">
            {entry.kind === "summary" || entry.kind === "headline"
              ? "Keeping this replaces your master " + entry.kind + "."
              : "Keeping this also saves it to your master resume."}
          </p>
          <div className="flow-inline">
            <button type="button" className="flow-button" onClick={() => keep(entry)}>It’s true, keep it</button>
            <button type="button" className="flow-button" onClick={remove}>Take it out</button>
          </div>
        </>
      ) : (
        <>
          <p>This doesn’t match your master resume. Correct the original or remove the change.</p>
          <p className="flow-note">After editing the original, choose Jobs to return to this review.</p>
          <div className="flow-inline">
            <button type="button" className="flow-button" onClick={editMaster}>Edit original</button>
            <button type="button" className="flow-button" onClick={remove}>{label || "Take it out"}</button>
          </div>
        </>
      )}
    </div>
  );
}

function sourceLabel(role: ExperienceItem) {
  return [role.role, role.company].filter(Boolean).join(" @ ");
}

function projectText(p: ProjectItem) {
  return [p.name, p.tech.join(", "), p.link, p.summary].filter(Boolean).join(" · ");
}

export function ResumeReader({ master, draft, flags, pending, editing, update, keep, editMaster }: ReaderProps) {
  const [skill, setSkill] = useState("");
  const [newBulletRole, setNewBulletRole] = useState<string | null>(null);
  const profileFlags = flags.filter(f => f.section === "headline" && f.label !== "Headline");
  const headline = draft.headline.trim() || master.headline;
  const skills = draft.coreCompetencies.join(" · ");
  const originalSkills = master.coreCompetencies.join(" · ");
  const skillDiff = draft.diffs.find(d => d.after === skills && /skill|competenc/i.test(d.section));
  const flaggedSkill = (i: number) => flags.some(f => f.section === "competency" && f.competencyIdx === i);
  const shared = { keep, editMaster };

  function option(kind: Confirmation["kind"], value: string, roleId?: string) {
    return pending.find(o => o.kind === kind && o.text === value.trim() && o.roleId === roleId);
  }

  function confirmed(kind: Confirmation["kind"], value: string, roleId?: string) {
    return master.confirmedFacts?.some(row => row.kind === kind && row.roleId === roleId &&
      row.source === "user" && row.text === value.trim());
  }

  function line(value: string, original: string, flagged: boolean, saved: boolean | undefined,
    diff: ResumeDiffItem | undefined, reason: string, source?: string, restore?: () => void) {
    const display = flagged ? <mark>{value}</mark> : value;
    if (!flagged && saved && value === original) {
      return <span className="flow-confirmed">{value} <Check size={15} aria-label="Confirmed by you" /></span>;
    }
    if (!flagged && cleanText(value) === cleanText(original) && (!diff || diff.kind === "kept")) return display;
    return (
      <Change restore={restore} before={diff && diff.before !== diff.after ? diff.before : original}
        reason={diff?.reason || reason} source={diff?.verifiedSource || source}>
        {display}
      </Change>
    );
  }

  function intro(kind: "summary" | "headline") {
    const value = kind === "headline" ? headline : draft.summary;
    const flagged = flags.some(f => f.section === kind && (kind === "summary" || f.label === "Headline"));
    const diff = draft.diffs.find(d => d.after === value && d.section.toLowerCase().includes(kind));
    const entry = option(kind, draft[kind]);
    const restored = kind === "summary" && !flagged && diff && restoreOpening(master, draft);
    return (
      <div className={kind === "headline" ? "flow-headline" : undefined}>
        {editing ? (
          <textarea aria-label={kind === "summary" ? "Professional summary" : "Headline"}
            rows={kind === "summary" ? 4 : 1} value={draft[kind]} aria-invalid={flagged}
            placeholder={kind === "headline" ? master.headline : "Add your summary"}
            onChange={e => update({ ...draft, [kind]: e.target.value })} />
        ) : line(value, master[kind], flagged, confirmed(kind, value), diff,
          flagged ? "The wording differs from your original. Check it before keeping it."
            : kind === "headline" ? "This version leads with the skills selected for this job." : "This version uses an example from your work.",
          flagged ? undefined : diff?.role || "Your master resume", restored ? () => update(restored) : undefined)}
        {flagged ? <Question {...shared} entry={entry} remove={() => update({ ...draft, [kind]: master[kind] })} />
          : editing && entry && (
            <button type="button" className="flow-link" onClick={() => keep(entry)}>Replace master {kind} with this version</button>
          )}
      </div>
    );
  }

  function changeRole(index: number, next: ExperienceItem | null) {
    const experience = draft.experience.slice();
    if (next) experience[index] = next;
    else experience.splice(index, 1);
    update({ ...draft, experience });
  }

  function experience(role: ExperienceItem, index: number) {
    const original = master.experience.find(e => e.id === role.id);
    const issues = flags.filter(f => f.section === "experience" && f.expId === role.id);
    const metadataIssues = issues.filter(f => f.bulletIdx == null);
    const setBullets = (bullets: string[]) => changeRole(index, { ...role, bullets });
    const move = (i: number, direction: number) => {
      const bullets = role.bullets.slice();
      const [moved] = bullets.splice(i, 1);
      bullets.splice(i + direction, 0, moved);
      setBullets(bullets);
    };
    const label = sourceLabel(role);
    const composing = editing && newBulletRole === role.id;
    const rows = composing ? [...role.bullets, ""] : role.bullets;

    return (
      <section key={role.id + "-" + index} className="flow-role">
        <h4>{[role.role, role.company].filter(Boolean).join("  |  ")}</h4>
        <p className="flow-note">{[role.dates, role.location].filter(Boolean).join(" · ")}</p>
        {metadataIssues.length > 0 && (
          <Question {...shared} label={original ? "Restore original role" : "Take it out"}
            remove={() => changeRole(index, original ? { ...original, bullets: role.bullets } : null)}>
            <mark>{metadataIssues.map(f => f.excerpt).join(" · ")}</mark>
            {original && <p>Original · {[sourceLabel(original), original.dates, original.location].filter(Boolean).join(" · ")}</p>}
          </Question>
        )}
        <ul>
          {rows.map((text, i) => {
            const isNew = i === role.bullets.length;
            const flagged = Boolean(text.trim()) && issues.some(f => f.bulletIdx === i);
            if (!editing && !text.trim()) return null;
            const entry = option("bullet", text, role.id);
            const sourceIndex = original?.bullets.indexOf(text) ?? -1;
            const diff = draft.diffs.find(d => d.role === label && d.after === text && d.kind !== "trimmed");
            // Restore from the current master. A saved diff alone cannot
            // supply a new claim or a line from another employer.
            const previous = diff?.kind === "reframed" && original?.bullets.find(b =>
              cleanText(b) === diff.before && writingOptions(cleanText(b)).includes(text));
            const restore = previous && !role.bullets.includes(previous)
              ? () => setBullets(role.bullets.map((line, n) => n === i ? previous : line))
              : undefined;
            const remove = () => setBullets(role.bullets.filter((_, n) => n !== i));
            return (
              <li key={i}>
                {editing ? (
                  <>
                    <textarea aria-label={label + ", bullet " + (i + 1)} aria-invalid={flagged}
                      ref={isNew ? field => { field?.focus(); } : undefined}
                      rows={2} value={text} onChange={e => {
                        const value = e.target.value;
                        if (isNew && !value.trim()) return;
                        if (isNew) setNewBulletRole(null);
                        setBullets(rows.map((b, n) => i === n ? value : b));
                      }} />
                    {isNew ? (
                      <button type="button" className="flow-link" onClick={() => setNewBulletRole(null)}>Cancel new bullet</button>
                    ) : <div className="flow-inline flow-small">
                      <button type="button" className="flow-button" aria-label="Move bullet up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                      <button type="button" className="flow-button" aria-label="Move bullet down" disabled={i === role.bullets.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                      <button type="button" className="flow-button" aria-label="Delete bullet" onClick={remove}><Trash2 size={16} /></button>
                      {entry && !flagged && <button type="button" className="flow-link" onClick={() => keep(entry)}>Save bullet to master</button>}
                    </div>}
                  </>
                ) : line(text, original?.bullets[i] || "", flagged, confirmed("bullet", text, role.id), diff,
                  sourceIndex === -1 ? "This line isn’t in the original role." : "This example changed position in the draft.",
                  sourceIndex === -1 ? undefined : label + " · line " + (sourceIndex + 1), restore)}
                {flagged && <Question {...shared} entry={entry} remove={remove} />}
              </li>
            );
          })}
        </ul>
        {editing && !composing && <button type="button" className="flow-link" onClick={() => setNewBulletRole(role.id)}>
          <Plus size={17} aria-hidden="true" /> Add bullet
        </button>}
      </section>
    );
  }

  function project(item: ProjectItem, i: number) {
    const original = master.projects.find(p => p.id === item.id);
    const issues = flags.filter(f => f.section === "project" && f.projId === item.id);
    const change = (next: ProjectItem | null) => update({
      ...draft, projects: next ? draft.projects.map((p, index) => i === index ? next : p)
        : draft.projects.filter((_, index) => i !== index),
    });
    const content = (
      <>
        <strong>{item.name}</strong>
        <span className="flow-note block">{[item.tech.join(", "), item.link].filter(Boolean).join(" · ")}</span>
        {item.summary}
      </>
    );
    const prior = master.projects[i] && projectText(master.projects[i]);
    return (
      <div key={item.id} className="flow-role">
        {editing ? (
          <>
            <strong>{item.name}</strong>
            <textarea aria-label={item.name + " description"} rows={2} value={item.summary}
              onChange={e => change({ ...item, summary: e.target.value })} />
            <label>Tools, separated by commas
              <input className="w-full" type="text" defaultValue={item.tech.join(", ")}
                onChange={e => change({ ...item, tech: e.target.value.split(",").map(s => s.trim()).filter(Boolean) })} />
            </label>
            {item.link && <p>{item.link}</p>}
          </>
        ) : prior === projectText(item) ? content : (
          <Change before={prior} source={original?.name}
            reason={issues.length ? "The project details differ from your original." : "The project order changed for this job."}>
            {content}
          </Change>
        )}
        {issues.length > 0 && (
          <Question {...shared} label={original ? "Restore original project" : "Take it out"} remove={() => change(original || null)}>
            <mark>{issues.map(f => f.excerpt).join(" · ")}</mark>
          </Question>
        )}
      </div>
    );
  }

  const skillLine = draft.coreCompetencies.map((text, i) => (
    <span key={i}>
      {i > 0 && <span className="flow-note"> · </span>}
      {flaggedSkill(i) ? <mark>{text}</mark> : confirmed("competency", text) ? <span className="flow-confirmed">{text}</span> : text}
    </span>
  ));

  return (
    <article className="flow-paper" aria-label="Resume for this job">
      <header>
        <h2>{master.fullName}</h2>
        {intro("headline")}
        <p className="flow-note">{[master.location, master.email, master.phone, master.linkedin, master.github, master.website].filter(Boolean).join(" · ")}</p>
        {profileFlags.map((issue, i) => (
          <Question key={i} {...shared} label="Use master details" remove={() => {
            const { headline, summary, coreCompetencies, experience, projects, diffs, integrityAudit } = draft;
            update({ headline, summary, coreCompetencies, experience, projects, diffs, integrityAudit });
          }}>
            <mark>{issue.label} · {issue.excerpt}</mark>
          </Question>
        ))}
        {editing && <button type="button" className="flow-link" onClick={editMaster}>Edit contact, role and education details</button>}
      </header>

      {(draft.summary || editing) && <><h3>Professional summary</h3>{intro("summary")}</>}
      {(draft.coreCompetencies.length > 0 || editing) && (
        <>
          <h3>Skills</h3>
          {editing ? (
            <div className="flow-inline flow-small">
              {draft.coreCompetencies.map((text, i) => (
                <button type="button" key={i} className="flow-button" aria-label={"Remove skill " + text}
                  onClick={() => update({ ...draft, coreCompetencies: draft.coreCompetencies.filter((_, n) => n !== i) })}>
                  {text} <span aria-hidden="true">×</span>
                </button>
              ))}
              <form className="flow-inline" onSubmit={e => {
                e.preventDefault();
                const name = skill.trim();
                if (!name || draft.coreCompetencies.some(s => s.toLowerCase() === name.toLowerCase())) return;
                update({ ...draft, coreCompetencies: [...draft.coreCompetencies, name] });
                setSkill("");
              }}>
                <input type="text" aria-label="New skill" placeholder="New skill" value={skill} onChange={e => setSkill(e.target.value)} />
                <button type="submit" className="flow-button">Add skill</button>
              </form>
            </div>
          ) : skills === originalSkills ? skillLine : (
            <Change before={originalSkills} source={skillDiff?.verifiedSource}
              reason={skillDiff?.reason || "The list differs from your master resume in wording, order or selection."}>
              {skillLine}
            </Change>
          )}
          {draft.coreCompetencies.map((text, i) => flaggedSkill(i) && (
            <Question {...shared} key={i} entry={option("competency", text)}
              remove={() => update({ ...draft, coreCompetencies: draft.coreCompetencies.filter((_, n) => n !== i) })}>
              <mark>{text}</mark>
            </Question>
          ))}
        </>
      )}
      {draft.experience.length > 0 && <><h3>Work experience</h3>{draft.experience.map(experience)}</>}
      {draft.projects.length > 0 && <><h3>Projects</h3>{draft.projects.map(project)}</>}
      {master.education.length > 0 && (
        <><h3>Education</h3>{master.education.map((ed, i) => <p key={i}>{[ed.degree, ed.school, ed.year].filter(Boolean).join(" · ")}</p>)}</>
      )}
      {master.certifications.length > 0 && (
        <><h3>Certifications</h3>{master.certifications.map((cert, i) => <p key={i}>{cert}</p>)}</>
      )}
    </article>
  );
}
