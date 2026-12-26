// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import callback from '../api/github-callback'
import handler from '../api/workspace'
import webhook from '../api/github-webhook'
import { createHmac, randomUUID } from 'node:crypto'
import { demo } from '../src/demo'
import { GitHubError } from '../server/github'
import { seal } from '../server/security'

const { github } = vi.hoisted(() => ({ github: { visible: vi.fn(), exchange: vi.fn(), mint: vi.fn(), sync: vi.fn(), timeline: vi.fn() } }))
const database = new PGlite()
vi.mock('../server/db', () => {
  const wrap = (connection: Pick<PGlite, 'query'>) => ({
    async query(sql: string, params?: unknown[]) {
      const result = await connection.query(sql, params)
      return { rows: result.rows, rowCount: result.rows.length || result.affectedRows }
    },
  })
  return { pool: () => wrap(database), transaction: <T>(work: (client: ReturnType<typeof wrap>) => Promise<T>) => database.transaction(tx => work(wrap(tx))) }
})
vi.mock('../server/github', async importOriginal => ({
  ...await importOriginal<typeof import('../server/github')>(),
  authorizedRepositories: github.visible, exchange: github.exchange, installationToken: github.mint, issueTimelinePage: github.timeline,
}))
vi.mock('../server/security', async importOriginal => {
  const security = await importOriginal<typeof import('../server/security')>()
  return { ...security, principal: async (request: Request) => {
    const identity = request.headers.get('authorization')?.slice('Bearer '.length)
    if (!identity) throw new security.HttpError(401, 'Sign in to continue.')
    const [user, session] = identity.split(':')
    return { user, session }
  } }
})
vi.mock('../server/sync', async importOriginal => ({
  ...await importOriginal<typeof import('../server/sync')>(),
  synchronize: github.sync,
}))

const origin = 'https://relay.example'
const repo = { id: 11, installation: 31, full_name: 'northstar/platform-api', language: 'TypeScript', description: 'Synthetic integration repo' }
function request(identity: string, body?: Record<string, unknown>, cookie?: string, requestOrigin = origin) {
  return handler.fetch(new Request(origin + '/api/workspace', {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(identity ? { authorization: 'Bearer ' + identity } : {}),
      ...(body ? { 'content-type': 'application/json', origin: requestOrigin } : {}),
      ...(cookie ? { cookie } : {}),
    }, body: body ? JSON.stringify(body) : undefined,
  }))
}
const cookie = (response: Response, name: string) => response.headers.getSetCookie().find(value => value.startsWith(name + '='))?.split(';')[0] || ''
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', origin)
  vi.stubEnv('GITHUB_APP_CLIENT_ID', 'test-client')
  vi.stubEnv('GITHUB_APP_SLUG', 'relay-test')
  vi.stubEnv('GITHUB_TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 11).toString('base64'))
  await database.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'))
  await database.exec(`CREATE ROLE workspace_fixture_runtime LOGIN;
    GRANT USAGE ON SCHEMA public TO workspace_fixture_runtime;
    SELECT set_config('relay.product_runtime_role', 'workspace_fixture_runtime', false);`)
  await database.exec(await readFile(new URL('../server/migrations/001-products.sql', import.meta.url), 'utf8'))
  github.visible.mockResolvedValue(new Map([[repo.id, repo]]))
  github.exchange.mockResolvedValue({ token: 'short-lived-test-token', expires: new Date(Date.now() + 60_000), userId: 42 })
  github.mint.mockResolvedValue('repository-installation-test-token')
  github.sync.mockImplementation(async (repository: typeof repo) => ({ ...demo, items: demo.items.map(item => ({ ...item, repo: repository.full_name })), asOf: new Date().toISOString() }))
}, 15000)
afterAll(async () => { vi.unstubAllEnvs(); await database.close() })

