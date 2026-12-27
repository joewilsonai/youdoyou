import {fetchPublicPage} from "@/lib/public-fetch"
import { readInput, requireAccess, routeError } from '@/lib/rate-limit'
import { boardSnapshot } from '@/lib/application-questions'

const headers = { 'Cache-Control': 'private, no-store' }
export async function POST(request: Request) {
  try {
    await requireAccess(request, 'external')
    const body = await readInput<{ id?: unknown }>(request)
    if (typeof body?.id !== 'string' || !/^[-a-zA-Z0-9_]{1,80}\/[0-9]{1,18}$/.test(body.id))
      return Response.json({}, { status: 400, headers })
    const [board, job] = body.id.split('/')
    const url = 'https://boards-api.greenhouse.io/v1/boards/' + board + '/jobs/' + job + '?questions=true'
    const res = await fetchPublicPage(url,{timeoutMs:4000,maxBytes:800000,accept:"application/json",maxRedirects:0,signal:request.signal})
    if(!res.ok||!res.headers.get("content-type")?.includes("application/json"))return Response.json({},{status:502,headers})
    const form = boardSnapshot(body.id, await res.json())
    return Response.json(form ?? {}, { status: form ? 200 : 422, headers })
  } catch (err) {
    return routeError(err)
  }
}
