'use client'
import { useEffect, useState } from 'react'
import { OnePath as Workspace } from './OnePath'
import { readPreviewAccess, type PreviewAccess } from '@/lib/preview-client'
import { PreviewView } from './PreviewAccess'
import './home-path.css'
import { Wordmark, NightArt, Bottom as PathFooter } from './PathBrand'

function Welcome() {
  const [state, setState] = useState<'start' | 'signing' | 'error'>('start')
  async function join() {
    setState('signing')
    try {
      const { getSupabaseBrowserClient } = await import('@/lib/supabase/browser')
      const client = getSupabaseBrowserClient()
      if (!client) throw Error()
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + '/auth/callback' },
      })
      if (error) throw error
    } catch {
      setState('error')
    }
  }
  return (
    <div className="path-shell">
      <header className="path-bar path-signin">
        <Wordmark />
        <a href="/extension">Chrome extension</a>
      </header>
      <main className="path-main path-guest">
        <div>
          <p className="path-kicker">Spill it. Sleep on it. Send it.</p>
          <h1>
            You do you.
            <br />
            We do the <em>paperwork.</em>
          </h1>
          <p>
            Bring the résumé you have. Talk through what’s missing. We’ll put your own words to work for the
            jobs you want.
          </p>
          <button className="path-action" disabled={state === 'signing'} onClick={join}>
            {state === 'signing' ? 'Opening Google…' : 'Sign in with Google'}
          </button>
          {state === 'error' && <p role="alert">Google didn’t open. Check your connection and try again.</p>}
          <a className="path-quiet" href="/studio">
            Try a sample first
          </a>
        </div>
        <NightArt />
      </main>
      <PathFooter />
    </div>
  )
}
export function HomePath() {
  const [access, setAccess] = useState<PreviewAccess | 'checking' | 'unavailable'>('checking')
  useEffect(() => {
    let mounted = true
    readPreviewAccess().then(
      (value) => {
        if (mounted) setAccess(value)
      },
      () => {
        if (mounted) setAccess('unavailable')
      }
    )
    return () => {
      mounted = false
    }
  }, [])
  if (access === 'checking')
    return (
      <main className="path-shell path-wait">
        <Wordmark />
        <p role="status">Opening YouDoYou…</p>
      </main>
    )
  if (access !== 'unavailable' && access.status === 'guest') return <Welcome />
  return (
    <PreviewView access={access}>
      <Workspace />
    </PreviewView>
  )
}