it('serves repository choices only after the original session completes OAuth and rejects forged selections', async () => {
  expect((await request('', { action: 'authorize' })).status).toBe(401)
  expect((await request('first:session-a', { action: 'authorize' }, undefined, 'https://outside.invalid')).status).toBe(403)
  const start = await request('first:session-a', { action: 'authorize' })
  expect(start.status).toBe(200)
  expect(start.headers.get('set-cookie')).toContain('HttpOnly; SameSite=Lax; Secure')
  const state = new URL((await start.json()).url).searchParams.get('state')
  const path = origin + '/api/github-callback?code=code&state=' + state
  const failed = await callback.fetch(new Request(path))
  expect(failed.headers.get('location')).toContain('github=failed')
  expect(github.exchange).not.toHaveBeenCalled()
  const oldAlias = await callback.fetch(new Request(path.replace(origin, 'https://demo.example'), { headers: { cookie: cookie(start, 'relay_oauth') } }))
  expect(oldAlias.status).toBe(400)
  expect(oldAlias.headers.has('location')).toBe(false)
  expect(github.exchange).not.toHaveBeenCalled()
  const returned = await callback.fetch(new Request(path, { headers: { cookie: cookie(start, 'relay_oauth') } }))
  expect(returned.headers.get('location')).toContain('github=complete')
  expect((await callback.fetch(new Request(path, { headers: { cookie: cookie(start, 'relay_oauth') } }))).headers.get('location')).toContain('github=failed')
  const continuation = cookie(returned, 'relay_finish')
  expect((await request('second:session-b', { action: 'finish' }, continuation)).status).toBe(401)
  expect((await request('first:other-session', { action: 'finish' }, continuation)).status).toBe(401)
  expect((await request('first:session-a', { action: 'finish' }, continuation)).status).toBe(200)
  expect((await request('first:session-a', { action: 'finish' }, continuation)).status).toBe(401)
  expect((await request('first:session-a', { action: 'select', repositoryIds: [999], installationId: 31 })).status).toBe(403)
  expect(github.mint).not.toHaveBeenCalled()
  expect((await request('first:session-a', { action: 'select', repositoryIds: [11], installationId: 999 })).status).toBe(200)
  expect(github.mint).toHaveBeenCalledWith(repo, expect.any(AbortSignal))
  expect((await request('second:session-b')).status).toBe(401)
  expect((await (await request('first:session-a')).json()).snapshot.repositories[0].name).toBe(repo.full_name)
  const workKey = 'northstar/platform-api:issue:PLAT-142'
  expect((await request('second:session-b', { action: 'classify', key: workKey, note: 'forged' })).status).toBe(401)
  expect((await request('first:session-a', { action: 'classify', key: workKey, note: 'First note' })).status).toBe(200)
  expect((await request('first:session-a', { action: 'classify', key: workKey, note: 'Updated note' })).status).toBe(200)
  const classified = await (await request('first:session-a')).json()
  expect(classified.overrides[workKey]).toEqual([
    { note: 'First note', at: expect.any(String) },
    { note: 'Updated note', at: expect.any(String) },
  ])
  github.visible.mockResolvedValueOnce(new Map())
  expect((await (await request('first:session-a')).json()).snapshot.items).toEqual([])
  expect((await request('first:session-a', { action: 'disconnect' })).status).toBe(200)
  expect((await request('first:session-a')).status).toBe(401)
  const rows = await database.query('SELECT COUNT(*) as remaining FROM relay_repository')
  expect(Number((rows.rows[0] as { remaining: number }).remaining)).toBe(0)
}, 15000)

it('rejects unauthorized webhook bodies and records each signed delivery once', async () => {
  const payload = JSON.stringify({ installation: { id: 31 }, repository: { id: 11 } })
  const id = '11111111-2222-3333-4444-555555555555'
  vi.stubEnv('GITHUB_WEBHOOK_ENABLED', 'true')
  vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'test-hook-secret')
  const signature = 'sha256=' + createHmac('sha256', 'test-hook-secret').update(payload).digest('hex')
  const send = (value: string) => webhook.fetch(new Request(origin + '/api/github-webhook', {
    method: 'POST', body: payload,
    headers: { 'x-hub-signature-256': value, 'x-github-event': 'push', 'x-github-delivery': id },
  }))
  expect((await send('invalid')).status).toBe(401)
  expect((await send(signature)).status).toBe(200)
  expect((await send(signature)).status).toBe(200)
  const rows = await database.query('SELECT COUNT(*) as recorded FROM relay_webhook_event')
  expect(Number((rows.rows[0] as { recorded: number }).recorded)).toBe(1)
})

