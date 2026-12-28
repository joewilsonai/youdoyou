'use client'

import Link from 'next/link'
import { useEffect, useState, useRef } from 'react'
import { ArrowRight, ChevronDown, Download, FileText, MapPin, Moon, Upload, Undo2 } from 'lucide-react'
import { SavedJobs, FormPreferences, JobQuestions } from './PathTools'
import { HomeHeader, Bottom, NightArt } from './PathBrand'
import { validMaster } from '@/lib/ai-input'
import type { Writing } from '@/lib/path-writing'
import { readMaster } from '@/lib/path-master'
import { empty, openPath, pathKey, safeSave, saveApproved, type Session, type Draft } from '@/lib/path-state'
import { addNotes, localNotes, undoNotes, type SpillLine } from '@/lib/spill-notes'
import { masterResumeToMarkdown } from '@/lib/cv-renderer'
import { hasOldPaste, prepareNight } from '@/lib/night-shift'
import { clearStudioStorage, studioStorage, STUDIO_OWNER_KEY } from '@/lib/storage'
import { SpillVoice } from './SpillVoice'
import { ReviewMaster } from './ReviewMaster'
import { signOutPreview } from '@/lib/preview-client'

export function OnePath() {
  const [session, setSession] = useState<Session>()
  const [d, set] = useState<Draft>(empty)
  const [error, alert] = useState('')
  const [busy, wait] = useState('')
  const [saving, saved] = useState(true)
  const [invalid, retire] = useState(false)
  const [checkSave, setCheckSave] = useState(false)
  const [talking, setTalking] = useState(false)
  const [jobs, setJobs] = useState(false)
  const [remove, setRemove] = useState(false)
  const [pasted, setPaste] = useState('')
  const [last, info] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const gone = useRef(false)
  const gate = useRef(false)
  const rewrite = useRef<{ controller: AbortController; done: Promise<Writing | undefined> } | undefined>(
    undefined
  )
  const [checking, setChecking] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => {
    const c = new AbortController()
    gone.current = false
    const close = () => {
      gone.current = true
      c.abort()
      pending.current?.abort()
      rewrite.current?.controller.abort()
      retire(true)
    }
    function changed(e: StorageEvent) {
      if (
        e.storageArea === window.localStorage &&
        (!e.key || e.key === STUDIO_OWNER_KEY || e.key === pathKey)
      )
        close()
    }
    function show(e: PageTransitionEvent) {
      if (e.persisted) location.reload()
    }
    window.addEventListener('pageshow', show)
    openPath(c.signal)
      .then(({ session, draft }) => {
        if (!c.signal.aborted) {
          setSession(session)
          set(draft)
          window.addEventListener('storage', changed)
        }
      })
      .catch(() => {
        if (!c.signal.aborted) alert('We couldn’t open your saved work. Check your connection and reload.')
      })
    return () => {
      gone.current = true
      c.abort()
      pending.current?.abort()
      rewrite.current?.controller.abort()
      window.removeEventListener('storage', changed)
      window.removeEventListener('pageshow', show)
    }
  }, [])
  useEffect(() => {
    if (!session || gone.current) return
    try {
      safeSave(session, d)
      queueMicrotask(()=>{if(!gone.current)saved(true)})
    } catch {
      queueMicrotask(()=>{if(!gone.current)saved(false)})
    }
  }, [session, d])
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [d.step, session])
  const { step, master, lines, notes, city, role } = d
  const noteRole = master?.experience.find((r) => r.id === d.noteRole) ?? master?.experience[0]
  function change(values: Partial<Draft>) {
    if (gone.current) return
    set((prev) => ({ ...prev, ...values }))
    alert('')
    info('')
  }
  async function work(status: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (gate.current || gone.current) return
    gate.current = true
    alert('')
    info('')
    wait(status)
    const c = new AbortController()
    pending.current = c
    try {
      await fn(c.signal)
    } catch (e) {
      if (!gone.current)
        alert(
          e instanceof Error && e.name === 'Error' ? e.message : 'Something got interrupted. Try that again.'
        )
    } finally {
      gate.current = false
      wait('')
    }
  }
  if (invalid || checkSave)
    return (
      <main className="path-shell path-wait">
        <p>{checkSave ? 'We couldn’t confirm the replacement. Reload to check which résumé was saved.' : 'Your work changed in another tab.'}</p>
        <button className="path-action" onClick={() => location.reload()}>
          Reload saved work
        </button>
      </main>
    )
  if (!session)
    return (
      <main className="path-shell path-wait">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={() => location.reload()}>Reload</button>
          </>
        ) : (
          <p role="status">Opening your résumé…</p>
        )}
      </main>
    )
  const s = session,
    sample = s.sample
  const replacing = !!(s.approvedMaster && d.raw)
  const earlierNotes = s.board?.filter((card) => card.source === 'spill_draft' && !card.folded)
  const keepOriginal = !!notes.trim() && (d.notesOmitted || !lines.length)
  const pick = master && step === 'morning' ? prepareNight(master, s.jobs, role, city)[0] : undefined
  const oldPaste = step === 'morning' && !pick && hasOldPaste(s.jobs)
  function begin(raw: string) {
    const next = readMaster(raw)
    if (!next.fullName || !next.experience.length) {
      setPaste(raw)
      throw Error(
        'I couldn’t find your name and work history. Paste them below with your name first and each job on its own line.'
      )
    }
    rewrite.current?.controller.abort()
    const controller = new AbortController()
    const snapshot = {
      ...empty,
      step: 'spill' as const,
      master: next,
      before: next,
      raw,
      notes: d.notes,
      recoveredNotes: d.recoveredNotes,
      role: next.headline,
      city: next.location,
    }
    set(snapshot)
    alert('')
    info('')
    const example = sample?.resume === raw ? sample?.example : undefined
    const fallback: Writing = {
      master: next,
      checks: ['Check your original file against these lines. We couldn’t review the writing.'],
      unplaced: raw.split(/\r?\n/).filter(Boolean),
      ask: [],
    }
    async function edit() {
      if (sample) return example?.writing
      const response = await fetch('/api/edit-upload', {
        method: 'POST',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(95000)]),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw, owner: s.id }),
      })
      if (!response.ok) return fallback
      const writing: Writing = await response.json()
      if (
        !validMaster(writing.master) ||
        !Array.isArray(writing.ask) ||
        !Array.isArray(writing.checks) ||
        !Array.isArray(writing.unplaced)
      )
        return fallback
      return writing
    }
    setChecking(!sample)
    const done = edit()
      .catch(() => fallback)
      .then((w) => {
        if (gone.current || controller.signal.aborted) return
        setChecking(false)
        if (w) set((prev) => (prev.raw === raw && prev.step === 'spill' ? { ...prev, ...w } : prev))
        return w
      })
    rewrite.current = { controller, done }
  }
  function upload(item: File) {
    void work('Reading your résumé…', async (signal) => {
      const body = new FormData()
      body.set('file', item)
      const res = await fetch('/api/parse-resume', { method: 'POST', body, signal })
      const data = await res.json()
      if (!res.ok) throw Error(data.error || 'Try a smaller file or paste your résumé.')
      begin(data.combinedText)
    })
  }
  function review() {
    if (!master) return
    void work('Checking your notes against your résumé…', async (signal) => {
      const current = checking ? ((await rewrite.current?.done)?.master ?? master) : master
      if (signal.aborted || gone.current) return
      const chosen = current.experience.find((r) => r.id === noteRole?.id)
      const context = chosen
        ? { ...current, experience: [chosen, ...current.experience.filter((r) => r !== chosen)] }
        : current
      let proposed: SpillLine[] = []
      let fallback = false
      let notesOmitted = false
      if (notes.trim()) {
        if (sample) {
          const saved = sample.example
          proposed =
            saved &&
            notes === saved.text &&
            sample.resume === d.raw &&
            noteRole?.id === master.experience[0]?.id
              ? saved.lines
              : localNotes(notes, context)
        } else {
          const res = await fetch('/api/spill-notes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({ text: notes, master: context, job: role, speech: true }),
          })
          if (res.ok) {
            const result = await res.json()
            proposed = result.lines
            notesOmitted = Number.isSafeInteger(result.omitted) && result.omitted > 0
          } else if ([401, 403, 409].includes(res.status))
            throw Error('Your account changed. Reload before continuing.')
          else {
            proposed = localNotes(notes, context)
            fallback = true
          }
        }
      }
      change({ step: 'review', lines: proposed, notesOmitted: notesOmitted || fallback })
      if (fallback)
        info('AI review wasn’t available. Check the suggested lines from your notes before approving.')
    })
  }
  function approve() {
    if (!master) return
    void work('Saving your master résumé…', async () => {
      const approved = addNotes(master, lines)
      const count = (approved.confirmedFacts?.length || 0) - (master.confirmedFacts?.length || 0)
      if (count !== lines.length)
        throw Error('A line needs another look. Remove repeated or uncertain details first.')
      // Retain the last committed résumé across file changes and changes to the draft.
      const original = s.approvedMaster ?? master
      try {
        await saveApproved(s, approved, lines.map((l) => l.line).join('\n'), false,
          keepOriginal ? notes : '', replacing ? d : undefined)
      } catch (error) {
        // A retry can overwrite the only record of a save that actually succeeded.
        if (replacing && saving && !gone.current) setCheckSave(true)
        throw error
      }
      change({
        step: 'night',
        original,
        replaced: replacing,
        master: approved,
        changed: count,
        raw: undefined,
        notes: '',
        undoNotesText: notes,
        notesOmitted: undefined,
        ask: undefined,
        before: undefined,
        checks: undefined,
        unplaced: undefined,
      })
      if (keepOriginal) info('Original notes saved separately. Find them under Update résumé.')
    })
  }
  function undo() {
    if (!master || !d.original) return
    const before = d.original
    void work('Restoring the previous wording…', async () => {
      const original = undoNotes(master, { before, after: master })
      await saveApproved(s, original, '', true)
      change({
        step: d.replaced && d.undoNotesText ? 'spill' : 'review',
        master: original,
        notes: d.undoNotesText ?? notes,
        undoNotesText: undefined,
        original: undefined,
        changed: undefined,
        replaced: undefined,
        // Imported IDs can coincide with unrelated roles in the previous résumé.
        ...(d.replaced && {
          lines: [],
          noteRole: undefined,
          role: original.targetRoles?.[0] || original.headline,
          city: original.location,
        }),
      })
    })
  }
  function wipe() {
    void work('Clearing saved work…', async (signal) => {
      const res = await fetch('/api/vault', {
        method: 'DELETE',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerId: s.id, version: s.version }),
      })
      if (!res.ok || !(await res.json()).wiped)
        throw Error('We couldn’t confirm deletion. Reload, then try again.')
      rewrite.current?.controller.abort()
      window.dispatchEvent(new CustomEvent('youdoyou:disconnect', { detail: s.id }))
      clearStudioStorage()
      gone.current = true
      location.replace('/')
    })
  }
  function download() {
    if (!master || !pick) return
    void work('Making your Word file…', async () => {
      const { resumeDocument } = await import('@/lib/resume-documents')
      const blob = await resumeDocument(master, pick.tailored, 'docx')
      if (gone.current || !studioStorage()) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download =
        (master.fullName + ' - ' + pick.job.company).replace(/[^\p{L}\p{N} .-]/gu, '').slice(0, 120) + '.docx'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      info('Your Word file is ready. You decide when to send it.')
    })
  }
  return (
    <div className="path-shell">
      <HomeHeader>
        {sample && <span className="path-demo">Sample · {sample.name}</span>}
        {!talking && (
          <details className="path-menu">
            <summary>
              More <ChevronDown size={16} aria-hidden />
            </summary>
            <nav aria-label="More tools">
              <button
                onClick={(e) => {
                  setJobs(true)
                  e.currentTarget.closest('details')!.open = false
                }}
              >
                Saved jobs
              </button>
              <a href="/studio">All tools</a>
              <a href="/extension">Chrome extension</a>
              {master && (
                <button
                  disabled={!!busy}
                  onClick={(e) => {
                    e.currentTarget.closest('details')!.open = false
                    if (d.replaced && d.original &&
                        !window.confirm('Starting an update removes Undo for your last résumé replacement. Continue?')) return
                    setJobs(false)
                    change({ step: 'spill', lines: [], notes: d.original ? '' : notes,
                      replaced: undefined, original: undefined, undoNotesText: undefined })
                  }}
                >
                  Update résumé
                </button>
              )}
              <button onClick={() => void work('Signing out…', async () => signOutPreview())}>
                Sign out
              </button>
              <button
                onClick={(e) => {
                  setRemove(true)
                  e.currentTarget.closest('details')!.open = false
                }}
              >
                Delete everything
              </button>
            </nav>
          </details>
        )}
      </HomeHeader>
      <main className={'path-main path-' + (jobs ? 'saved' : step)} aria-busy={!!busy}>
        <section className="path-content">
          {!saving && <p role="alert">This browser couldn’t save the draft. Keep this tab open.</p>}
          {remove && (
            <div className="path-confirm" role="alert">
              <h2>Delete all your work?</h2>
              <p>
                This clears your résumés, notes and jobs from this account. It can’t be undone. Your login and
                files you downloaded stay with you.
              </p>
              <button disabled={!!busy} onClick={() => setRemove(false)}>
                Keep my work
              </button>
              <button disabled={!!busy} onClick={wipe}>
                Yes, delete everything
              </button>
            </div>
          )}
          <fieldset disabled={!!busy || remove} className="path-form">
            {jobs ? (
              <SavedJobs jobs={s.jobs} onClose={() => setJobs(false)} />
            ) : (
              <>
                {!!d.recoveredNotes?.length && (step === 'upload' || step === 'spill') && (
                  <details className="path-paste">
                    <summary>Your saved résumé changed. Review earlier notes</summary>
                    <p>These notes are private to this browser. Copy anything you still want to use into Spill It.</p>
                    {d.recoveredNotes.map((text, index) => (
                      <p key={index} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</p>
                    ))}
                  </details>
                )}
                {step === 'upload' && (
                  <>
                    <p className="path-kicker">Hi, {s.firstName}.</p>
                    <h1 tabIndex={-1} ref={heading}>
                      Bring your résumé.
                      <br />
                      <em>Mess and all.</em>
                    </h1>
                    <p>
                      We’ll tidy up the writing. You can tell us what’s missing and check it all before
                      anything goes out.
                    </p>
                    <div className="path-buttons">
                      <input
                        hidden
                        ref={file}
                        type="file"
                        aria-label="Résumé file"
                        accept=".docx,.pdf,.md,.txt"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          e.target.value = ''
                          if (f) upload(f)
                        }}
                      />
                      <button className="path-action" onClick={() => file.current?.click()}>
                        <Upload size={20} aria-hidden />
                        Upload résumé
                      </button>
                      {sample && (
                        <button
                          className="path-link"
                          onClick={() =>
                            upload(new File([sample.resume], 'sample.txt', { type: 'text/plain' }))
                          }
                        >
                          Use {s.firstName}’s résumé
                        </button>
                      )}
                    </div>
                    <small>
                      PDF, Word (.docx) or text · up to 4 MB
                      {!sample && ' · AI can help tidy the writing. You review every change.'}
                    </small>
                    <details
                      className="path-paste"
                      key={pasted ? 'text' : 'empty'}
                      open={!!pasted || undefined}
                    >
                      <summary>Paste text instead</summary>
                      <textarea
                        rows={7}
                        defaultValue={pasted}
                        id="pasted-resume"
                        aria-label="Paste résumé text"
                        maxLength={30000}
                      />
                      <button
                        onClick={() =>
                          void work('Reading…', async () =>
                            begin((document.getElementById('pasted-resume') as HTMLTextAreaElement).value)
                          )
                        }
                      >
                        Use this text
                      </button>
                    </details>
                  </>
                )}
                {step === 'spill' && master && (
                  <>
                    {!talking && (
                      <>
                        <p className="path-kicker">
                          <FileText aria-hidden size={17} />
                          {master.fullName} · {master.experience.length}{' '}
                          {master.experience.length === 1 ? 'role' : 'roles'} found
                        </p>
                        <h1 tabIndex={-1} ref={heading}>
                          Spill It<span>.</span>
                        </h1>
                      </>
                    )}
                    <SpillVoice
                      name={master.fullName}
                      master={masterResumeToMarkdown(master)}
                      hints={d.ask}
                      job=""
                      onActive={setTalking}
                      onTranscript={(value) =>
                        set((prev) => ({ ...prev, notes: [prev.notes, value].filter(Boolean).join('\n') }))
                      }
                    />
                    {!talking && (
                      <>
                        <label htmlFor="noteRole">Which job are these notes for?</label>
                        <select
                          id="noteRole"
                          value={noteRole?.id || ''}
                          onChange={(e) => change({ noteRole: e.target.value })}
                        >
                          {master.experience.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.role} · {r.company}
                            </option>
                          ))}
                        </select>
                        {d.ask?.length ? <p className="path-prompt">{d.ask[0]}</p> : null}
                        {!!earlierNotes?.length && (
                          <details className="path-paste">
                            <summary>Earlier private notes</summary>
                            <p>Copy anything you want to review into your notes below. Only approved lines go on your résumé.</p>
                            {earlierNotes.map((card) => (
                              <p key={card.id} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                {card.text}
                              </p>
                            ))}
                          </details>
                        )}
                        <label htmlFor="notes">Your notes</label>
                        <textarea
                          id="notes"
                          rows={4}
                          maxLength={40000}
                          value={notes}
                          placeholder="I was the person everyone came to when…"
                          onChange={(e) => change({ notes: e.target.value })}
                        />
                        <small>
                          {sample
                            ? sample.example
                              ? 'Prepared sample. Changes use local rules.'
                              : 'This sample uses local rules.'
                            : checking
                              ? 'Tidying your résumé while you type…'
                              : 'AI helps check your notes.'}{' '}
                          Only the lines you approve go on your résumé.
                        </small>
                        <div className="path-buttons">
                          <button className="path-action" onClick={review}>
                            Review my résumé <ArrowRight aria-hidden size={19} />
                          </button>
                          {sample && (!notes || (sample.example && notes !== sample.example.text)) && (
                            <button
                              className="path-link"
                              onClick={() => change({ notes: sample.example?.text ?? sample.notes })}
                            >
                              {notes ? 'Replace with' : 'Use'} {s.firstName}’s notes
                            </button>
                          )}
                          <button
                            className="path-link"
                            onClick={() => {
                              rewrite.current?.controller.abort()
                              setChecking(false)
                              change({ step: 'upload' })
                            }}
                          >
                            Change file
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
                {step === 'review' && master && (
                  <>
                    <p className="path-kicker">Your master résumé</p>
                    <h1 tabIndex={-1} ref={heading}>
                      Sound like you?
                    </h1>
                    <p>
                      Check the underlined numbers and where each line belongs. Tap any line to edit it. We’ll
                      reuse what you approve for future applications.
                    </p>
                    {notes && d.notesOmitted && (
                      <details className="path-paste">
                        <summary>We couldn’t verify some details, so we left them out. See your original notes.</summary>
                        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{notes}</p>
                      </details>
                    )}
                    {notes && !d.notesOmitted && !lines.length && (
                      <p role="status">
                        No new lines yet. Your notes are still here. Try describing one thing you did.
                      </p>
                    )}
                    <a className="path-skip" href="#approve">
                      Skip to approval
                    </a>
                    <ReviewMaster
                      master={master}
                      lines={lines}
                      update={change}
                      raw={d.raw}
                      original={d.before}
                      checks={d.checks}
                      unplaced={d.unplaced}
                    />
                    {keepOriginal && (
                      <p>We’ll keep your original notes separately so you can review them later.</p>
                    )}
                    {replacing && s.approvedMaster && (
                      <div className="path-confirm" id="replace-warning">
                        <h2>Replace your saved résumé?</h2>
                        <p>
                          Your saved résumé has {s.approvedMaster.experience.length} {s.approvedMaster.experience.length === 1 ? 'role' : 'roles'}.
                          This file will replace it. Any jobs or details missing here will be left out.
                          You can undo the replacement on the next screen.
                        </p>
                        <button
                          className="path-link"
                          onClick={() => {
                            const savedMaster = s.approvedMaster
                            if (!savedMaster) return
                            set({ ...empty, master: savedMaster, step: 'spill', notes,
                              recoveredNotes: d.recoveredNotes,
                              role: savedMaster.targetRoles?.[0] || savedMaster.headline,
                              city: savedMaster.location })
                            alert('')
                            info('Kept your saved résumé.')
                          }}
                        >
                          Keep saved résumé
                        </button>
                      </div>
                    )}
                    <div className="path-buttons">
                      <button
                        id="approve"
                        aria-describedby={replacing ? 'replace-warning' : undefined}
                        className="path-action"
                        onClick={approve}
                        disabled={lines.some((l) => !!l.ask || !l.roleId || !l.line.trim())}
                      >
                        {replacing ? 'Replace saved résumé' : 'All good'}
                      </button>
                      <button className="path-link" onClick={() => change({ step: 'spill' })}>
                        Back to my notes
                      </button>
                    </div>
                  </>
                )}
                {step === 'night' && (
                  <>
                    <div className="path-moon" aria-hidden="true" />
                    <p className="path-kicker">Night Shift</p>
                    <h1 tabIndex={-1} ref={heading}>
                      What should we
                      <br />
                      look for?
                    </h1>
                    <p>
                      {sample
                        ? 'We’ll try one night now with ten sample job alerts.'
                        : 'We’ll check your saved jobs for one good match.'}{' '}
                      You make the final call.
                    </p>
                    <div className="path-fields">
                      <label>
                        Job title
                        <input
                          maxLength={120}
                          value={role}
                          onChange={(e) => change({ role: e.target.value })}
                        />
                      </label>
                      <label>
                        Location
                        <input
                          maxLength={120}
                          value={city}
                          onChange={(e) => change({ city: e.target.value })}
                        />
                      </label>
                    </div>
                    {sample && (
                      <button
                        className="path-link"
                        onClick={() => change({ role: sample.role, city: sample.city })}
                      >
                        Use {s.firstName}’s search
                      </button>
                    )}
                    <div className="path-buttons">
                      <button
                        className="path-action"
                        disabled={!role.trim() || !city.trim()}
                        onClick={() => change({ step: 'morning' })}
                      >
                        <Moon aria-hidden size={19} />
                        {sample ? 'Start Night Shift' : 'Check saved jobs'}
                      </button>
                    </div>
                    {!sample && <FormPreferences owner={s.id} />}
                    {d.original && (
                      <small>
                        {d.replaced ? 'Saved résumé replaced.' : d.changed ? d.changed + ' new lines added.' : 'Master résumé saved.'}{' '}
                        <button className="path-link" onClick={undo}>
                          <Undo2 aria-hidden size={15} /> Undo
                        </button>
                      </small>
                    )}
                  </>
                )}
                {step === 'morning' && (
                  <>
                    <p className="path-kicker">{sample ? 'One sample night' : 'Your saved jobs'}</p>
                    <h1 tabIndex={-1} ref={heading}>
                      {pick ? 'Worth a look.' : oldPaste ? 'Time to refresh your saved jobs.' : s.jobs.length ? 'Nothing quite fits.' : 'No saved jobs yet.'}
                    </h1>
                    {pick ? (
                      <article className="path-job">
                        <p>{pick.job.company}</p>
                        <h2>{pick.job.title}</h2>
                        <p>
                          <MapPin aria-hidden size={18} /> {pick.job.location}
                        </p>
                        {pick.tailored.experience.find((r) => r.bullets.length)?.bullets[0] && (
                          <p className="path-why">
                            From your résumé
                            <br />
                            <strong>
                              {pick.tailored.experience.find((r) => r.bullets.length)?.bullets[0]}
                            </strong>
                          </p>
                        )}
                        <details>
                          <summary>See the résumé</summary>
                          {pick.tailored.experience.map((r) => (
                            <div key={r.id}>
                              <h3>
                                {r.role} · {r.company}
                              </h3>
                              <ul>
                                {r.bullets.map((b, i) => (
                                  <li key={i}>{b}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </details>
                        <button className="path-action" onClick={download}>
                          <Download aria-hidden size={18} />
                          Get my application
                        </button>
                        <small>Word résumé · Nothing has been sent.</small>
                        {pick.job.sourceAts === 'pasted' && !pick.job.url && !pick.job.directApplyUrl && (
                          <details>
                            <summary>See the pasted job description</summary>
                            <p className="whitespace-pre-wrap break-words">{pick.job.rawText}</p>
                          </details>
                        )}
                        {!sample && (pick.job.directApplyUrl || pick.job.url) && (
                          <JobQuestions
                            url={pick.job.directApplyUrl || pick.job.url || ''}
                            owner={s.id}
                            bullets={pick.tailored.experience.flatMap((r) => r.bullets)}
                          />
                        )}
                        {pick.job.url && /^https:\/\//i.test(pick.job.url) && (
                          <a className="path-link" target="_blank" rel="noreferrer" href={pick.job.url}>
                            Open employer’s posting ↗
                          </a>
                        )}
                      </article>
                    ) : !s.jobs.length ? (
                      <>
                        <p>Paste a job link or description in All tools. Then come back to check the fit.</p>
                        <Link className="path-action" href="/studio" prefetch={false}>
                          Open All tools <ArrowRight aria-hidden size={18} />
                        </Link>
                      </>
                    ) : (
                      <p>
                        {oldPaste ? (
                          <>
                            We skipped older pasted descriptions. We check them for three days, or seven if
                            confirmed open. If the job is still open, paste the current description in{' '}
                            <Link href="/studio" prefetch={false}>All tools</Link>.
                          </>
                        ) : (
                          'Try a different title or location. We’ll leave your résumé alone until there’s a match.'
                        )}
                      </p>
                    )}
                    <button className="path-link" onClick={() => change({ step: 'night' })}>
                      Change my search
                    </button>
                  </>
                )}
              </>
            )}
          </fieldset>
          {(!!busy || last) && (
            <p className="path-message" role="status">
              {busy || last}
            </p>
          )}
          {error && (
            <p className="path-message" role="alert">
              {error}
            </p>
          )}
        </section>
        {!jobs && step === 'upload' && <NightArt />}
      </main>
      <Bottom />
    </div>
  )
}
