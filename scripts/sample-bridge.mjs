import { registerHooks } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('../tests/eight/', import.meta.url))
const people = Object.fromEntries(
  fs.readdirSync(dir).map((f) => [f.split('.')[0], JSON.parse(fs.readFileSync(dir + f))])
)
const origin = 'http://127.0.0.1:43420'
const accounts = new Map()
if (
  process.env.YDY_SAMPLE_ONLY !== 'yes' ||
  process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:43419'
)
  throw Error('Start with npm run sample')
const resolve = registerHooks({
  resolve: (s, c, next) => next(s === './workspace-utils' ? './workspace-utils.ts' : s, c),
})
const { workspaceFromTrackerRow } = await import('../src/lib/tracker-import.ts')
resolve.deregister()
const examples = JSON.parse(fs.readFileSync(new URL('../tests/sample/examples.json', import.meta.url)))
const encode = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
function create(a) {
  const id = randomUUID(),
    version = randomUUID()
  const user = {
    id,
    role: 'authenticated',
    aud: 'authenticated',
    email: a.email,
    user_metadata: { name: a.name },
    app_metadata: { provider: 'google' },
    created_at: new Date().toISOString(),
  }
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 30
  const token =
    encode({ alg: 'HS256', typ: 'JWT' }) +
    '.' +
    encode({ sub: id, role: user.role, aud: user.aud, exp }) +
    '.Zml4dHVyZQ'
  const cookie =
    'sb-127-auth-token=base64-' +
    encode({
      user,
      access_token: token,
      refresh_token: 'fixture-refresh',
      expires_at: exp,
      expires_in: 108000,
      token_type: 'bearer',
    })
  const jobs = [
    a.job,
    ...Object.values(people)
      .filter((p) => p.id !== a.id)
      .map((p) => p.job),
    {
      ...a.job,
      title: 'Temporary office assistant',
      company: 'Test Staffing',
      url: 'https://example.test/assistant',
    },
    { ...a.job, location: 'Honolulu, HI', company: 'Far Side Test', url: 'https://example.test/elsewhere' },
  ]
  const workspaces = jobs.map((j, i) => {
    const t = new Date().toISOString()
    const w = workspaceFromTrackerRow(
      {
        ...j,
        score: null,
        date: '',
        statusText: 'Saved',
        status: 'shortlisted',
        warmth: 'cold',
        contactNames: [],
        notes: '',
        salaryRange: '',
      },
      t,
      i
    )
    return {
      ...w,
      id: 'alert-' + i,
      statusHistory: [{ id: 'saved-' + i, type: 'status_change', label: 'Saved', timestamp: t }],
      job: {
        ...w.job,
        ...j,
        id: 'job-' + i,
        sourceAts: 'direct',
        rawText: j.description,
        livenessStatus: 'unknown',
      },
    }
  })
  workspaces.push(workspaces.shift())
  const obj = {
    user,
    token,
    cookie,
    a,
    version,
    vault: { onboardingCompleted: false, masterResume: null, boardCards: [], updatedAt: null },
    lizMemory: [],
    workspaces,
  }
  if (accounts.size >= 64) accounts.delete(accounts.keys().next().value)
  accounts.set(id, obj)
  return obj
}
function listen(port, handle) {
  const s = http.createServer(async (req, res) => {
    const end = (v, code = 200) => {
      res.writeHead(code, {
        'content-type': typeof v === 'string' ? 'text/plain' : 'application/json',
        'cache-control': 'no-store',
      })
      res.end(typeof v === 'string' ? v : JSON.stringify(v))
    }
    if (req.headers.host !== '127.0.0.1:' + port || (req.headers.origin && req.headers.origin !== origin))
      return end('Loopback only', 403)
    try {
      await handle(req, res, end)
    } catch {
      if (!res.headersSent) end('Fixture error', 503)
      else res.destroy()
    }
  })
  s.listen(port, '127.0.0.1', () => console.log('local only', port))
}
listen(43419, async (req, res, end) => {
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader(
    'Access-Control-Allow-Headers',
    'authorization,apikey,content-type,x-client-info,x-supabase-api-version'
  )
  if (req.method === 'OPTIONS') return end('', 204)
  const path = req.url.split('?')[0]
  if (path === '/auth/v1/user') {
    const row = [...accounts.values()].find((a) => req.headers.authorization === 'Bearer ' + a.token)
    return row ? end(row.user) : end({}, 401)
  }
  if (path === '/auth/v1/logout') return end('', 204)
  if (req.headers.apikey !== 'fiction-service' || !path.startsWith('/rest/v1/rpc/')) return end({}, 403)
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 3e6) return end({}, 413)
  }
  const b = JSON.parse(text),
    a = accounts.get(b.p_user_id || b.p_user)
  if (!a) return end({}, 403)
  const action = path.split('/').at(-1)
  if (action === 'ydy_access')
    return end({
      status: 'active',
      enabled: true,
      used: 0,
      limit: 50,
      people: 8,
      waiting: 0,
      runs: 0,
      budgetMicros: 0,
      spentMicros: 0,
    })
  if (b.p_version && b.p_version !== a.version) return end({ code: 'PT409' }, 409)
  if (action === 'youdoyou_read_vault')
    return end({
      version: a.version,
      workspaces: a.workspaces,
      vault: a.vault,
      lizMemory: a.lizMemory,
      nextOffset: null,
    })
  if (action === 'youdoyou_save_vault') {
    const { workspaces = [], lizMemory, deletedIds = [], ...rest } = b.p_patch
    const all = new Map(a.workspaces.map((w) => [w.id, w]))
    for (const w of workspaces) all.set(w.id, w)
    for (const id of deletedIds) all.delete(id)
    a.workspaces = [...all.values()]
    if (lizMemory) a.lizMemory = lizMemory
    Object.assign(a.vault, rest)
    a.version = randomUUID()
    return end({ version: a.version, savedAt: new Date().toISOString() })
  }
  if (action === 'youdoyou_clear_career_data') {
    a.vault = { masterResume: null, onboardingCompleted: false, boardCards: [] }
    a.workspaces = []
    a.lizMemory = []
    a.version = randomUUID()
    return end(true)
  }
  return end({}, 404)
})
function currentAccount(req) {
  return [...accounts.values()].find((a) => (req.headers.cookie || '').split('; ').includes(a.cookie))
}
listen(43420, async (req, res, end) => {
  const url = new URL(req.url, origin)
  if (url.origin !== origin) return end('', 403)
  if (url.pathname === '/__fixture') return end('eight-local-only')
  if (url.pathname.startsWith('/sample/')) {
    if (req.method !== 'GET') return end('', 405)
    if (!currentAccount(req) && /(?:^|; )sb-127-auth-token=/.test(req.headers.cookie || '')) {
      const existing = (req.headers.cookie || '').split('; ').find((x) => x.startsWith('sb-127-auth-token='))
      try {
        if (
          !JSON.parse(
            Buffer.from(existing.split('base64-')[1], 'base64url').toString()
          ).access_token.endsWith('.Zml4dHVyZQ')
        )
          return end('Use a separate browser profile for the sample.', 409)
      } catch {
        return end('Use a separate browser profile for the sample.', 409)
      }
    }
    const key = url.pathname.slice(8)
    if (!Object.hasOwn(people, key)) return end('', 404)
    const a = create(people[key])
    res.writeHead(302, {
      'Cache-Control': 'no-store',
      'Set-Cookie': a.cookie + '; SameSite=Strict; Path=/; Max-Age=108000',
      Location: '/',
    })
    return res.end()
  }
  const current = currentAccount(req)
  if (url.pathname === '/__sample') {
    if (!current) return end({}, 403)
    const a = current.a
    return end({
      example: examples[a.id],
      name: a.name,
      resume: a.resume,
      role: a.role,
      city: a.city,
      notes: [
        a.facts[0],
        a.guesses[0],
        a.facts[1],
        a.failure,
        ...a.facts.slice(2),
        a.guesses[1],
        'Keep this customer private: ' + a.privateName,
      ].join('\n'),
    })
  }
  if (
    url.pathname.startsWith('/api/') &&
    !/^\/api\/(access|vault|parse-resume|quota|spill-voice|linkedin-queue)(\/|$)/.test(url.pathname)
  )
    return end({ error: 'This action is off in the local sample.' }, 403)
  const headers = { ...req.headers }
  delete headers.authorization
  delete headers['x-forwarded-host']
  delete headers['x-forwarded-proto']
  if (!current) delete headers.cookie
  else headers.cookie = current.cookie
  const r = http.request(
    { host: '127.0.0.1', port: 43421, path: req.url, method: req.method, headers },
    (up) => {
      delete up.headers['set-cookie']
      res.writeHead(up.statusCode, up.headers)
      up.pipe(res)
    }
  )
  r.on('error', () => {
    if (!res.headersSent) end('Local build is starting. Reload shortly.', 503)
  })
  req.pipe(r)
})
