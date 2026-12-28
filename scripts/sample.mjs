// Run a local, disposable preview with no production services or credentials.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
process.umask(0o077)
if (process.platform === 'win32' || Number(process.versions.node.split('.')[0]) < 24)
  throw Error('Use Node 24.2+ on macOS, Linux or WSL.')
if (readdirSync('.').some((f) => /^\.env(?:$|\.)/.test(f) && f !== '.env.example'))
  throw Error('For sample mode, use a fresh clone without .env files.')
const dir = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ydy-'))
const origin = 'http://127.0.0.1:43420'
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  NEXT_TELEMETRY_DISABLED: '1',
  YDY_SAMPLE_ONLY: 'yes',
  NEXT_PUBLIC_YDY_DEMO: 'eight',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:43419',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fiction-only',
  SUPABASE_SERVICE_ROLE_KEY: 'fiction-service',
  YDY_DEDICATED_DB: 'true',
  YDY_PREVIEW_OPEN: 'true',
  YDY_SPILL_ORIGIN: origin,
  YDY_SPILL_MODE: 'sample',
  YDY_SPILL_SOCKET: join(dir, 'audio.sock'),
  YDY_SPILL_AUDIO: resolve('tests/sample/example.pcm'),
}
const children = new Set()
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => stop(0))
function start(args, long = true) {
  const child = spawn(process.execPath, args, { env, stdio: 'inherit' })
  children.add(child)
  child.once('exit', (code) => {
    children.delete(child)
    if (long) stop(code || 1)
  })
  return child
}
const next = 'node_modules/next/dist/bin/next'
try {
  const [code] = await once(start([next, 'build'], false), 'exit')
  if (code !== 0 || stopping) throw Error('Sample build stopped.')
  start(['scripts/sample-bridge.mjs'])
  start(['src/lib/spill-voice-relay.mjs'])
  start([next, 'start', '-H', '127.0.0.1', '-p', '43421'])
  for (let i = 0; !stopping; i++) {
    if (i >= 80) throw Error('The sample didn’t start. Check local ports 43319 and 43419–43421.')
    await pause(250)
    try {
      const res = await fetch(origin + '/api/access', {
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      })
      if (res.ok && (await res.json()).status === 'guest') break
    } catch {}
  }
  if (!stopping)
    console.log(
      '\nOpen ' + origin + '/sample/welder\nOnly use fictional information. Ctrl+C stops the sample.\n'
    )
} catch (e) {
  stop(1)
  console.error(e.message)
}
