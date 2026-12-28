'use client'
import { useEffect, useState } from 'react'
import { OnePath as Workspace } from './OnePath'
import { readPreviewAccess, rememberOwnerLanding, resumeOwnerLanding, type PreviewAccess } from '@/lib/preview-client'
import { PreviewView } from './PreviewAccess'
import { OwnerEmailSignIn } from './OwnerEmailSignIn'
import './home-path.css'
import { Wordmark, NightArt, Bottom as PathFooter } from './PathBrand'

function Welcome({ login }: { login: PreviewAccess['login'] }) {
  const [state, setState] = useState<'start' | 'signing' | 'error' | 'callback'>(() =>
    typeof window !== 'undefined' && new URL(window.location.href).searchParams.has('auth_error') ? 'callback' : 'start'
  )
  async function join() {
    setState('signing')
    try {
      const { getSupabaseBrowserClient } = await import('@/lib/supabase/browser')
      const client = getSupabaseBrowserClient()
      if (!client) throw Error()
      rememberOwnerLanding()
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
        <span>Owner access</span>
      </header>
      <main className="path-main path-guest">
        <div>
          <h1>Private <em>workspace.</em></h1>
          <p>Only the owner can open this workspace. Registration is closed.</p>
          {state === 'callback' && <p role="alert">Sign-in didn’t finish. Please try again.</p>}
          {login === 'email' ? (
            <OwnerEmailSignIn />
          ) : login === 'google' ? (
            <button className="path-action" disabled={state === 'signing'} onClick={join}>
              {state === 'signing' ? 'Opening Google…' : 'Sign in with Google'}
            </button>
          ) : (
            <p role="status">Sign-in is temporarily unavailable.</p>
          )}
          {state === 'error' && <p role="alert">Google didn’t open. Check your connection and try again.</p>}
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
        if (!mounted || (value.status === 'active' && resumeOwnerLanding())) return
        setAccess(value)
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
  if (access !== 'unavailable' && access.status === 'guest') return <Welcome login={access.login} />
  return (
    <PreviewView access={access}>
      <Workspace />
    </PreviewView>
  )
}
