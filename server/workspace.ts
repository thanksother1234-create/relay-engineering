import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { AttributionHistory, Repository, Snapshot, Work } from '../src/domain.js'
import type { IssueActivityPage } from '../src/issue-activity-types.js'
import { pool, transaction } from './db.js'
import { authorizedRepositories, GitHubError, installationToken, issueTimelinePage, type AuthorizedRepository } from './github.js'
import { issueActivityPageLimit, parseIssueTimeline, VerifiedTimelineUnavailable } from './issue-activity.js'
import { productId, productInput, readProducts, setProductArchived, writeProduct } from './products.js'
import { HttpError, seal, sha, unseal } from './security.js'
import { synchronize } from './sync.js'

interface Grant { grant_id: string; token_envelope: string; expires_at: Date }
interface Schedule { next_sync_at: Date | null; syncing_repository_id: string | null }
interface SavedRepo {
  repository_id: string; installation_id: string; revision: string; generation: string; snapshot: Snapshot | null
  synchronized_at: Date | null; due: boolean; sync_retry_at: Date | null; sync_error: string | null
}
const maxRepositories = 25
const syncCooldownMs = 15_000
const syncClaimMs = 55_000
const syncBudgetMs = 42_000
const retryMs = 5 * 60_000
const emptySnapshot = (): Snapshot => ({ items: [], repositories: [], activity: [], warnings: [], asOf: new Date().toISOString() })
function safeId(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 }
function keyFor(work: Work) { return `${work.repo}:${work.kind}:${work.id}` }
const aad = (user: string, grant: string) => `${user}:${grant}`

export async function finishGrant(user: string, session: string, state: string) {
  const id = randomUUID()
  const hash = sha(state)
  await transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [user])
    const { rows: [attempt] } = await client.query<{ pending_token: string; pending_expires_at: Date; pending_github_id: string }>(`DELETE FROM relay_oauth_attempt
      WHERE state_hash=$1 AND user_id=$2 AND session_id=$3 AND expires_at>now() AND pending_expires_at>now()
      RETURNING pending_token,pending_expires_at,pending_github_id`, [hash, user, session])
    if (!attempt) throw new HttpError(401, 'GitHub authorization no longer matches this session. Connect again.')
    const token = unseal(attempt.pending_token, `${user}:${hash}`)
    await client.query('DELETE FROM relay_connection WHERE user_id=$1 AND github_user_id<>$2', [user, attempt.pending_github_id])
    await client.query(`INSERT INTO relay_connection (user_id,grant_id,github_user_id,token_envelope,expires_at)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET grant_id=excluded.grant_id,
      token_envelope=excluded.token_envelope, expires_at=excluded.expires_at`, [user, id, attempt.pending_github_id, seal(token, aad(user, id)), attempt.pending_expires_at])
  })
}

async function access(user: string, signal: AbortSignal = AbortSignal.timeout(syncBudgetMs)) {
  const { rows: [grant] } = await pool().query<Grant>('SELECT grant_id,token_envelope,expires_at FROM relay_connection WHERE user_id=$1', [user])
  if (!grant || grant.expires_at.getTime() <= Date.now()) return null
  const token = unseal(grant.token_envelope, aad(user, grant.grant_id))
  const visible = await authorizedRepositories(token, signal)
  return { grant, visible, token }
}

async function issueSelection(client: Pick<PoolClient, 'query'>, user: string, repositoryId: number, issue: number) {
  const { rows: [row] } = await client.query<{ installation_id: string; generation: string }>(`SELECT installation_id,generation FROM relay_repository
    WHERE user_id=$1 AND repository_id=$2 AND EXISTS (
      SELECT FROM jsonb_array_elements(snapshot->'items') item WHERE item->>'kind'='issue' AND item->>'id'=$3
    )`, [user, repositoryId, `#${issue}`])
  return row
}