async function connectFixture(user: string) {
  const id = randomUUID()
  await database.query(`INSERT INTO relay_connection (user_id,grant_id,github_user_id,token_envelope,expires_at)
    VALUES ($1,$2,42,$3,now()+interval '1 hour')`, [user, id, seal(`token-${user}`, `${user}:${id}`)])
}

const manyRepos = Array.from({ length: 26 }, (_, index) => ({ ...repo, id: 100 + index, full_name: `test/repo-${index}` }))
const installed = new Map(manyRepos.map(item => [item.id, item]))
const createProduct = (user: string, name: string, repositoryIds: number[]) => request(`${user}:session`, { action: 'create-product', name, description: 'Fictional product', color: 'teal', repositoryIds })

it('selects 25 repositories and maintains many-to-many products with tenant and repository isolation', async () => {
  await connectFixture('products-a')
  await connectFixture('products-b')
  github.visible.mockResolvedValue(installed)
  const identity = 'products-a:session'
  const ids = manyRepos.slice(0, 25).map(item => item.id)
  expect((await request(identity, { action: 'select', repositoryIds: [...ids, 125] })).status).toBe(400)
  expect((await request(identity, { action: 'select', repositoryIds: ids })).status).toBe(200)
  expect((await request('products-b:session', { action: 'select', repositoryIds: [100] })).status).toBe(200)
  const options = await (await request(identity, { action: 'repositories' })).json()
  expect(options.limit).toBe(25)
  expect(options.repositories.filter((item: { selected: boolean }) => item.selected)).toHaveLength(25)
  expect((await (await request(identity)).json()).products).toEqual([])
  expect((await createProduct('products-a', 'Unauthorized selection', [125])).status).toBe(403)
  expect((await createProduct('products-a', 'Duplicate association', [100, 100])).status).toBe(400)
  const first = await (await createProduct('products-a', 'Application', [100, 101])).json()
  const second = await (await createProduct('products-a', 'Shared tooling', [100, 102])).json()
  expect((await createProduct('products-a', 'Empty group', [])).status).toBe(200)
  let data = await (await request(identity)).json()
  expect(data.products).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.id, repositoryIds: [100, 101] }),
    expect.objectContaining({ id: second.id, repositoryIds: [100, 102] }),
  ]))
  expect(data.snapshot.repositories).toHaveLength(25)
  expect(new Set(data.snapshot.repositories.map((item: { id: number }) => item.id)).size).toBe(25)
  expect(data.sync).toMatchObject({ ready: 1, total: 25, failed: 0 })
  expect((await (await request('products-b:session')).json()).products).toEqual([])
  expect((await request('products-b:session', { action: 'update-product', id: first.id, name: 'Forged edit', repositoryIds: [100] })).status).toBe(404)
  expect((await request('products-b:session', { action: 'archive-product', id: first.id })).status).toBe(404)
  expect((await request(identity, { action: 'archive-product', id: first.id })).status).toBe(200)
  data = await (await request(identity)).json()
  expect(data.products.find((item: { id: string }) => item.id === first.id)).toMatchObject({ archived: true })
  expect((await request(identity, { action: 'restore-product', id: first.id })).status).toBe(200)

  const revoked = new Map(installed)
  revoked.delete(100)
  github.visible.mockResolvedValue(revoked)
  data = await (await request(identity)).json()
  expect(data.products.find((item: { id: string }) => item.id === first.id)).toMatchObject({ archived: false, repositoryIds: [101] })
  expect(data.snapshot.repositories.some((item: { id: number }) => item.id === 100)).toBe(false)
  expect(data.snapshot.items).toEqual([])
  expect(data.snapshot.activity).toEqual([])
  expect((await request(identity, { action: 'update-product', id: second.id, name: 'Denied', repositoryIds: [100] })).status).toBe(403)
  expect((await request(identity, { action: 'select', repositoryIds: [102] })).status).toBe(200)
  expect((await (await request(identity)).json()).products.find((item: { id: string }) => item.id === first.id).repositoryIds).toEqual([])
  expect((await request(identity, { action: 'disconnect' })).status).toBe(200)
  expect((await request(identity)).status).toBe(401)
  await connectFixture('products-a')
  data = await (await request(identity)).json()
  expect(data.products.every((item: { repositoryIds: number[] }) => !item.repositoryIds.length)).toBe(true)
  expect(data.snapshot.repositories).toEqual([])
}, 15000)

