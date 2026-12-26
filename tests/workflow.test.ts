import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { synchronize } from '../server/sync'
import { workflowStage, type ReviewObservation } from '../server/workflow'

const head = 'a'.repeat(40)
const base = 'b'.repeat(40)
const url = 'https://github.com/owner/project/pull/1'
const qa: ReviewObservation = {
  id: 42, user: { login: 'qa-reviewer', type: 'User' }, state: 'APPROVED', commit_id: head,
  submitted_at: '2026-12-25T11:00:00Z', html_url: `${url}#pullrequestreview-42`, body: `<!-- relay-qa head=${head} base=${base} -->`,
}
const signoff: ReviewObservation = {
  id: 43, user: { login: 'release-signoff', type: 'User' }, state: 'APPROVED', commit_id: head,
  submitted_at: '2026-12-25T12:00:00Z', html_url: `${url}#pullrequestreview-43`, body: `<!-- relay-signoff head=${head} base=${base} qa=42 -->`,
}
const pull = { head, base, author: 'implementer', reviews: [qa, signoff], canRelease: true }
const ready = ['status:ready-for-release']

beforeEach(() => {
  vi.stubEnv('RELAY_QA_REVIEWERS', 'qa-reviewer')
  vi.stubEnv('RELAY_SIGNOFF_REVIEWERS', 'release-signoff')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('maps exact workflow labels and leaves conflicting, missing and unrelated labels unclaimed', () => {
  for (const [label, stage] of [
    ['status:in-progress', 'In progress'], ['status:pending-qa', 'Pending QA'], ['status:qa-in-progress', 'QA in progress'],
    ['status:pending-sign-off', 'Pending sign-off'], ['status:changes-requested', 'Changes requested'], ['status:qa-blocked', 'QA blocked'],
  ]) expect(workflowStage([label], 'Backlog').stage).toBe(stage)
  expect(workflowStage(['status:pending-qa-later', 'Status:pending-qa'], 'Backlog')).toEqual({ stage: 'Backlog' })
  expect(workflowStage(['status:pending-qa', 'status:qa-in-progress'], 'In review')).toMatchObject({ stage: 'In review', workflow: { source: 'conflict' } })
  expect(workflowStage(ready, 'Backlog')).toMatchObject({ stage: 'Backlog', workflow: { source: 'unverified' } })
})

it('requires distinct current approvals, signer policy, and current passing checks for release readiness', () => {
  expect(workflowStage(['status:pending-sign-off'], 'In review', pull)).toMatchObject({ stage: 'Pending sign-off', workflow: { source: 'qa', reviewer: 'qa-reviewer', url: qa.html_url } })
  expect(workflowStage(ready, 'In review', pull)).toMatchObject({ stage: 'Ready for release', workflow: { source: 'signoff', reviewer: 'release-signoff', url: signoff.html_url, qaUrl: qa.html_url } })
  for (const observation of [
    { ...pull, base: undefined }, { ...pull, base: 'c'.repeat(40) }, { ...pull, head: 'c'.repeat(40) },
    { ...pull, canRelease: false }, { ...pull, reviews: [signoff] }, { ...pull, reviews: [qa] },
    { ...pull, author: 'release-signoff' },
    { ...pull, reviews: [qa, { ...signoff, body: signoff.body?.replace('qa=42', 'qa=41') }] },
    { ...pull, reviews: [qa, signoff, { ...signoff, submitted_at: '2026-12-25T13:00:00Z', state: 'DISMISSED' }] },
  ]) expect(workflowStage(ready, 'In review', observation)).toMatchObject({ stage: 'In review', workflow: { source: 'unverified' } })
  vi.stubEnv('RELAY_SIGNOFF_REVIEWERS', 'qa-reviewer')
  expect(workflowStage(ready, 'In review', { ...pull, reviews: [qa, { ...signoff, user: qa.user }] }).stage).toBe('In review')
})

it('keeps GitHub merge and deployment facts authoritative over workflow labels', async () => {
  const now = new Date().toISOString()
  const common = {
    title: 'Synthetic pull request', body: null, created_at: now, updated_at: now, assignee: null, user: { login: 'implementer' },
    labels: [{ name: 'status:pending-qa' }], base: { ref: 'main', sha: base }, head: { sha: head }, draft: false,
  }
  const rows = [
    { ...common, number: 1, html_url: url, state: 'open', merged_at: null, merge_commit_sha: null },
    { ...common, number: 2, html_url: `${url}/2`, state: 'closed', merged_at: now, merge_commit_sha: 'unmatched' },
    { ...common, number: 3, html_url: `${url}/3`, state: 'closed', merged_at: now, merge_commit_sha: 'matched' },
  ]
  vi.stubGlobal('fetch', vi.fn(async (value: string) => {
    const target = new URL(value)
    const path = target.pathname.replace('/repos/owner/project', '')
    if (path === '/pulls') return Response.json(target.searchParams.get('state') === 'open' ? rows.slice(0, 1) : rows)
    if (path === '/deployments') return Response.json([{ id: 1, sha: 'matched', environment: 'production', created_at: now }])
    if (path === '/deployments/1/statuses') return Response.json([{ state: 'success', created_at: now }])
    if (path.endsWith('/check-runs')) return Response.json({ check_runs: [] })
    return Response.json([])
  }))
  const snapshot = await synchronize({ id: 1, installation: 1, full_name: 'owner/project', description: null, language: null }, 'fake-token', null)
  expect(snapshot.items.map(work => [work.id, work.stage])).toEqual([['#1', 'Pending QA'], ['#2', 'Merged'], ['#3', 'Deployed']])
  expect(snapshot.items[2].evidence.some(event => event.title === 'Deployment · success')).toBe(true)
})
