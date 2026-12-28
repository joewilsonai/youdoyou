import Link from "next/link"
import type { ReactNode } from 'react'
export function HomeHeader({ children }: { children: ReactNode }) {
  return (
    <header className="path-bar">
      <Wordmark />
      {children}
    </header>
  )
}
export function Wordmark() {
  return (
    <Link href="/" prefetch={false} className="path-mark" aria-label="YouDoYou home">
      <span aria-hidden="true" />
    </Link>
  )
}
export function NightArt() {
  return (
    <div className="night-art" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
      <b />
      <span>Z</span>
      <span>Z</span>
      <span>Z</span>
    </div>
  )
}
export function Bottom() {
  return (
    <footer className="path-footer">
      <span>You do you. We do the paperwork.</span>
      <nav aria-label="Policies">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </nav>
    </footer>
  )
}
