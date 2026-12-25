import { randomUUID } from 'node:crypto'
import type { AttributionHistory, Snapshot, Work } from '../src/domain.js'
import { pool, transaction } from './db.js'
import { authorizedRepositories, installationToken, type AuthorizedRepository } from './github.js'
import { HttpError, seal, sha, unseal } from './security.js'
import { synchronize } from './sync.js'

interface Grant { grant_id: string; token_envelope: string; expires_at: Date }
interface SavedRepo { repository_id: string; installation_id: string; revision: string; generation: string; full_name: string; snapshot: Snapshot | null; synchronized_at: Date | null; due: boolean }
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

async function access(user: string) {
  const { rows: [grant] } = await pool().query<Grant>('SELECT grant_id,token_envelope,expires_at FROM relay_connection WHERE user_id=$1', [user])
  if (!grant || grant.expires_at.getTime() <= Date.now()) return null
  const visible = await authorizedRepositories(unseal(grant.token_envelope, aad(user, grant.grant_id)))
  return { grant, visible }
}

async function selected(user: string) {
  const { rows } = await pool().query<SavedRepo>(`SELECT repository.*, (
    synchronized_at IS NULL OR synchronized_at < now() - interval '5 minutes'
    OR EXISTS (SELECT 1 FROM relay_webhook_event event WHERE event.installation_id=repository.installation_id
      AND (event.repository_id IS NULL OR event.repository_id=repository.repository_id) AND event.received_at > repository.synchronized_at)
    ) AS due FROM relay_repository repository WHERE repository.user_id=$1 ORDER BY synchronized_at NULLS FIRST, repository_id`, [user])
  return rows
}

async function verifiedSelection(user: string, verified: NonNullable<Awaited<ReturnType<typeof access>>>) {
  const saved = await selected(user)
  return saved.filter(row => {
    const permitted = verified.visible.get(Number(row.repository_id))
    return permitted && permitted.installation === Number(row.installation_id)
  })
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
  if (!verified) return { authorized: false, repositories: [], installUrl }
  const configured = await verifiedSelection(user, verified)
  const ids = new Set(configured.map(row => Number(row.repository_id)))
  return { authorized: true, installUrl, repositories: [...verified.visible.values()].map(repo => ({ id: repo.id, name: repo.full_name, selected: ids.has(repo.id) })).sort((a, b) => a.name.localeCompare(b.name)) }
}

export async function selectRepositories(user: string, input: unknown) {
  if (!Array.isArray(input) || input.length > 4 || !input.every(safeId) || new Set(input).size !== input.length) throw new HttpError(400, 'Select up to four authorized repositories.')
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const choices = input.map(id => verified.visible.get(id))
  if (!choices.every((repo): repo is AuthorizedRepository => Boolean(repo))) throw new HttpError(403, 'GitHub did not authorize one of those repositories.')
  await transaction(async client => {
    const { rowCount } = await client.query('SELECT 1 FROM relay_connection WHERE user_id=$1 AND grant_id=$2 FOR UPDATE', [user, verified.grant.grant_id])
    if (!rowCount) throw new HttpError(409, 'The GitHub connection changed. Reload repositories.')
    await client.query('DELETE FROM relay_repository WHERE user_id=$1 AND NOT (repository_id=ANY($2::bigint[]))', [user, input])
    for (const repo of choices) {
      await client.query(`INSERT INTO relay_repository (user_id,repository_id,installation_id,full_name) VALUES ($1,$2,$3,$4)
        ON CONFLICT (user_id,repository_id) DO NOTHING`, [user, repo.id, repo.installation, repo.full_name])
      await client.query('UPDATE relay_repository SET installation_id=$3, full_name=$4, snapshot=NULL, synchronized_at=NULL, revision=revision+1 WHERE user_id=$1 AND repository_id=$2 AND installation_id<>$3', [user, repo.id, repo.installation, repo.full_name])
    }
  })
}

export async function syncWorkspace(user: string, dueOnly: boolean) {
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Connect GitHub to continue.')
  const configured = (await verifiedSelection(user, verified)).filter(row => dueOnly ? row.due : !row.synchronized_at || Date.now() - row.synchronized_at.getTime() > 45_000)
  const row = configured[0]
  if (!row) return { synced: false, remaining: 0 }
  const repo = verified.visible.get(Number(row.repository_id))!
  const result = await synchronize(repo, await installationToken(repo), row.snapshot)
  const saved = await pool().query(`UPDATE relay_repository repository SET snapshot=$6, full_name=$7, synchronized_at=$8, revision=revision+1
    WHERE repository.user_id=$1 AND repository.repository_id=$2 AND repository.installation_id=$3 AND repository.revision=$4 AND repository.generation=$9
    AND EXISTS (SELECT 1 FROM relay_connection WHERE user_id=$1 AND grant_id=$5)`,
  [user, repo.id, repo.installation, row.revision, verified.grant.grant_id, JSON.stringify(result), repo.full_name, result.asOf, row.generation])
  return { synced: saved.rowCount === 1, remaining: Math.max(0, configured.length - 1) }
}

export async function workspace(user: string) {
  const verified = await access(user)
  if (!verified) throw new HttpError(401, 'Your GitHub authorization is unavailable. Reconnect from Integrations.')
  const configured = await verifiedSelection(user, verified)
  const snapshot = emptySnapshot()
  const sourceDates: string[] = []
  for (const row of configured) {
    const repo = verified.visible.get(Number(row.repository_id))!
    snapshot.repositories.push({ name: repo.full_name, description: repo.description || 'GitHub repository', language: repo.language || 'Unknown' })
    if (!row.snapshot) { snapshot.warnings.push(`${repo.full_name} is waiting for an initial sync.`); continue }
    sourceDates.push(row.snapshot.asOf)
    snapshot.items.push(...row.snapshot.items.map(item => ({ ...item, repo: repo.full_name })))
    snapshot.activity.push(...row.snapshot.activity)
    snapshot.warnings.push(...row.snapshot.warnings.map(warning => `${repo.full_name} · ${warning}`))
  }
  snapshot.items.sort((a, b) => b.updated.localeCompare(a.updated))
  snapshot.activity.sort((a, b) => b.at.localeCompare(a.at))
  if (sourceDates.length) snapshot.asOf = sourceDates.sort()[0]
  const { rows } = await pool().query<{ work_key: string; note: string; recorded_at: Date }>('SELECT work_key,note,recorded_at FROM relay_classification WHERE user_id=$1 AND repository_id=ANY($2::bigint[]) ORDER BY id', [user, configured.map(row => row.repository_id)])
  const overrides: AttributionHistory = Object.create(null)
  for (const row of rows) (overrides[row.work_key] ??= []).push({ note: row.note, at: row.recorded_at.toISOString() })
  return { snapshot, overrides, needsSync: configured.some(row => row.due) }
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