it('isolates failed repository syncs and pauses the workspace when GitHub rate limits it', async () => {
  await connectFixture('sync-a')
  github.visible.mockResolvedValue(installed)
  const identity = 'sync-a:session'
  const ids = [100, 101, 102]
  const releaseCooldown = () => database.query("UPDATE relay_connection SET next_sync_at=now()-interval '1 second' WHERE user_id='sync-a'")
  github.sync.mockRejectedValueOnce(new GitHubError(500, false))
  const selected = await (await request(identity, { action: 'select', repositoryIds: ids })).json()
  expect(selected).toMatchObject({ ok: true, synced: false, remaining: 2 })
  const calls = github.sync.mock.calls.length
  expect((await (await request(identity, { action: 'poll' })).json()).synced).toBe(false)
  expect(github.sync).toHaveBeenCalledTimes(calls)
  await releaseCooldown()
  expect((await (await request(identity, { action: 'poll' })).json()).synced).toBe(true)
  expect(github.sync.mock.calls.at(-1)?.[0].id).toBe(101)
  await releaseCooldown()
  const reset = Date.now() + 15 * 60_000
  github.sync.mockRejectedValueOnce(new GitHubError(403, true, reset))
  expect((await (await request(identity, { action: 'poll' })).json()).retryAt).toBe(new Date(reset).toISOString())
  const data = await (await request(identity)).json()
  expect(data.sync).toMatchObject({ total: 3, ready: 1, failed: 2, nextAttemptAt: new Date(reset).toISOString() })
  expect(data.snapshot.repositories.find((item: { id: number }) => item.id === 102).warnings.join()).toContain('GitHub rate limit')
  const after = github.sync.mock.calls.length
  expect((await (await request(identity, { action: 'sync' })).json()).synced).toBe(false)
  expect(github.sync).toHaveBeenCalledTimes(after)
})

it('does not expose cached release readiness after repository evidence is due', async () => {
  await connectFixture('qa-evidence')
  github.visible.mockResolvedValue(installed)
  const identity = 'qa-evidence:session'
  const work = {
    ...demo.items[0], kind: 'pull', stage: 'Ready for release',
    workflow: { label: 'status:ready-for-release', source: 'signoff', detail: 'Current fixture approvals' },
  }
  github.sync.mockResolvedValueOnce({ ...demo, items: [work], asOf: new Date().toISOString() })
  expect((await request(identity, { action: 'select', repositoryIds: [100] })).status).toBe(200)
  expect((await (await request(identity)).json()).snapshot.items[0].stage).toBe('Ready for release')
  await database.query("UPDATE relay_repository SET synchronized_at=now()-interval '31 minutes' WHERE user_id='qa-evidence'")
  expect((await (await request(identity)).json()).snapshot.items[0]).toMatchObject({ stage: 'In review', workflow: { source: 'unverified' } })
})

