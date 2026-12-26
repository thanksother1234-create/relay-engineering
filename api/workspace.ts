import { pool } from '../server/db.js'
import { authorizeUrl } from '../server/github.js'
import { changeProduct, classify, disconnect, finishGrant, issueActivity, repositoryOptions, selectRepositories, syncWorkspace, workspace } from '../server/workspace.js'
import { errorResponse, HttpError, json, nonce, origin, principal, readBounded, readCookie, sha } from '../server/security.js'
import { VerifiedTimelineUnavailable } from '../server/issue-activity.js'
import { verifiedTimelineUnavailable } from '../src/issue-activity-types.js'

export const config = { maxDuration: 60 }
export default {
  async fetch(request: Request) {
    try {
      const identity = await principal(request)
      if (new URL(request.url).origin !== origin()) throw new HttpError(403, 'Use the private workspace domain.')
      if (request.method === 'GET') return json(await workspace(identity.user))
      if (request.method !== 'POST') throw new HttpError(405, 'Method unavailable.')
      if (request.headers.get('origin') !== origin() || !request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(403, 'A same-origin JSON request is required.')
      let input: unknown
      try { input = JSON.parse((await readBounded(request, 8192)).toString()) } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, 'Invalid JSON request.')
      }
      if (!input || typeof input !== 'object' || !('action' in input)) throw new HttpError(400, 'Choose a workspace action.')
      const body = input as Record<string, unknown>
      switch (body.action) {
        case 'authorize': {
          const state = nonce()
          const verifier = nonce()
          const url = authorizeUrl(state, sha(verifier))
          await pool().query('DELETE FROM relay_oauth_attempt WHERE expires_at<=now() OR (user_id=$1 AND session_id=$2)', [identity.user, identity.session])
          await pool().query('INSERT INTO relay_oauth_attempt (state_hash,user_id,session_id,verifier,expires_at) VALUES ($1,$2,$3,$4,now()+interval \'10 minutes\')', [sha(state), identity.user, identity.session, verifier])
          const response = json({ url })
          response.headers.set('Set-Cookie', `relay_oauth=${state}; Path=/api/github-callback; Max-Age=600; HttpOnly; SameSite=Lax${origin().startsWith('https:') ? '; Secure' : ''}`)
          return response
        }
        case 'finish': {
          const state = readCookie(request, 'relay_finish')
          if (!state) throw new HttpError(401, 'GitHub authorization is incomplete. Connect again.')
          await finishGrant(identity.user, identity.session, state)
          const response = json({ ok: true })
          response.headers.set('Set-Cookie', `relay_finish=; Path=/api/workspace; Max-Age=0; HttpOnly; SameSite=Strict${origin().startsWith('https:') ? '; Secure' : ''}`)
          return response
        }
        case 'repositories': return json(await repositoryOptions(identity.user))
        case 'issue-activity': {
          try { return json(await issueActivity(identity.user, body.repositoryId, body.issue, body.page)) }
          catch (error) {
            if (error instanceof VerifiedTimelineUnavailable) {
              return json({ error: error.message, code: verifiedTimelineUnavailable, activityScope: error.activityScope }, error.status)
            }
            throw error
          }
        }
        case 'select': {
          const signal = AbortSignal.timeout(42_000)
          await selectRepositories(identity.user, body.repositoryIds, signal)
          try { return json({ ok: true, ...await syncWorkspace(identity.user, true, signal) }) }
          catch { return json({ ok: true, synced: false, syncDeferred: true }) }
        }
        case 'create-product':
        case 'update-product':
        case 'archive-product':
        case 'restore-product': return json(await changeProduct(identity.user, body))
        case 'sync': return json(await syncWorkspace(identity.user, false))
        case 'poll': return json(await syncWorkspace(identity.user, true))
        case 'classify': await classify(identity.user, body.key, body.note); return json({ ok: true })
        case 'disconnect': await disconnect(identity.user); return json({ ok: true })
        default: throw new HttpError(400, 'Unknown workspace action.')
      }
    } catch (error) { return errorResponse(error) }
  },
}