export async function issueActivity(user: string, repositoryId: unknown, issue: unknown, page: unknown): Promise<IssueActivityPage> {
  if (!safeId(repositoryId) || !safeId(issue) || !safeId(page) || page > issueActivityPageLimit) {
    throw new HttpError(400, 'Choose a valid issue and timeline page.')
  }
  const unavailable = () => new HttpError(404, 'Issue unavailable in this workspace.')
  const issueDenied = (error: unknown) => error instanceof GitHubError
    && (error.upstream === 404 || error.upstream === 410 || (error.upstream === 403 && error.status !== 429))
  const local = await issueSelection(pool(), user, repositoryId, issue)
  if (!local) throw unavailable()
  const timeout = AbortSignal.timeout(22_000)
  const verified = await access(user, timeout).catch((error: unknown) => {
    if (issueDenied(error)) throw unavailable()
    if (timeout.aborted && error === timeout.reason) throw new HttpError(502, 'GitHub access could not be verified. Try again.')
    throw error
  })
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const repo = verified.visible.get(repositoryId)
  if (!repo || repo.installation !== Number(local.installation_id)) throw unavailable()

  const result = await issueTimelinePage(repo, issue, page, verified.token, timeout).then(source => ({ source }), (error: unknown) => {
    if (issueDenied(error)) throw unavailable()
    if (error instanceof GitHubError && error.status === 429) return { status: 429 } as const
    if ((timeout.aborted && error === timeout.reason) || (error instanceof GitHubError && error.upstream >= 500)) return { status: 502 } as const
    throw error
  })

  return transaction(async client => {
    await lockConnection(client, user, verified.grant, 'share')
    const current = await issueSelection(client, user, repositoryId, issue)
    if (!current || current.installation_id !== local.installation_id || current.generation !== local.generation) throw unavailable()
    const activityScope = sha(JSON.stringify([verified.grant.grant_id, current.generation, repositoryId, issue]))
    if ('status' in result) throw new VerifiedTimelineUnavailable(result.status, activityScope)
    const { source } = result
    return {
      entries: parseIssueTimeline(source.data, source.issueUrl, page),
      nextPage: source.more && page < issueActivityPageLimit ? page + 1 : null,
      limited: source.more && page === issueActivityPageLimit,
      fetchedAt: new Date().toISOString(),
      activityScope,
    }
  })
}

async function selected(user: string, client: Pick<PoolClient, 'query'>) {
  const { rows } = await client.query<SavedRepo>(`SELECT repository.*, (
    synchronized_at IS NULL OR synchronized_at < now() - interval '30 minutes'
    OR EXISTS (SELECT 1 FROM relay_webhook_event event WHERE event.installation_id=repository.installation_id
      AND (event.repository_id IS NULL OR event.repository_id=repository.repository_id) AND event.received_at > repository.synchronized_at)
    ) AS due FROM relay_repository repository WHERE repository.user_id=$1 ORDER BY sync_retry_at NULLS FIRST, synchronized_at NULLS FIRST, repository_id`, [user])
  return rows
}

async function verifiedSelection(user: string, verified: NonNullable<Awaited<ReturnType<typeof access>>>, client: Pick<PoolClient, 'query'> = pool()) {
  const saved = await selected(user, client)
  return saved.filter(row => {
    const permitted = verified.visible.get(Number(row.repository_id))
    return permitted && permitted.installation === Number(row.installation_id)
  })
}

async function lockConnection(client: PoolClient, user: string, grant: Grant, mode: 'share' | 'update') {
  const { rows: [schedule] } = await client.query<Schedule>(`SELECT next_sync_at,syncing_repository_id FROM relay_connection
    WHERE user_id=$1 AND grant_id=$2 AND expires_at>now() ${mode === 'update' ? 'FOR UPDATE' : 'FOR SHARE'}`, [user, grant.grant_id])
  if (!schedule) throw new HttpError(409, 'The GitHub connection changed. Reload the workspace.')
  return schedule
}

function repositoryLimit() {
  const configured = Number(process.env.RELAY_REPOSITORY_LIMIT ?? maxRepositories)
  return Number.isInteger(configured) && configured >= 1 && configured <= maxRepositories ? configured : maxRepositories
}

export async function disconnect(user: string) {
  await transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [user])
    await client.query('DELETE FROM relay_connection WHERE user_id=$1', [user])
    await client.query('DELETE FROM relay_oauth_attempt WHERE user_id=$1', [user])
  })
}

export async function repositoryOptions(user: string) {
  const verified = await access(user)
  const slug = process.env.GITHUB_APP_SLUG
  const installUrl = slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : undefined
  const limit = repositoryLimit()
  if (!verified) return { authorized: false, repositories: [], installUrl, limit }
  const configured = await transaction(async client => {
    await lockConnection(client, user, verified.grant, 'share')
    return verifiedSelection(user, verified, client)
  })
  const ids = new Set(configured.map(row => Number(row.repository_id)))
  return { authorized: true, installUrl, limit, repositories: [...verified.visible.values()].map(repo => ({ id: repo.id, name: repo.full_name, selected: ids.has(repo.id) })).sort((a, b) => a.name.localeCompare(b.name)) }
}

