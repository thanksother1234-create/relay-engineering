import { afterEach, expect, it, vi } from 'vitest'
import { demo } from '../src/demo'
import { attention, measures, median, throughput } from '../src/domain'
import { authorizedRepositories, authorizeUrl, GitHubError, paginate } from '../server/github'
import { nonce, readCookie, seal, sha, unseal, validSignature } from '../server/security'
import { explicitAttribution } from '../server/sync'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('counts actual merge observations and omits unavailable samples', () => {
  const metrics = measures(demo.items, demo.asOf, 30)
  expect(throughput(demo.items, demo.asOf, 30).reduce((sum, period) => sum + period.agent + period.human, 0)).toBe(metrics.merged)
  expect(measures([], demo.asOf, 30)).toMatchObject({ failure: null, review: null, lead: null, cycle: null })
  expect(median([5, 3, Infinity, -3])).toBe(4)
  expect(attention(demo.items[0], demo.asOf)).toEqual(['Delivery blocked', 'CI checks failed'])
})

it('attributes work only from explicit supported source evidence', () => {
  expect(explicitAttribution({ login: 'codex[bot]', type: 'User' }, [])).toBeUndefined()
  expect(explicitAttribution({ login: 'unrelated[bot]', type: 'Bot' }, ['contains copilot'])).toBeUndefined()
  expect(explicitAttribution({ login: 'copilot-swe-agent[bot]', type: 'Bot' }, [])).toContain('GitHub bot author')
  expect(explicitAttribution(null, ['agent:codex'])).toContain('Explicit repository label')
})

it('builds GitHub authorization using a fixed callback and S256 challenge', () => {
  vi.stubEnv('APP_ORIGIN', 'https://relay.example')
  vi.stubEnv('GITHUB_APP_CLIENT_ID', 'Iv1.example')
  const state = nonce()
  const verifier = nonce()
  const url = new URL(authorizeUrl(state, sha(verifier)))
  expect(url.origin).toBe('https://github.com')
  expect(url.searchParams.get('redirect_uri')).toBe('https://relay.example/api/github-callback')
  expect(url.searchParams.get('state')).toBe(state)
  expect(url.searchParams.get('code_challenge')).toBe(sha(verifier))
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  expect(url.toString()).not.toContain(verifier)
  expect(readCookie(new Request('https://relay.example', { headers: { cookie: 'other=1; relay_oauth=' + state } }), 'relay_oauth')).toBe(state)
})

it('authenticates encrypted tokens against their original workspace and rejects tampered signatures', () => {
  vi.stubEnv('GITHUB_TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 9).toString('base64'))
  const encrypted = seal('test-token', 'account-a:grant-a')
  expect(encrypted).not.toContain('test-token')
  expect(unseal(encrypted, 'account-a:grant-a')).toBe('test-token')
  expect(() => unseal(encrypted, 'account-b:grant-a')).toThrow()
  const signature = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17'
  expect(validSignature("It's a Secret to Everybody", Buffer.from('Hello, World!'), signature)).toBe(true)
  expect(validSignature("It's a Secret to Everybody", Buffer.from('Hello, World?'), signature)).toBe(false)
  expect(validSignature('secret', Buffer.from('test'), 'sha256=a')).toBe(false)
})

it('enumerates only the active app installations and repositories proven by the user token', async () => {
  vi.stubEnv('GITHUB_APP_SLUG', 'relay')
  const request = vi.fn(async (url: string) => url.includes('/1/repositories')
    ? Response.json({ repositories: [{ id: 15, full_name: 'owner/repo', language: null, description: null }] })
    : Response.json({ installations: [{ id: 1, app_slug: 'relay' }, { id: 2, app_slug: 'different' }, { id: 3, app_slug: 'relay', suspended_at: 'today' }] }))
  vi.stubGlobal('fetch', request)
  expect([...await authorizedRepositories('test-user-token')]).toEqual([[15, { id: 15, full_name: 'owner/repo', language: null, description: null, installation: 1 }]])
  expect(request).toHaveBeenCalledTimes(2)
  expect(request.mock.calls.map(([url]) => url).join()).not.toContain('test-user-token')
})

it('paginates without following arbitrary upstream links and fails distinctly on rate limits', async () => {
  const request = vi.fn(async (url: string) => url.endsWith('page=1')
    ? Response.json([1], { headers: { link: '<https://elsewhere.invalid>; rel="next"' } })
    : Response.json([2]))
  vi.stubGlobal('fetch', request)
  expect(await paginate('/repos/owner/repo/issues', 'token', (page: number[]) => page)).toEqual([1, 2])
  expect(request.mock.calls[1][0]).toBe('https://api.github.com/repos/owner/repo/issues?per_page=100&page=2')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0' } })))
  await expect(paginate('/repos/owner/repo/issues', 'token', (page: number[]) => page)).rejects.toMatchObject<Partial<GitHubError>>({ status: 429 })
})
