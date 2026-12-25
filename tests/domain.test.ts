import { afterEach, expect, it, vi } from 'vitest'
import { demo } from '../src/demo'
import { attention, measures, median, throughput } from '../src/domain'
import { authorizedRepositories, authorizeUrl, GitHubError, paginate } from '../server/github'
import { nonce, readCookie, seal, sha, unseal, validSignature } from '../server/security'
import { explicitAttribution, synchronize } from '../server/sync'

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
  expect(explicitAttribution(null, ['agent:codex'])).toBe('Explicit repository label · agent:codex')
  expect(explicitAttribution({ login: 'codex[bot]', type: 'Bot' }, ['agent:dot'])).toBe('Explicit repository label · agent:dot')
  expect(explicitAttribution({ login: 'dot', type: 'User' }, ['agent:dot-review', 'agent:DOT', 'claimed agent:dot'])).toBeUndefined()
  expect(explicitAttribution({ login: 'dependabot[bot]', type: 'Bot' }, [])).toBeUndefined()
})

it('syncs label evidence to the work audit and activity without inferring authorship from commit subjects', async () => {
  const updated = new Date().toISOString()
  const makePull = (number: number, label?: string) => ({
    number, title: 'agent:dot: Demonstrate a synchronized record', body: null,
    state: 'open', html_url: `https://github.com/owner/repo/pull/${number}`,
    created_at: updated, updated_at: updated, user: { login: 'maintainer', type: 'User' }, assignee: null,
    labels: label ? [{ name: label }] : [], draft: false, merged_at: null, merge_commit_sha: null,
    head: { sha: `head-${number}` }, base: { ref: 'main' },
  })
  let pulls = [makePull(1, 'agent:dot'), makePull(2, 'agent:codex'), makePull(3)]
  const commitUrl = 'https://github.com/owner/repo/commit/abcdef1234567890'
  vi.stubGlobal('fetch', vi.fn(async (rawUrl: string) => {
    const path = new URL(rawUrl).pathname.replace('/repos/owner/repo', '')
    if (path === '/pulls') return Response.json(pulls)
    if (path === '/issues' || path === '/deployments' || path === '/rules/branches/main' || /^\/pulls\/\d+\/reviews$/.test(path)) return Response.json([])
    if (path === '/commits') return Response.json([{ sha: 'abcdef1234567890', html_url: commitUrl, commit: { message: 'agent:dot: Example commit', committer: { date: updated } } }])
    if (/^\/commits\/head-\d+\/check-runs$/.test(path)) return Response.json({ check_runs: [] })
    throw new Error(`Unexpected GitHub path ${path}`)
  }))

  const repo = { id: 1, installation: 2, full_name: 'owner/repo', description: null, language: null }
  const snapshot = await synchronize(repo, 'test-token', null)
  for (const [id, agent] of [['#1', 'dot'], ['#2', 'codex']]) {
    const attribution = `Explicit repository label · agent:${agent}`
    const work = snapshot.items.find(item => item.id === id)
    expect(work).toMatchObject({ attribution, author: 'maintainer' })
    expect(work?.evidence).toEqual([{ title: 'Pull request observed', at: updated, detail: `GitHub reports open. ${attribution}.`, url: `https://github.com/owner/repo/pull/${id.slice(1)}` }])
    expect(snapshot.activity).toContainEqual(work?.evidence[0])
  }
  expect(snapshot.items.find(item => item.id === '#3')?.attribution).toBeUndefined()
  expect(snapshot.activity).toContainEqual({ title: 'Commit observed', at: updated, detail: 'abcdef12 · agent:dot: Example commit', url: commitUrl })

  pulls = [makePull(1), ...pulls.slice(1)]
  const refreshed = await synchronize(repo, 'test-token', snapshot)
  expect(refreshed.items.find(item => item.id === '#1')?.attribution).toBeUndefined()
  expect(refreshed.activity.some(event => event.detail.includes('Explicit repository label · agent:dot'))).toBe(false)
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
