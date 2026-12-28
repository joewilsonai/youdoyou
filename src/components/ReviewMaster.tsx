'use client'

import { useId, useRef, useState } from 'react'
import type { ExperienceItem, MasterResume } from '@/lib/types'
import type { Draft } from '@/lib/path-state'
import type { SpillLine } from '@/lib/spill-notes'
import { experienceLayout } from '@/lib/resume-layout'
import './review-master.css'

type ReviewProps = {
  master: MasterResume
  lines: SpillLine[]
  update: (change: Partial<Draft>) => void
  raw?: string
  original?: MasterResume
  checks?: string[]
  unplaced?: string[]
}

function Numbers({ text }: { text: string }) {
  return <>{text.split(/(\d[\d,]*(?:\.\d+)?%?)/).map((part, i) => (i % 2 ? <u key={i}>{part}</u> : part))}</>
}

type Placement = {
  jobs: ExperienceItem[]
  current: string
  move: (id: string) => void
  drop: () => void
}

function JobPicker({ placement, label }: { placement: Placement; label: string }) {
  return (
    <label className="rm-job">
      Which job?
      <select
        aria-label={'Job for ' + label}
        value={placement.current}
        onChange={(e) => placement.move(e.target.value)}
      >
        {!placement.current && (
          <option value="" disabled>
            Choose a job
          </option>
        )}
        {placement.jobs.map((r) => (
          <option key={r.id} value={r.id}>
            {[r.role, r.company, r.dates].filter(Boolean).join(' · ')}
          </option>
        ))}
      </select>
    </label>
  )
}

type LineProps = {
  label: string
  value: string
  save: (text: string) => void
  previous?: string
  added?: boolean
  placement?: Placement
  question?: string
}

function Line({ label, value, save, previous, added, placement, question }: LineProps) {
  const [editing, setEditing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const unknown = placement && !placement.current
  const changed = previous !== undefined && previous !== value
  function close() {
    setEditing(false)
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  return (
    <span className={'rm-line' + (added || changed ? ' rm-changed' : '')}>
      {editing ? (
        <span
          className="rm-edit"
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              close()
            }
          }}
        >
          <label>
            {label}
            <textarea
              autoFocus
              rows={Math.max(2, Math.min(6, Math.ceil(value.length / 50)))}
              value={value}
              maxLength={Math.max(1000, value.length)}
              onChange={(e) => save(e.target.value)}
            />
          </label>
          {changed && previous && (
            <span className="rm-before">
              Before · <Numbers text={previous} />
            </span>
          )}
          {placement && !unknown && placement.jobs.length > 1 && (
            <JobPicker placement={placement} label={label} />
          )}
          <span className="rm-actions">
            <button type="button" onClick={close}>
              Done
            </button>
            {placement && !unknown && (
              <button type="button" onClick={placement.drop}>
                Remove line
              </button>
            )}
          </span>
        </span>
      ) : (
        <button type="button" ref={button} className="rm-text" onClick={() => setEditing(true)}>
          {(added || changed) && <span className="rm-tag">{added ? 'New' : 'Edited'}</span>}
          <Numbers text={value || 'Add ' + label.toLowerCase()} />
        </button>
      )}
      {question && !unknown && <span className="rm-question">{question}</span>}
      {unknown && (
        <span className="rm-actions">
          <JobPicker placement={placement} label={label} />
          <button type="button" onClick={placement.drop}>
            Remove line
          </button>
        </span>
      )}
    </span>
  )
}

const contact = {
  location: 'Location',
  email: 'Email',
  phone: 'Phone',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  website: 'Website',
}
const fields = Object.keys(contact) as (keyof typeof contact)[]
const plain = (m: MasterResume) =>
  [
    m.fullName,
    m.headline,
    ...fields.map((key) => m[key]),
    m.summary,
    m.coreCompetencies.join(' · '),
    ...m.experience.flatMap((r) => [r.role, r.company, r.dates, r.location, ...r.bullets]),
    ...m.projects.flatMap((p) => [p.name, p.tech.join(', '), p.link, p.summary]),
    ...m.education.map((e) => [e.degree, e.school, e.year].filter(Boolean).join(' · ')),
    ...m.certifications,
  ]
    .filter(Boolean)
    .join('\n')

