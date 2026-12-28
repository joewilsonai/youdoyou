'use client'

import { type FormEvent, useEffect, useRef, useState } from 'react'
import { rememberOwnerLanding } from '@/lib/preview-client'

export function OwnerEmailSignIn() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState<'send' | 'verify' | null>(null)
  const [error, setError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const recentRequests = useRef(new Map<string, number>())
  const [reuse, setReuse] = useState(false)
  const codeField = useRef<HTMLInputElement>(null)
  const busy = pending !== null

  useEffect(() => {
    if (!seconds) return
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])

  async function submit(action: 'send' | 'verify') {
    if (busy || (action === 'send' && seconds > 0)) return
    setError('')
    const address = email.trim().toLowerCase()
    if (action === 'send') {
      const remaining = (recentRequests.current.get(address) ?? 0) - Date.now()
      if (remaining > 0) {
        setReuse(true)
        setSeconds(Math.ceil(remaining / 1000))
        setSent(true)
        return
      }
    }
    setPending(action)
    try {
      const response = await fetch('/api/owner/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'verify' ? { email, code } : { email }),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok || (await response.json()).ok !== true) {
        if (action === 'verify' && response.status === 400) {
          setError('That code didn’t work. Check the latest email or request a new code.')
          codeField.current?.select()
          return
        }
        throw Error()
      }
      if (action === 'verify') {
        rememberOwnerLanding()
        window.location.replace('/')
        return
      }
      const now = Date.now()
      for (const [key, until] of recentRequests.current) {
        if (until <= now) recentRequests.current.delete(key)
      }
      recentRequests.current.set(address, now + 60_000)
      setReuse(false)
      setCode('')
      setSent(true)
      setSeconds(60)
      codeField.current?.focus()
    } catch {
      setError('We couldn’t finish that request. Check your connection and try again.')
    } finally {
      setPending(null)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submit(sent ? 'verify' : 'send')
  }

  return (
    <form className="max-w-sm" onSubmit={onSubmit} method="post">
      {sent ? (
        <>
          <p role="status">
            {reuse ? 'Use the code already requested for ' : 'If this is the owner’s email, look for a one-time code at '}
            <strong>{email}</strong>.
          </p>
          <label>
            Sign-in code
            <input
              ref={codeField}
              key="code"
              autoFocus
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6,10}"
              maxLength={10}
              required
              readOnly={busy}
              value={code}
              onChange={event => setCode(event.target.value.replace(/\s/g, ''))}
            />
          </label>
        </>
      ) : (
        <label>
          Owner email
          <input
            key="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            readOnly={busy}
            value={email}
            onChange={event => setEmail(event.target.value)}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="path-action mt-5" disabled={busy}>
        {pending === 'send' ? 'Requesting code…' : pending === 'verify' ? 'Signing in…' : sent ? 'Sign in' : 'Email me a code'}
      </button>
      {sent && (
        <div className="path-buttons">
          <button type="button" className="path-link" disabled={busy || seconds > 0} onClick={() => void submit('send')}>
            {seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
          </button>
          <button
            type="button"
            className="path-link"
            disabled={busy}
            onClick={() => {
              setSent(false)
              setSeconds(0)
              setCode('')
              setError('')
            }}
          >
            Change email
          </button>
        </div>
      )}
    </form>
  )
}