it('serves only selected, currently authorized issue activity and denies concurrent disconnects', async () => {
  await connectFixture('timeline-owner')
  await connectFixture('timeline-other')
  github.visible.mockResolvedValue(installed)
  github.sync.mockResolvedValueOnce({
    ...demo, items: [{ ...demo.items[0], id: '#17', kind: 'issue' }, { ...demo.items[0], id: '#18', kind: 'pull' }],
  })
  const identity = 'timeline-owner:session'
  expect((await request(identity, { action: 'select', repositoryIds: [100] })).status).toBe(200)
  const input = { action: 'issue-activity', repositoryId: 100, issue: 17, page: 1 }
  const source = {
    issueUrl: 'https://github.com/test/repo-0/issues/17', more: true,
    data: [
      { id: 5, event: 'commented', created_at: '2026-12-25T12:00:00Z', user: { login: 'author' }, actor: { login: 'wrong-actor' }, body: '**Evidence**', html_url: 'https://example.invalid/ignored' },
      { id: 5, event: 'labeled', created_at: '2026-12-25T12:02:00Z', actor: { login: 'maintainer' }, label: { name: 'QA' } },
      { event: 'commented', created_at: 'unavailable', body: 'Invalid record' },
    ],
  }
  github.timeline.mockClear().mockResolvedValue(source)
  expect((await request('', input)).status).toBe(401)
  expect((await request(identity, input, undefined, 'https://outside.invalid')).status).toBe(403)
  expect((await request(identity, { ...input, page: 21 })).status).toBe(400)
  expect((await request(identity, { ...input, issue: '#17' })).status).toBe(400)
  expect((await request(identity, { ...input, repositoryId: 101 })).status).toBe(404)
  expect((await request(identity, { ...input, issue: 18 })).status).toBe(404)
  expect((await request('timeline-other:session', input)).status).toBe(404)
  for (const visible of [new Map(), new Map([[100, { ...manyRepos[0], installation: 99 }]])]) {
    github.visible.mockResolvedValueOnce(visible)
    const denied = await request(identity, input)
    expect(denied.status).toBe(404)
    expect(await denied.json()).not.toHaveProperty('activityScope')
  }
  github.visible.mockRejectedValueOnce(new GitHubError(503, false))
  const verificationError = await request(identity, input)
  expect(verificationError.status).toBe(502)
  expect(await verificationError.json()).not.toHaveProperty('activityScope')
  const timeout = new DOMException('Fixture authorization deadline', 'TimeoutError')
  const deadline = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort(timeout))
  github.visible.mockImplementationOnce(async (_, signal: AbortSignal) => signal.throwIfAborted())
  try {
    const verificationTimeout = await request(identity, input)
    expect(verificationTimeout.status).toBe(502)
    expect(await verificationTimeout.json()).toEqual({ error: 'GitHub access could not be verified. Try again.' })
  } finally { deadline.mockRestore() }
  expect(github.timeline).not.toHaveBeenCalled()

  const response = await request(identity, { ...input, installationId: 999 })
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  const authorizedPage = await response.json()
  expect(authorizedPage).toMatchObject({
    entries: [
      { id: 'comment:5', kind: 'comment', author: 'author', text: '**Evidence**', url: source.issueUrl + '#issuecomment-5' },
      { id: 'event:5', kind: 'event', author: 'maintainer', text: 'Labeled · QA', url: source.issueUrl },
    ], nextPage: 2, limited: false, activityScope: expect.stringMatching(/^[\w-]{43}$/),
  })
  expect(github.timeline).toHaveBeenCalledWith(manyRepos[0], 17, 1, 'token-timeline-owner', expect.any(AbortSignal))
  expect(await (await request(identity, { ...input, page: 20 })).json()).toMatchObject({ nextPage: null, limited: true })
  for (const [error, status] of [[new GitHubError(403, true), 429], [new GitHubError(503, false), 502]] as const) {
    github.timeline.mockRejectedValueOnce(error)
    const unavailableSource = await request(identity, input)
    expect(unavailableSource.status).toBe(status)
    expect(await unavailableSource.json()).toMatchObject({ code: 'verified-timeline-unavailable', activityScope: authorizedPage.activityScope })
  }
  github.timeline.mockRejectedValueOnce(new GitHubError(403, false))
  expect((await request(identity, input)).status).toBe(404)

  github.timeline.mockImplementationOnce(async () => {
    expect((await request(identity, { action: 'disconnect' })).status).toBe(200)
    throw new GitHubError(503, false)
  })
  const disconnected = await request(identity, input)
  expect(disconnected.status).toBe(409)
  expect(await disconnected.json()).toEqual({ error: 'The GitHub connection changed. Reload the workspace.' })
})
