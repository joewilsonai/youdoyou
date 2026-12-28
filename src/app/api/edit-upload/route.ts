import { callStructuredJson } from '@/lib/ai-provider'
import { isRecord, isText } from '@/lib/ai-input'
import { authorizeRun, getQuota, readInput, requireAccess, routeError } from '@/lib/rate-limit'
import { editUpload } from '@/lib/path-writing'

export const maxDuration = 120
const headers = { 'Cache-Control': 'private, no-store' }
export async function POST(request: Request) {
  try {
    const { userId } = await requireAccess(request)
    const body = await readInput<unknown>(request)
    if (
      !isRecord(body) ||
      body.owner !== userId ||
      Object.keys(body).some((k) => !['raw', 'owner'].includes(k)) ||
      !isText(body.raw, 30000) ||
      !body.raw.trim() ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' ||
      ['x-byok-key', 'x-gemini-key', 'x-openrouter-key'].some((k) => request.headers.has(k))
    )
      return Response.json({}, { status: 400, headers })
    const q = await getQuota()
    // Preserve enough calls for the user's Spill It draft and checker.
    if (!q.hostedKeyAvailable || Math.min(q.remaining, q.globalRemaining) < 4)
      return Response.json({}, { status: 429, headers })
    let count = 0
    const result = await editUpload(body.raw, async (phase, input) => {
      if (request.signal.aborted || ++count > 4) throw Error()
      if (phase === 'edit' && count > 1) {
        const left = await getQuota()
        if (Math.min(left.remaining, left.globalRemaining) < 4) throw Error()
      }
      const grant = await authorizeRun(request, { mode: 'free_hosted' }, 'master-resume')
      if (grant.userId !== userId || grant.byok || !grant.onUsage) throw Error()
      const { apiKey, model, provider, onUsage } = grant
      const { data } = await callStructuredJson<unknown>({
        ...input,
        apiKey,
        model,
        provider,
        onUsage: {
          ...onUsage,
          record(env) {
            if (
              !isRecord(env) ||
              env.error ||
              !Array.isArray(env.choices) ||
              env.choices.length !== 1 ||
              env.choices[0]?.error ||
              env.choices[0]?.finish_reason !== 'stop'
            )
              throw Error()
            onUsage.record(env)
          },
        },
      })
      await onUsage.settle()
      return data
    })
    return Response.json(result, { headers })
  } catch (error) {
    return routeError(error)
  }
}
