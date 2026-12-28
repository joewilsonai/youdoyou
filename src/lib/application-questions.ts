// Answers stay with this browser profile. Only the posting coordinates are
// needed to read public questions. Nothing from the résumé goes to that board.
export type Preferences = {
  preferredFirstName?: string
  preferredLastName?: string
  city?: string
  state?: string
  postalCode?: string
  country?: string
  authorized?: 'Yes' | 'No'
  sponsorship?: 'Yes' | 'No'
  start?: string
}
export type FormQuestion = { label: string; required: boolean; options: string[] }
export type FormSnapshot = { id: string; location: string; questions: FormQuestion[] }
export type Proposed = { question: string; answer: string; source: 'user' | 'resume'; evidence?: string }
export function greenhouseKey(value: unknown) {
  if (typeof value !== 'string' || value.length > 1500) return
  const m = value.match(
    /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-zA-Z0-9_-]{1,80})\/jobs\/(\d{1,18})(?:\/application)?\/?(?:[?#].*)?$/
  )
  return m ? m[1] + '/' + m[2] : undefined
}
function text(v: unknown, max = 160) {
  return typeof v === 'string' && v.length <= max && !/[<>{}\p{Cc}\p{Cf}]|https?:|www\.|@|\d{9}/iu.test(v)
    ? v.trim()
    : ''
}
export function preferences(v: unknown): Preferences {
  const out: Preferences = {}
  if (v && typeof v === 'object') {
    const raw = v as Record<string, unknown>
    for (const k of [
      'preferredFirstName',
      'preferredLastName',
      'city',
      'state',
      'country',
      'postalCode',
      'start',
    ] as const) {
      const s = text(raw[k], 85)
      if (s) out[k] = s
    }
    for (const k of ['authorized', 'sponsorship'] as const) {
      const s = raw[k]
      if (s === 'Yes' || s === 'No') out[k] = s
    }
  }
  return out
}
export function boardSnapshot(id: string, data: unknown): FormSnapshot | undefined {
  if (!data || typeof data !== 'object') return
  const obj = data as Record<string, unknown>
  if (String(obj.id) !== id.split('/')[1] || !Array.isArray(obj.questions) || obj.questions.length > 150)
    return
  const questions: FormQuestion[] = []
  const location = text((obj.location as { name?: unknown })?.name, 300)
  for (const q of obj.questions) {
    const label = text(q?.label, 300)
    if (!label || typeof q?.required !== 'boolean' || !Array.isArray(q.fields)) {
      questions.push({
        label: 'Check this question on the employer’s form.',
        required: q?.required !== false,
        options: [],
      })
      continue
    }
    const field = q.fields[0]
    const options: string[] =
      field?.type === 'multi_value_single_select' && Array.isArray(field.values) && field.values.length <= 20
        ? field.values.map((v: { label: unknown }) => text(v?.label, 80)).filter(Boolean)
        : []
    questions.push({ label, required: q.required, options })
  }
  return { id, location, questions }
}
export function inUS(location: string) {
  return location
    .split(/\s*(?:;|•|\bor\b)\s*/i)
    .every(
      (part) =>
        /(?:^|,\s*|\s-\s)(?:USA?|United States(?: of America)?)(?: \(Remote\)| - Remote)?$/i.test(part) ||
        /^[A-Za-z .'-]+,\s*(?:A[LKSZR]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])(?: \d{5})?$/.test(
          part
        )
    )
}
export function proposeFormAnswers(form: FormSnapshot, prefs: Preferences, bullets: string[]): Proposed[] {
  const result: Proposed[] = []
  for (const q of form.questions) {
    const question = q.label
    const label = question
      .toLowerCase()
      .replace(/[,?]/g, '')
      .replace(/\b(?:united states(?: of america)?|u\.?s\.?a?)\b\.?/g, 'usa')
      .replace(/\s+/g, ' ')
      .trim()
    if (form.questions.filter((x) => x.label === question).length !== 1) continue
    if (
      prefs.start &&
      !q.options.length &&
      /^(?:(?:what is )?your (?:earliest )?start date|(?:earliest )?start date|when (?:can|could|would) you start|when are you available to start)$/.test(
        label
      )
    ) {
      result.push({ question, answer: prefs.start, source: 'user' })
      continue
    }
    if (!q.options.includes('Yes') || !q.options.includes('No')) continue
    if (inUS(form.location) || /\busa\b/.test(label)) {
      let answer
      if (
        /^are you (?:currently )?(?:legally )?(?:authorized|permitted) to work(?: lawfully)?(?: in (?:the )?(?:usa|country in which you are applying|country where this role is based))?$/.test(
          label
        )
      )
        answer = prefs.authorized
      if (
        /^(?:will you now or in the future|do you now or will you in the future) (?:need|require) (?:visa |immigration |employment )?sponsorship(?: for (?:a visa|employment visa status))?(?: (?:to (?:legally )?work )?in (?:the )?(?:usa|country in which you are applying))?$/.test(
          label
        )
      )
        answer = prefs.sponsorship
      if (answer) result.push({ question, answer, source: 'user' })
    }
    // Only a direct claim of use supports a simple tool question. Leave years,
    // levels, alternatives, certifications and compound requirements alone.
    const tool = label.match(
      /^(?:have you used|do you have experience (?:using|with)) (excel|python|sql|jira|tableau|salesforce|javascript|typescript|kubernetes|power bi)$/
    )?.[1]
    if (tool) {
      const evidence = bullets.find(
        (s) =>
          new RegExp('^(?:Used|Built (?:a |an )?) ?' + tool + '\\b', 'i').test(s) &&
          !/\b(?:never|not|failed|unsuccessful|example|hypothetical|training|learning|class|attempted)\b/i.test(
            s
          )
      )
      if (evidence) result.push({ question, answer: 'Yes', source: 'resume', evidence })
    }
  }
  return result
}
export async function loadQuestions(url: string, signal?: AbortSignal) {
  const id = greenhouseKey(url)
  if (!id) return
  try {
    const response = await fetch('/api/application-questions', {
      method: 'POST',
      signal: signal || AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
      redirect: 'error',
      cache: 'no-store',
    })
    if (!response.ok) return
    const data = await response.json()
    if (data?.id === id && typeof data.location === 'string' && Array.isArray(data.questions))
      return data as FormSnapshot
  } catch {
    /* Reviewing the employer's page directly always remains possible. */
  }
}
