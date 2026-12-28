import type { Writing } from './path-writing'
import type { JobPosting, MasterResume } from './types'
import { findNonOverlappingSlot, getUnfoldedCanvasNotes, type BrainDumpCard } from './board-sync'
import { isRecord, validMaster } from './ai-input'
import { openStudioStorage, studioStorage, saveMasterResume, STUDIO_OWNER_KEY } from './storage'
import { loadVaultJobs } from './vault-sync'
import { openAlert } from './morning-jobs'
import type { SpillLine } from './spill-notes'

export type Step = 'upload' | 'spill' | 'review' | 'night' | 'morning'
export type Draft = {
  step: Step
  master?: MasterResume
  original?: MasterResume
  replaced?: boolean
  notes: string
  notesOmitted?: boolean
  undoNotesText?: string
  recoveredNotes?: string[]
  lines: SpillLine[]
  before?: MasterResume
  checks?: string[]
  unplaced?: string[]
  ask?: string[]
  role: string
  city: string
  noteRole?: string
  raw?: string
  changed?: number
  rev?: string
}
export type Sample = {
  name: string
  resume: string
  role: string
  city: string
  notes: string
  example?: { text: string; writing: Writing; lines: SpillLine[] }
}
export type Session = {
  id: string
  version: string
  vaultCreatedAt?: string
  firstName: string
  board: BrainDumpCard[]
  approvedMaster?: MasterResume
  jobs: JobPosting[]
  sample?: Sample
}
export const pathKey = 'youdoyou.path.v1'
export const empty: Draft = { step: 'upload', notes: '', lines: [], role: '', city: '' }
// Each window owns its in-flight requests. A tab can change identities before
// a network response resolves, even when both accounts use the same browser.
const reviewCard = new WeakMap<Session, string>()
function owner() {
  try {
    return window.localStorage.getItem(STUDIO_OWNER_KEY)
  } catch {
    return undefined
  }
}
function readableDraft(value: unknown): value is Draft {
  if (
    !isRecord(value) ||
    typeof value.step !== 'string' ||
    !['upload', 'spill', 'review', 'night', 'morning'].includes(value.step) ||
    typeof value.role !== 'string' ||
    typeof value.city !== 'string' ||
    typeof value.notes !== 'string' ||
    (value.undoNotesText !== undefined && typeof value.undoNotesText !== 'string') ||
    (value.replaced !== undefined && typeof value.replaced !== 'boolean') ||
    (value.notesOmitted !== undefined && typeof value.notesOmitted !== 'boolean') ||
    !Array.isArray(value.lines)
  )
    return false
  if (value.step !== 'upload' && !validMaster(value.master)) return false
  if (
    [value.ask, value.checks, value.unplaced, value.recoveredNotes].some(
      (a) => a !== undefined && (!Array.isArray(a) || a.some((v) => typeof v !== 'string'))
    )
  )
    return false
  if (value.before !== undefined && !validMaster(value.before)) return false
  if (value.original !== undefined && !validMaster(value.original)) return false
  return value.lines.every(
    (row) =>
      isRecord(row) &&
      typeof row.id === 'string' &&
      typeof row.line === 'string' &&
      typeof row.roleId === 'string' &&
      (row.ask === undefined || typeof row.ask === 'string')
  )
}
// PostgreSQL jsonb reorders object keys. Arrays (especially role order) are significant.
function sameSnapshot(left: unknown, right: unknown) {
  const canonical = (value: unknown) =>
    JSON.stringify(value, (_, item) =>
      isRecord(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item
    )
  return canonical(left) === canonical(right)
}

export function safeSave(
  session: Session,
  draft: Draft,
  pendingReplacement?: { master: MasterResume; card: BrainDumpCard | null }
) {
  const storage = studioStorage()
  if (!storage || storage.getItem(STUDIO_OWNER_KEY) !== session.id) throw new Error('Storage unavailable')
  // An early reload can see the review while its PUT is still in flight.
  // Leave that exact snapshot in place until the draft or server state changes.
  if (!pendingReplacement && draft.step === 'review' && draft.raw && session.vaultCreatedAt) {
    const raw = storage.getItem(pathKey)
    if (raw) {
      let cache: unknown
      try {
        cache = JSON.parse(raw)
      } catch {
        /* Replace malformed cache entries below. */
      }
      if (isRecord(cache) && isRecord(cache.pendingReplacement) && cache.owner === session.id &&
          cache.version === session.version && cache.vaultCreatedAt === session.vaultCreatedAt &&
          sameSnapshot(cache.baseMaster, session.approvedMaster) && sameSnapshot(cache.draft, draft)) return
    }
  }
  storage.setItem(
    pathKey,
    JSON.stringify({
      owner: session.id,
      version: session.version,
      vaultCreatedAt: session.vaultCreatedAt,
      // After approval draft.master already holds the committed snapshot.
      baseMaster: draft.step === 'night' || draft.step === 'morning' ? undefined : session.approvedMaster ?? null,
      reviewCard: reviewCard.get(session),
      pendingReplacement,
      draft,
    })
  )
}
export async function openPath(signal: AbortSignal) {
  const initialOwner = owner()
  const res = await fetch('/api/vault', { cache: 'no-store', signal })
  if (!res.ok) throw new Error()
  const data = await res.json()
  if (!data.authenticated || !data.user?.id || !data.version || !data.vault) throw new Error()
  const id = data.user.id
  const work = await loadVaultJobs(data)
  const jobs = work.filter((w) => w.job && openAlert(w)).map((w) => w.job)
  const board: BrainDumpCard[] = Array.isArray(data.vault.boardCards) ? data.vault.boardCards : []
  const master = data.vault.masterResume
  if (master != null && !validMaster(master)) throw new Error('Invalid saved résumé')
  const session: Session = {
    approvedMaster: master ?? undefined,
    id,
    firstName: String(data.user.name || '').split(' ')[0],
    version: data.version,
    vaultCreatedAt: typeof data.vaultCreatedAt === 'string' ? data.vaultCreatedAt : undefined,
    board,
    jobs,
  }
  if (process.env.NEXT_PUBLIC_YDY_DEMO === 'eight' && location.origin === 'http://127.0.0.1:43420') {
    const response = await fetch('/__sample', { cache: 'no-store', signal })
    if (response.ok) session.sample = await response.json()
  }
  const currentOwner = owner()
  if (signal.aborted || (currentOwner !== initialOwner && currentOwner !== id)) throw new Error()
  openStudioStorage(id)
  const storage = studioStorage()
  const raw = storage?.getItem(pathKey)
  let recoveredNotes: string[] | undefined
  if (raw) {
    let cache: unknown
    try {
      cache = JSON.parse(raw)
    } catch {
      /* Discard incomplete drafts below. */
    }
    if (isRecord(cache) && cache.owner === id && readableDraft(cache.draft)) {
      const approved = cache.draft.step === 'night' || cache.draft.step === 'morning'
      const sameVault = !!session.vaultCreatedAt && cache.vaultCreatedAt === session.vaultCreatedAt
      // Old clients have no creation stamp. Only an identical revision is safe for them.
      const sameRevision = cache.version === session.version && (sameVault || !cache.vaultCreatedAt)
      const base = approved ? cache.draft.master : cache.baseMaster
      // A lost response can leave the pre-save review in this browser. Only offer Undo
      // for this exact replacement, using the current server version for any later save.
      const pending = cache.pendingReplacement
      if (sameVault && typeof cache.version === 'string' && !sameRevision &&
          cache.draft.step === 'review' && cache.draft.raw && validMaster(base) &&
          validMaster(master) && isRecord(pending) && sameSnapshot(pending.master, master) &&
          !sameSnapshot(base, master)) {
        const card = pending.card
        const text = cache.draft.lines.map((line) => line.line).join('\n')
        const matched = isRecord(card) && typeof card.id === 'string' &&
          card.id.startsWith('path-notes-') && card.source === 'user_note' &&
          card.title === 'Spill It' && card.folded === true && card.text === text &&
          board.find((current) => current.id === card.id && sameSnapshot(current, card))
        if (matched || (!text && card === null)) {
          if (matched) reviewCard.set(session, matched.id)
          return { session, draft: {
            ...empty, step: 'night' as const, master, original: base, replaced: true,
            city: cache.draft.city, role: cache.draft.role, lines: cache.draft.lines,
            recoveredNotes: cache.draft.recoveredNotes, undoNotesText: cache.draft.notes,
          } }
        }
      }
      // Reuse the draft, never the old jobs, board, revision or application source.
      if ((sameRevision || (sameVault && sameSnapshot(base, master ?? null))) &&
          (!approved || validMaster(master))) {
        if (
          typeof cache.reviewCard === 'string' &&
          cache.reviewCard.startsWith('path-notes-') &&
          board.some((c) => c.id === cache.reviewCard && c.title === 'Spill It' && c.folded)
        ) {
          reviewCard.set(session, cache.reviewCard)
        }
        return { session, draft: approved ? { ...cache.draft, master } : cache.draft }
      }
      // Studio changed the résumé itself. Keep private wording available to copy,
      // but never replay a previous approval or attach its lines to different roles.
      if (sameVault) {
        recoveredNotes = [...new Set([
          ...(cache.draft.recoveredNotes ?? []), cache.draft.notes, cache.draft.undoNotesText ?? '',
        ].filter((text) => text.trim()))]
      }
    }
    if (!recoveredNotes?.length) storage?.removeItem(pathKey)
  }
  const notes = getUnfoldedCanvasNotes(board)
    .map((c) => c.text)
    .join('\n')
    .slice(0, 40000)
  const draft: Draft =
    master?.fullName && master?.experience?.length
      ? {
          ...empty,
          step: 'spill',
          master,
          notes,
          role: master.targetRoles?.[0] || '',
          city: master.location || '',
        }
      : { ...empty, notes }
  if (recoveredNotes?.length) draft.recoveredNotes = recoveredNotes
  return { session, draft }
}
export async function saveApproved(
  session: Session,
  master: MasterResume,
  notes: string,
  undo = false,
  unverified = '',
  replacement?: Draft
) {
  const previous = reviewCard.get(session)
  const cardId = !undo && notes.trim() ? 'path-notes-' + crypto.randomUUID() : undefined
  // Only undo the note created by this review. Preserve earlier approvals
  // and unrelated cards, including any legacy card called path-notes.
  const boardCards = session.board.filter((card) => !undo || !previous || card.id !== previous)
  if (cardId)
    boardCards.push({
      id: cardId,
      source: 'user_note',
      tag: 'raw',
      createdAt: new Date().toISOString(),
      ...findNonOverlappingSlot(boardCards, { text: notes }),
      z: boardCards.length + 1,
      folded: true,
      title: 'Spill It',
      text: notes,
    })
  // The checker gives us an omission count, not source spans. Preserve the original
  // separately, even on Undo. Never pass it to the normal canvas evidence pipeline.
  if (!undo && unverified.trim() &&
      !boardCards.some((card) => card.source === 'spill_draft' && card.text === unverified)) {
    boardCards.push({
      id: 'spill-draft-' + crypto.randomUUID(),
      source: 'spill_draft',
      tag: 'raw',
      createdAt: new Date().toISOString(),
      ...findNonOverlappingSlot(boardCards, { text: unverified }),
      z: boardCards.length + 1,
      folded: false,
      title: 'Spill It · Original notes for review',
      text: unverified,
    })
  }
  if (!undo && replacement && session.approvedMaster && session.vaultCreatedAt) {
    // Preserve the actual approved values (including timestamps) before sending.
    // A failed storage write must never spill private data into a different store.
    try {
      const card = cardId ? boardCards.find((card) => card.id === cardId) : null
      safeSave(session, replacement, { master, card: card ?? null })
    } catch {
      const currentOwner = owner()
      if (currentOwner !== undefined && currentOwner !== session.id)
        throw Error('Your account changed. Reload to see your saved work.')
    }
  }
  const res = await fetch('/api/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      version: session.version,
      ownerId: session.id,
      masterResume: master,
      boardCards,
      onboardingCompleted: true,
    }),
  })
  if (!res.ok) throw Error('We couldn’t save your changes. Reload to check the latest version.')
  const state = await res.json()
  if (!state.ok || !state.version) throw Error('Please reload before editing.')
  const currentOwner = owner()
  if (currentOwner !== undefined && currentOwner !== session.id)
    throw Error('Your account changed. Reload to see your saved work.')
  if (cardId) reviewCard.set(session, cardId)
  else reviewCard.delete(session)
  session.version = state.version
  session.board = boardCards
  session.approvedMaster = master
  saveMasterResume(master)
}
