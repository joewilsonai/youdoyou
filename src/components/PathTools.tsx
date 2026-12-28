'use client'
import { useEffect, useRef, useState } from 'react'
import { navigationUrl } from '@/lib/direct-apply-utils'
import { readPreferences, savePreferences } from '@/lib/application-handoff'
import {
  greenhouseKey,
  loadQuestions,
  proposeFormAnswers,
  type FormSnapshot,
  type Preferences,
} from '@/lib/application-questions'
import type { JobPosting } from '@/lib/types'

export function SavedJobs({ jobs, onClose }: { jobs: JobPosting[]; onClose: () => void }) {
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const section = useRef<HTMLHeadingElement>(null)
  const matches = jobs.filter((j) =>
    [j.title, j.company, j.location].join(' ').toLowerCase().includes(query.toLowerCase().trim())
  )
  const size = 25
  function move(to: number) {
    setPage(to)
    section.current?.focus()
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    section.current?.focus()
  }, [])
  return (
    <>
      <button className="path-link" onClick={onClose}>
        ← Back to my résumé
      </button>
      <h1 tabIndex={-1} ref={section}>
        Saved jobs
      </h1>
      <label>
        Find a job
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
          placeholder="Job, company or city"
        />
      </label>
      <p role="status">
        {matches.length
          ? 1 + page * size + '–' + Math.min(matches.length, (page + 1) * size) + ' of ' + matches.length
          : query
            ? 'No matches. Try another word.'
            : 'No saved jobs yet.'}
      </p>
      <ul className="path-jobs">
        {matches.slice(page * size, (page + 1) * size).map((j, i) => {
          const url = navigationUrl(j.url)?.href
          return (
            <li key={i}>
              <h2>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    {j.title} ↗
                  </a>
                ) : (
                  j.title
                )}
              </h2>
              {j.company} · {j.location}
            </li>
          )
        })}
      </ul>
      <div className="path-buttons">
        {page > 0 && (
          <button className="path-link" onClick={() => move(page - 1)}>
            Previous 25
          </button>
        )}
        {(page + 1) * size < matches.length && (
          <button className="path-action" onClick={() => move(page + 1)}>
            Next jobs
          </button>
        )}
      </div>
    </>
  )
}

export function FormPreferences({ owner }: { owner: string }) {
  const [draft, set] = useState<Preferences>(() => readPreferences(owner))
  const [message, notice] = useState('')
  function change(k: keyof Preferences, value: string) {
    const next = { ...draft, [k]: value }
    set(next)
    notice(
      savePreferences(owner, next) ? 'Saved on this browser.' : 'This browser couldn’t save your answers.'
    )
  }
  const yesNo = (k: 'sponsorship' | 'authorized', label: string) => (
    <label>
      {label}
      <select value={draft[k] || ''} onChange={(e) => change(k, e.target.value)}>
        <option value="">Leave for me</option>
        <option>Yes</option>
        <option>No</option>
      </select>
    </label>
  )
  const field = (k: keyof Preferences, label: string) => (
    <label>
      {label}
      <input maxLength={85} value={draft[k] || ''} onChange={(e) => change(k, e.target.value)} />
    </label>
  )
  return (
    <details className="path-extra">
      <summary>Save answers for application forms</summary>
      <p>
        Optional. Leave anything blank. Check the answers in Chrome before filling a form. Clearing this
        browser or signing out removes them.
      </p>
      {yesNo('authorized', 'Are you authorized to work in the United States?')}
      {yesNo('sponsorship', 'Will you need visa sponsorship in the U.S. now or in the future?')}
      <div className="path-fields">
        {field('preferredFirstName', 'Preferred first name')}
        {field('preferredLastName', 'Preferred last name')}
      </div>
      <div className="path-fields">
        {field('city', 'Home city')}
        {field('state', 'State or region')}
        {field('country', 'Country of residence')}
        {field('postalCode', 'Postal code')}
      </div>
      {field('start', 'When can you start?')}
      <small role="status">{message}</small>
      <button
        className="path-link"
        onClick={() => {
          if (savePreferences(owner, {})) {
            set({})
            notice('Answers cleared.')
          }
        }}
      >
        Clear answers
      </button>
    </details>
  )
}

export function JobQuestions({ url, owner, bullets }: { url: string; owner: string; bullets: string[] }) {
  const [form, set] = useState<FormSnapshot>()
  useEffect(() => {
    const c = new AbortController()
    if (greenhouseKey(url))
      void loadQuestions(url, AbortSignal.any([c.signal, AbortSignal.timeout(5500)])).then((d) => {
        if (!c.signal.aborted) set(d)
      })
    return () => c.abort()
  }, [url])
  if (!form || form.id !== greenhouseKey(url)) return null
  const answers = proposeFormAnswers(form, readPreferences(owner), bullets)
  const manual = form.questions.filter((q) => q.required && !answers.some((a) => a.question === q.label))
  return (
    <details className="path-extra">
      <summary>
        {manual.length} required {manual.length === 1 ? 'field needs' : 'fields need'} your review
      </summary>
      <p>
        Check the employer’s form for extra steps. The Chrome helper may also fill contact details for you.
      </p>
      <ul>
        {manual.map((q, i) => (
          <li key={i}>{q.label}</li>
        ))}
      </ul>
      {answers.map((a) => (
        <p key={a.question}>
          {a.question} <strong>{a.answer}</strong>
          {a.evidence && <q>{a.evidence}</q>}
        </p>
      ))}
    </details>
  )
}
