import { pool } from '../server/db.js'
import { errorResponse, HttpError, json, origin, readBounded, required, validSignature } from '../server/security.js'

const supported = new Set(['installation', 'installation_repositories', 'issues', 'pull_request', 'pull_request_review', 'check_run', 'check_suite', 'deployment', 'deployment_status', 'push', 'workflow_run'])
export default {
  async fetch(request: Request) {
    try {
      if (request.method !== 'POST') throw new HttpError(405, 'Method unavailable.')
      if (process.env.GITHUB_WEBHOOK_ENABLED !== 'true') throw new HttpError(404, 'Webhook ingestion is disabled.')
      if (new URL(request.url).origin !== origin()) throw new HttpError(404, 'Webhook unavailable on this domain.')
      const body = await readBounded(request, 2_000_000)
      if (!validSignature(required('GITHUB_WEBHOOK_SECRET'), body, request.headers.get('x-hub-signature-256') || '')) throw new HttpError(401, 'Invalid signature.')
      const event = request.headers.get('x-github-event')
      if (!event || !supported.has(event)) return json({ accepted: true })
      const id = request.headers.get('x-github-delivery')
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Missing valid delivery ID.')
      const payload = JSON.parse(body.toString()) as { installation?: { id?: number }; repository?: { id?: number } }
      const installation = payload.installation?.id
      const repository = payload.repository?.id
      if (!Number.isSafeInteger(installation) || (repository !== undefined && !Number.isSafeInteger(repository))) throw new HttpError(400, 'Invalid event identifiers.')
      await pool().query('INSERT INTO relay_webhook_event (delivery_id,installation_id,repository_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, installation, repository ?? null])
      return json({ accepted: true })
    } catch (error) { return errorResponse(error) }
  },
}