export async function selectRepositories(user: string, input: unknown, signal?: AbortSignal) {
  const limit = repositoryLimit()
  if (!Array.isArray(input) || input.length > maxRepositories || !input.every(safeId) || new Set(input).size !== input.length) throw new HttpError(400, `Select up to ${limit} unique authorized repositories.`)
  const verified = await access(user, signal)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const choices = input.map(id => verified.visible.get(id))
  if (!choices.every((repo): repo is AuthorizedRepository => Boolean(repo))) throw new HttpError(403, 'GitHub did not authorize one of those repositories.')
  await transaction(async client => {
    await lockConnection(client, user, verified.grant, 'update')
    if (input.length > limit) {
      const saved = new Set((await verifiedSelection(user, verified, client)).map(row => Number(row.repository_id)))
      if (input.some(id => !saved.has(id))) throw new HttpError(400, `Select up to ${limit} authorized repositories before adding new ones.`)
    }
    await client.query('DELETE FROM relay_repository WHERE user_id=$1 AND NOT (repository_id=ANY($2::bigint[]))', [user, input])
    for (const repo of choices) {
      await client.query('DELETE FROM relay_repository WHERE user_id=$1 AND repository_id=$2 AND installation_id<>$3', [user, repo.id, repo.installation])
      await client.query(`INSERT INTO relay_repository (user_id,repository_id,installation_id,full_name) VALUES ($1,$2,$3,$4)
        ON CONFLICT (user_id,repository_id) DO UPDATE SET full_name=excluded.full_name`, [user, repo.id, repo.installation, repo.full_name])
    }
  })
}

export async function syncWorkspace(user: string, dueOnly: boolean, signal = AbortSignal.timeout(syncBudgetMs)) {
  const verified = await access(user, signal)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const claim = randomUUID()
  const job = await transaction(async client => {
    const schedule = await lockConnection(client, user, verified.grant, 'update')
    const now = Date.now()
    const configured = (await verifiedSelection(user, verified, client)).filter(row => dueOnly ? row.due : !row.synchronized_at || now - row.synchronized_at.getTime() > 45_000)
    const row = configured.find(row => !row.sync_retry_at || row.sync_retry_at.getTime() <= now)
    if (!row || (schedule.next_sync_at?.getTime() ?? 0) > now) return { row: null, remaining: configured.length }
    await client.query('UPDATE relay_connection SET next_sync_at=$2,sync_claim=$3,syncing_repository_id=$4 WHERE user_id=$1', [user, new Date(now + syncClaimMs), claim, row.repository_id])
    return { row, remaining: configured.length - 1 }
  })
  const { row, remaining } = job
  if (!row) return { synced: false, remaining }
  const repo = verified.visible.get(Number(row.repository_id))!
  let result: Snapshot | undefined
  let failure: 'rate_limit' | 'timeout' | 'github' | null = null
  let retryAt: Date | null = null
  const provider = new AbortController()
  const repoSignal = AbortSignal.any([signal, provider.signal])
  try {
    result = await synchronize(repo, await installationToken(repo, repoSignal), row.snapshot, repoSignal)
  } catch (error) {
    const rateLimit = error instanceof GitHubError && error.status === 429 ? error : null
    failure = rateLimit ? 'rate_limit' : signal.aborted ? 'timeout' : 'github'
    const serverRetry = rateLimit?.retryAt ?? 0
    retryAt = new Date(Math.max(Date.now() + retryMs, Number.isFinite(serverRetry) ? serverRetry : 0))
  } finally { provider.abort() }
  return transaction(async client => {
    const next = failure === 'rate_limit' ? retryAt : new Date(Date.now() + syncCooldownMs)
    const locked = await client.query(`UPDATE relay_connection SET next_sync_at=$4,sync_claim=NULL,syncing_repository_id=NULL
      WHERE user_id=$1 AND grant_id=$2 AND sync_claim=$3`, [user, verified.grant.grant_id, claim, next])
    if (!locked.rowCount) return { synced: false, remaining }
    const target = [user, row.repository_id, row.installation_id, row.revision, row.generation]
    const where = 'WHERE user_id=$1 AND repository_id=$2 AND installation_id=$3 AND revision=$4 AND generation=$5'
    if (!result) {
      await client.query(`UPDATE relay_repository SET sync_error=$6,sync_retry_at=$7 ${where}`, [...target, failure, retryAt])
      return { synced: false, remaining, retryAt }
    }
    const saved = await client.query(`UPDATE relay_repository SET snapshot=$6,full_name=$7,synchronized_at=$8,revision=revision+1,sync_error=NULL,sync_retry_at=NULL ${where}`,
      [...target, JSON.stringify(result), repo.full_name, result.asOf])
    return { synced: saved.rowCount === 1, remaining }
  })
}

