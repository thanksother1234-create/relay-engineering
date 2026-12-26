import { createSign } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { HttpError, origin, required } from './security.js'

const api = 'https://api.github.com'
const oauth = 'https://github.com/login/oauth'
const apiVersion = '2022-11-28'

interface Installation { id: number; app_slug: string; suspended_at?: string | null }
export interface GitRepository { id: number; full_name: string; description: string | null; language: string | null }
export interface AuthorizedRepository extends GitRepository { installation: number }
interface Page<T> { data: T; more: boolean }
export class GitHubError extends HttpError {
  constructor(public upstream: number, blocked: boolean, readonly retryAt?: number) {
    super(blocked ? 429 : upstream === 401 ? 401 : 502, blocked ? 'GitHub rate limit reached. Retry after it resets.' : upstream === 401 ? 'GitHub authorization expired. Reconnect GitHub.' : 'GitHub could not provide the requested data.')
  }
}
async function github<T>(path: string, token: string, body?: unknown, signal?: AbortSignal): Promise<Page<T>> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    let response: Response
    try {
      const timeout = AbortSignal.timeout(8000)
      response = await fetch(api + path, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': apiVersion, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
    } catch {
      signal?.throwIfAborted()
      if (attempt === 0 && !body) continue
      throw new GitHubError(503, false)
    }
    if (response.ok) return { data: await response.json() as T, more: (response.headers.get('link') || '').includes('rel="next"') }
    const limit = response.status === 429 || response.status === 403 && (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0')
    if (response.status >= 500 && attempt === 0 && !body) { await delay(300, undefined, { signal }); continue }
    const retryAt = limit ? Math.max(Date.now() + Number(response.headers.get('retry-after')) * 1000 || 0, Number(response.headers.get('x-ratelimit-reset')) * 1000 || 0) : undefined
    throw new GitHubError(response.status, limit, retryAt)
  }
}
export async function paginate<T, P>(path: string, token: string, unpack: (page: P) => T[], stop?: (row: T) => boolean, signal?: AbortSignal): Promise<T[]> {
  const result: T[] = []
  for (let page = 1; page <= 20; page++) {
    const separator = path.includes('?') ? '&' : '?'
    const response = await github<P>(`${path}${separator}per_page=100&page=${page}`, token, undefined, signal)
    for (const row of unpack(response.data)) {
      if (stop?.(row)) return result
      result.push(row)
    }
    if (!response.more) return result
  }
  throw new HttpError(422, 'This GitHub result exceeded the synchronization limit. No partial snapshot was published.')
}

export async function issueTimelinePage(repo: AuthorizedRepository, issue: number, page: number, token: string, signal: AbortSignal) {
  const segments = repo.full_name.split('/')
  if (segments.length !== 2 || segments.some(segment => !/^[A-Za-z0-9_.-]+$/.test(segment) || segment === '.' || segment === '..')) {
    throw new HttpError(404, 'Issue unavailable in this workspace.')
  }
  const path = segments.map(encodeURIComponent).join('/')
  const result = await github<unknown>(`/repos/${path}/issues/${issue}/timeline?per_page=20&page=${page}`, token, undefined, signal)
  if (!Array.isArray(result.data)) throw new HttpError(502, 'GitHub returned an unavailable issue timeline.')
  return { data: result.data as unknown[], more: result.more, issueUrl: `https://github.com/${path}/issues/${issue}` }
}
export function authorizeUrl(state: string, challenge: string) {
  const params = new URLSearchParams({ client_id: required('GITHUB_APP_CLIENT_ID'), redirect_uri: origin() + '/api/github-callback', state, code_challenge: challenge, code_challenge_method: 'S256' })
  return oauth + '/authorize?' + params
}
export async function exchange(code: string, verifier: string) {
  const response = await fetch(oauth + '/access_token', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' }, body: new URLSearchParams({ client_id: required('GITHUB_APP_CLIENT_ID'), client_secret: required('GITHUB_APP_CLIENT_SECRET'), code, code_verifier: verifier, redirect_uri: origin() + '/api/github-callback' }) })
  const data = await response.json() as { access_token?: string; expires_in?: number }
  if (!response.ok || !data.access_token || !Number.isFinite(data.expires_in) || Number(data.expires_in) <= 0) throw new HttpError(401, 'GitHub did not issue a short-lived user token.')
  const { data: user } = await github<{ id: number }>('/user', data.access_token)
  return { token: data.access_token, expires: new Date(Date.now() + Math.min(Number(data.expires_in), 28_800) * 1000), userId: user.id }
}
export async function authorizedRepositories(token: string, signal?: AbortSignal) {
  const installations = await paginate('/user/installations', token, (page: { installations: Installation[] }) => page.installations, undefined, signal)
  const slug = required('GITHUB_APP_SLUG').toLowerCase()
  const repositories = new Map<number, AuthorizedRepository>()
  for (const installation of installations.filter(item => item.app_slug.toLowerCase() === slug && !item.suspended_at)) {
    const visible = await paginate(`/user/installations/${installation.id}/repositories`, token, (page: { repositories: GitRepository[] }) => page.repositories, undefined, signal)
    for (const item of visible) repositories.set(item.id, { ...item, installation: installation.id })
  }
  return repositories
}
export const permissions = { metadata: 'read', issues: 'read', pull_requests: 'read', contents: 'read', checks: 'read', deployments: 'read', actions: 'read' }

export async function installationToken(repo: AuthorizedRepository, signal?: AbortSignal) {
  const issued = Math.floor(Date.now() / 1000)
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const claims = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: issued - 60, exp: issued + 480, iss: required('GITHUB_APP_CLIENT_ID') })
  const key = Buffer.from(required('GITHUB_APP_PRIVATE_KEY_BASE64'), 'base64').toString('utf8')
  const jwt = claims + '.' + createSign('RSA-SHA256').update(claims).sign(key, 'base64url')
  const { data } = await github<{ token: string }>(`/app/installations/${repo.installation}/access_tokens`, jwt, { repository_ids: [repo.id], permissions }, signal)
  return data.token
}
