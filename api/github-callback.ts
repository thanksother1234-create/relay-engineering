import { pool } from '../server/db.js'
import { exchange } from '../server/github.js'
import { errorResponse, json, origin, readCookie, seal, sha } from '../server/security.js'

export default {
  async fetch(request: Request) {
    let base: string
    try { base = origin() } catch (error) { return errorResponse(error) }
    const requestUrl = new URL(request.url)
    if (requestUrl.origin !== base) return json({ error: 'Resume GitHub authorization from the private workspace domain.' }, 400)
    const secure = base.startsWith('https:') ? '; Secure' : ''
    const finish = (status: string, continuation?: string) => {
      const headers = new Headers({
        Location: base + '/integrations?github=' + status,
        'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      })
      headers.append('Set-Cookie', `relay_oauth=; Path=/api/github-callback; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)
      if (continuation) headers.append('Set-Cookie', `relay_finish=${continuation}; Path=/api/workspace; Max-Age=300; HttpOnly; SameSite=Strict${secure}`)
      return new Response(null, { status: 303, headers })
    }
    try {
      if (request.method !== 'GET') return finish('failed')
      const { searchParams } = requestUrl
      const state = searchParams.get('state')
      const code = searchParams.get('code')
      const cookie = readCookie(request, 'relay_oauth')
      if (!state || !code || !cookie || state !== cookie) return finish('failed')
      const hash = sha(state)
      const { rows: [attempt] } = await pool().query<{ verifier: string; user_id: string }>(`UPDATE relay_oauth_attempt SET claimed_at=now()
        WHERE state_hash=$1 AND claimed_at IS NULL AND expires_at>now() RETURNING verifier,user_id`, [hash])
      if (!attempt) return finish('failed')
      const credential = await exchange(code, attempt.verifier)
      const { rowCount } = await pool().query(`UPDATE relay_oauth_attempt SET pending_token=$2, pending_expires_at=$3, pending_github_id=$4
        WHERE state_hash=$1 AND expires_at>now()`, [hash, seal(credential.token, `${attempt.user_id}:${hash}`), credential.expires, credential.userId])
      return rowCount ? finish('complete', state) : finish('failed')
    } catch { return finish('failed') }
  },
}