export async function workspace(user: string) {
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Your GitHub authorization is unavailable. Reconnect from Integrations.')
  const { configured, products, schedule, rows } = await transaction(async client => {
    const schedule = await lockConnection(client, user, verified.grant, 'share')
    const configured = await verifiedSelection(user, verified, client)
    const ids = configured.map(row => Number(row.repository_id))
    const products = await readProducts(client, user, ids)
    const { rows } = await client.query<{ work_key: string; note: string; recorded_at: Date }>('SELECT work_key,note,recorded_at FROM relay_classification WHERE user_id=$1 AND repository_id=ANY($2::bigint[]) ORDER BY id', [user, ids])
    return { schedule, configured, products, rows }
  })
  const snapshot = emptySnapshot()
  const sourceDates: string[] = []
  for (const row of configured) {
    const repo = verified.visible.get(Number(row.repository_id))!
    const warnings = (row.snapshot?.warnings ?? []).map(warning => `${repo.full_name} · ${warning}`)
    if (!row.snapshot) warnings.push(`${repo.full_name} is waiting for an initial sync.`)
    if (row.sync_error) {
      const reason = row.sync_error === 'rate_limit' ? 'GitHub rate limit' : row.sync_error === 'timeout' ? 'Sync timed out' : 'GitHub sync failed'
      warnings.push(`${repo.full_name} · ${reason}. Relay will retry automatically while the workspace is open.`)
    }
    const repository: Repository = { id: repo.id, name: repo.full_name, description: repo.description || 'GitHub repository', language: repo.language || 'Unknown', synchronizedAt: row.synchronized_at?.toISOString() ?? null, warnings }
    snapshot.repositories.push(repository)
    snapshot.warnings.push(...warnings)
    if (!row.snapshot) continue
    sourceDates.push(row.snapshot.asOf)
    snapshot.items.push(...row.snapshot.items.map((item): Work => {
      if (item.stage === 'Ready for release' && (row.due || row.sync_error || item.workflow?.source !== 'signoff')) {
        return { ...item, repo: repo.full_name, stage: 'In review', workflow: { label: item.workflow?.label, source: 'unverified', detail: 'A fresh GitHub sync is required to verify current release readiness.' } }
      }
      return { ...item, repo: repo.full_name }
    }))
    snapshot.activity.push(...row.snapshot.activity.map(event => ({ ...event, repo: repo.full_name })))
  }
  snapshot.items.sort((a, b) => b.updated.localeCompare(a.updated))
  snapshot.activity.sort((a, b) => b.at.localeCompare(a.at))
  if (sourceDates.length) snapshot.asOf = sourceDates.sort()[0]
  const overrides: AttributionHistory = Object.create(null)
  for (const row of rows) (overrides[row.work_key] ??= []).push({ note: row.note, at: row.recorded_at.toISOString() })
  const now = Date.now()
  const nextAllowed = schedule.next_sync_at?.getTime() ?? 0
  const active = nextAllowed > now ? configured.find(row => row.repository_id === schedule.syncing_repository_id) : undefined
  return {
    snapshot, products, overrides, needsSync: configured.some(row => row.due && (!row.sync_retry_at || row.sync_retry_at.getTime() <= now)),
    sync: { total: configured.length, ready: configured.filter(row => row.snapshot).length, failed: configured.filter(row => row.sync_error).length, active: active ? verified.visible.get(Number(active.repository_id))?.full_name : undefined, nextAttemptAt: nextAllowed > now ? schedule.next_sync_at?.toISOString() : undefined },
  }
}

export async function changeProduct(user: string, body: Record<string, unknown>) {
  const archive = body.action === 'archive-product' || body.action === 'restore-product'
  const id = body.action === 'create-product' ? null : productId(body.id)
  const input = archive ? null : productInput(body)
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  return transaction(async client => {
    await lockConnection(client, user, verified.grant, 'update')
    const allowed = new Set((await verifiedSelection(user, verified, client)).map(row => Number(row.repository_id)))
    if (!input) return setProductArchived(client, user, id!, body.action === 'archive-product')
    if (input.repositoryIds.some(repo => !allowed.has(repo))) throw new HttpError(403, 'A repository is no longer selected or authorized. Reload the workspace.')
    return writeProduct(client, user, id, input)
  })
}

export async function classify(user: string, key: unknown, note: unknown) {
  if (typeof key !== 'string' || typeof note !== 'string' || !note.trim() || note.trim().length > 160) throw new HttpError(400, 'Provide up to 160 characters of attribution evidence.')
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const row = (await verifiedSelection(user, verified)).find(row => row.snapshot?.items.some(work => keyFor(work) === key))
  if (!row) throw new HttpError(404, 'Work item unavailable.')
  await pool().query(`INSERT INTO relay_classification (user_id,repository_id,work_key,note)
    SELECT user_id,repository_id,$3,$4 FROM relay_repository WHERE user_id=$1 AND repository_id=$2
      AND EXISTS (SELECT 1 FROM relay_connection WHERE user_id=$1 AND grant_id=$5)`, [user, row.repository_id, key, note.trim(), verified.grant.grant_id])
}