export function ReviewMaster({
  master: m,
  lines,
  update,
  raw,
  original,
  checks = [],
  unplaced = [],
}: ReviewProps) {
  const id = useId()
  const [notice, say] = useState('')
  const jobs = m.experience
  // Keep the editor mounted when a field is emptied or a missing detail gets its first letter.
  const [initial, setInitial] = useState(m)
  const concerns = checks.filter((t) => t.trim())
  const missing = unplaced.filter((t) => t.trim())
  const source = raw?.trim() || (original && plain(original))
  const unassigned = lines.filter((l) => !jobs.some((r) => r.id === l.roleId))
  const { workFirst } = experienceLayout({
    experience: jobs.map((r) => ({
      ...r,
      bullets: [...r.bullets, ...lines.filter((l) => l.roleId === r.id && !l.ask).map((l) => l.line)],
    })),
  })
  function save(patch: Partial<MasterResume>) {
    update({ master: { ...m, ...patch } })
  }
  function editRole(role: ExperienceItem, patch: Partial<ExperienceItem>) {
    save({ experience: jobs.map((r) => (r === role ? { ...r, ...patch } : r)) })
  }
  function finish(role?: ExperienceItem) {
    say(role ? 'Line moved to ' + role.role + ' at ' + role.company + '.' : 'Line removed.')
    requestAnimationFrame(() => document.getElementById(id + (role?.id || '-paper'))?.focus())
  }
  function suggestion(l: SpillLine) {
    const current = jobs.find((r) => r.id === l.roleId)
    const change = (patch: Partial<SpillLine>) =>
      update({ lines: lines.map((item) => (item === l ? { ...l, ...patch } : item)) })
    return (
      <li key={l.id}>
        <Line
          label={'New line ' + (lines.indexOf(l) + 1)}
          value={l.line}
          added
          question={l.ask}
          save={(line) => change({ line, ask: current && line.trim() ? undefined : l.ask })}
          placement={{
            jobs,
            current: current?.id || '',
            move: (roleId) => {
              change({ roleId, ask: current ? l.ask : undefined })
              finish(jobs.find((r) => r.id === roleId))
            },
            drop: () => {
              update({ lines: lines.filter((item) => item !== l) })
              finish()
            },
          }}
        />
      </li>
    )
  }
  function bullet(role: ExperienceItem, text: string, index: number, old?: ExperienceItem) {
    const remove = () => role.bullets.filter((_, i) => i !== index)
    const known = old?.bullets.includes(text)
    return (
      <li key={role.bullets.length + '-' + index}>
        <Line
          label={role.company + ' line ' + (index + 1)}
          value={text}
          added={!!original && !known && !old?.bullets[index]}
          previous={known ? text : old?.bullets[index]}
          save={(value) => editRole(role, { bullets: role.bullets.map((v, i) => (index === i ? value : v)) })}
          placement={{
            jobs,
            current: role.id,
            move: (target) => {
              save({
                experience: jobs.map((r) =>
                  r === role
                    ? { ...r, bullets: remove() }
                    : r.id === target
                      ? { ...r, bullets: [...r.bullets, text] }
                      : r
                ),
              })
              finish(jobs.find((r) => r.id === target))
            },
            drop: () => {
              editRole(role, { bullets: remove() })
              finish()
            },
          }}
        />
      </li>
    )
  }
  function field(key: keyof typeof contact | 'fullName' | 'headline' | 'summary', label: string) {
    return (
      <Line
        key={key}
        value={m[key] || ''}
        previous={original?.[key]}
        label={label}
        save={(value) => save({ [key]: value })}
      />
    )
  }
  function collection(key: 'coreCompetencies' | 'certifications', heading: string) {
    return (
      m[key].length > 0 && (
        <section>
          <h3>{heading}</h3>
          <div className="rm-group">
            {m[key].map((item, i) => (
              <Line
                key={i}
                value={item}
                previous={original?.[key][i]}
                label={heading + ' ' + (i + 1)}
                save={(value) => save({ [key]: m[key].map((v, n) => (n === i ? value : v)) })}
              />
            ))}
          </div>
        </section>
      )
    )
  }
  const skills = collection('coreCompetencies', 'Core competencies')
  return (
    <div className="path-paper rm-paper" tabIndex={-1} id={id + '-paper'}>
      <span role="status" className="rm-notice">
        {notice}
      </span>
      {source && (
        <details className="rm-original">
          <summary>Compare with the original</summary>
          <div className="rm-source" tabIndex={0}>
            <Numbers text={source} />
          </div>
        </details>
      )}
      {(concerns.length > 0 || unassigned.length > 0 || missing.length > 0) && (
        <aside className="rm-check">
          <h2>Check this</h2>
          {concerns.length > 0 && (
            <ul>
              {concerns.map((s, i) => (
                <li key={i}>
                  <Numbers text={s} />
                </li>
              ))}
            </ul>
          )}
          {unassigned.length > 0 && <ul>{unassigned.map(suggestion)}</ul>}
          {missing.length > 0 && (
            <details>
              <summary>
                {missing.length} {missing.length === 1 ? 'line' : 'lines'} to compare with your file
              </summary>
              <p>
                We couldn’t match every line to a section. Check these against the draft before you approve
                it.
              </p>
              <ul>
                {missing.map((s, i) => (
                  <li key={i}>
                    <Numbers text={s} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      )}
      <header>
        <h2>{field('fullName', 'Name')}</h2>
        {initial.headline && <div className="rm-headline">{field('headline', 'Headline')}</div>}
        <div className="rm-group">{fields.filter((k) => initial[k]).map((k) => field(k, contact[k]))}</div>
        {(!initial.email || !initial.phone || !initial.location || !initial.headline || !initial.summary) && (
          <details
            onToggle={(e) => {
              if (!e.currentTarget.open) setInitial(m)
            }}
          >
            <summary>Add missing details</summary>
            {!initial.headline && field('headline', 'Headline')}
            {fields.filter((k) => !initial[k]).map((k) => field(k, contact[k]))}
            {!initial.summary && field('summary', 'Summary')}
          </details>
        )}
      </header>
      {initial.summary && (
        <section>
          <h3>Professional summary</h3>
          {field('summary', 'Summary')}
        </section>
      )}
      {!workFirst && skills}
      <section>
        <h3>Work experience</h3>
        {jobs.map((r) => {
          const old = original?.experience.find((prev) => prev.id === r.id)
          const roleField = (key: 'company' | 'role' | 'dates' | 'location', label: string) => (
            <Line
              label={label}
              value={r[key]}
              previous={old?.[key]}
              save={(v) => editRole(r, { [key]: v })}
            />
          )
          return (
            <div className="rm-role" key={r.id}>
              <h4 id={id + r.id} tabIndex={-1} className="rm-group">
                {roleField('role', 'Job title')}
                {roleField('company', 'Employer')}
              </h4>
              <div className="rm-group rm-meta">
                {roleField('dates', 'Dates')}
                {initial.experience.find((v) => v.id === r.id)?.location &&
                  roleField('location', 'Job location')}
              </div>
              <ul>
                {r.bullets.map((text, i) => bullet(r, text, i, old))}
                {lines.filter((l) => l.roleId === r.id).map(suggestion)}
              </ul>
            </div>
          )
        })}
      </section>
      {workFirst && skills}
      {m.projects.length > 0 && (
        <section>
          <h3>Projects</h3>
          {m.projects.map((p) => (
            <div key={p.id}>
              <h4>
                <Numbers text={p.name} />
              </h4>
              <div className="rm-meta">
                <Numbers text={[p.tech.join(', '), p.link].filter(Boolean).join(' · ')} />
              </div>
              <Line
                label="Project summary"
                value={p.summary}
                previous={original?.projects.find((v) => v.id === p.id)?.summary}
                save={(summary) =>
                  save({ projects: m.projects.map((v) => (v === p ? { ...v, summary } : v)) })
                }
              />
            </div>
          ))}
        </section>
      )}
      {m.education.length > 0 && (
        <section>
          <h3>Education</h3>
          {m.education.map((ed, i) => (
            <div className="rm-group" key={i}>
              {(['degree', 'school', 'year'] as const)
                .filter((k) => initial.education[i]?.[k])
                .map((k) => (
                  <Line
                    key={k}
                    label={'Education ' + k}
                    value={ed[k]}
                    previous={original?.education[i]?.[k]}
                    save={(value) =>
                      save({ education: m.education.map((e) => (e === ed ? { ...ed, [k]: value } : e)) })
                    }
                  />
                ))}
            </div>
          ))}
        </section>
      )}
      {collection('certifications', 'Certifications')}
    </div>
  )
}
