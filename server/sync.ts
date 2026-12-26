import { day, type Check, type Evidence, type Snapshot, type Stage, type Work } from '../src/domain.js'
import { GitHubError, paginate as paginateGitHub, type AuthorizedRepository } from './github.js'
import { workflowStage, type ReviewObservation } from './workflow.js'

interface User { login: string; type?: string }
interface Issue {
  number: number; title: string; body: string | null; state: string; html_url: string
  created_at: string; updated_at: string; user: User | null; assignee: User | null
  labels: { name: string }[]; pull_request?: unknown
}
interface Pull extends Issue {
  draft: boolean; merged_at: string | null; merge_commit_sha: string | null
  head: { sha: string }; base: { ref: string; sha?: string }; requested_reviewers?: User[]
}
interface CheckRun { name: string; conclusion: string | null; started_at?: string; completed_at?: string; html_url?: string }
interface Deployment { id: number; sha: string; environment: string; production_environment?: boolean; created_at: string }
interface DeployStatus { state: string; created_at: string; target_url?: string }
interface BranchRule { type: string; parameters?: { required_approving_review_count?: number } }
interface Commit { sha: string; html_url: string; commit: { message: string; committer: { date: string } } }

const safeLink = (value?: string) => value?.startsWith('https://github.com/') ? value : undefined
const actor = (user: User | null) => user?.login || 'Unknown'
const knownBotActors = new Set(['copilot[bot]', 'copilot-swe-agent[bot]', 'openai-codex[bot]', 'codex[bot]'])
export function explicitAttribution(user: User | null, labels: string[]) {
  if (user?.type === 'Bot' && knownBotActors.has(user.login.toLowerCase())) return `GitHub bot author · ${user.login}`
  const label = labels.find(value => /^(agent:copilot|agent:codex|agent:claude)$/i.test(value))
  return label ? `Explicit repository label · ${label}` : undefined
}
const matches = (list: string[], value: string) => list.some(entry => entry.toLowerCase() === value)
function base(raw: Issue, repo: string, kind: Work['kind']): Work {
  const labels = raw.labels.map(label => label.name)
  const priority = (['Critical', 'High', 'Medium', 'Low'] as const).find(level => matches(labels, `priority:${level.toLowerCase()}`)) || 'Unspecified'
  const url = safeLink(raw.html_url)
  const linked = kind === 'pull' ? raw.body?.match(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/i)?.[1] : undefined
  return {
    id: `#${raw.number}`, title: raw.title, repo, kind, stage: matches(labels, 'blocked') ? 'Blocked' : 'Backlog',
    priority, author: actor(raw.user), owner: raw.assignee ? actor(raw.assignee) : 'Unassigned',
    labels, check: 'Unavailable', created: raw.created_at, updated: raw.updated_at, url,
    linked: linked ? `#${linked}` : undefined, description: raw.body || 'No description provided.',
    evidence: [{ title: kind === 'pull' ? 'Pull request observed' : 'Issue observed', at: raw.updated_at, detail: `GitHub reports ${raw.state}.`, url },
      ...(linked ? [{ title: 'Issue relationship inferred', at: raw.updated_at, detail: `A closing reference to #${linked} appears in the PR description.`, url }] : [])],
    attribution: explicitAttribution(raw.user, labels),
  }
}

async function optional<T>(name: string, warnings: Set<string>, request: Promise<T[]>) {
  try { return await request } catch (error) {
    if (!(error instanceof GitHubError) || ![403, 404, 409, 422].includes(error.upstream) || error.status === 429) throw error
    warnings.add(`${name} unavailable from GitHub. Verify the app permissions and repository state.`)
    return []
  }
}

export async function synchronize(repo: AuthorizedRepository, token: string, previous: Snapshot | null, signal?: AbortSignal): Promise<Snapshot> {
  const paginate: typeof paginateGitHub = (path, token, unpack, stop) => paginateGitHub(path, token, unpack, stop, signal)
  const now = new Date().toISOString()
  const cutoff = previous ? new Date(Date.parse(previous.asOf) - 5 * 60_000).toISOString() : new Date(Date.parse(now) - 90 * day).toISOString()
  const [owner, name] = repo.full_name.split('/').map(encodeURIComponent)
  const path = `/repos/${owner}/${name}`
  const warnings = new Set<string>()
  const [issues, pulls, deployments, commits] = await Promise.all([
    paginate(path + '/issues?state=all&sort=updated&direction=desc' + (previous ? `&since=${encodeURIComponent(cutoff)}` : ''), token, (value: Issue[]) => value),
    paginate(path + '/pulls?state=all&sort=updated&direction=desc', token, (value: Pull[]) => value, pull => pull.updated_at < cutoff),
    optional('Deployment evidence', warnings, paginate(path + '/deployments', token, (value: Deployment[]) => value, deploy => deploy.created_at < new Date(Date.parse(now) - 90 * day).toISOString())),
    optional('Commit history', warnings, paginate(path + '/commits?since=' + encodeURIComponent(cutoff), token, (value: Commit[]) => value)),
  ])
  const existing = new Map((previous?.items || []).map(item => [`${item.kind}:${item.id}`, { ...item, repo: repo.full_name }]))
  for (const issue of issues.filter(issue => !issue.pull_request)) {
    const work = base(issue, repo.full_name, 'issue')
    if (issue.state !== 'open') { existing.delete(`issue:${work.id}`); continue }
    if (work.stage !== 'Blocked' && matches(work.labels, 'in progress')) work.stage = 'In progress'
    existing.set(`issue:${work.id}`, { ...work, ...workflowStage(work.labels, work.stage) })
  }
  // Revisit open PRs even when their updated_at does not move with reviews or checks.
  const openPulls = await paginate(path + '/pulls?state=open', token, (value: Pull[]) => value)
  const branchRules = new Map<string, Promise<BranchRule[]>>()
  const changed = [...new Map([...pulls, ...openPulls].map(pull => [pull.number, pull])).values()]
  const production = deployments.filter(deploy => deploy.production_environment || /^production$/i.test(deploy.environment))
  for (let start = 0; start < changed.length; start += 4) {
    await Promise.all(changed.slice(start, start + 4).map(async raw => {
      const work = base(raw, repo.full_name, 'pull')
      if (raw.state === 'closed' && !raw.merged_at) { existing.delete(`pull:${work.id}`); return }
      let policy = branchRules.get(raw.base.ref)
      if (!policy) {
        policy = optional('Branch rules', warnings, paginate(`${path}/rules/branches/${encodeURIComponent(raw.base.ref)}`, token, (value: BranchRule[]) => value))
        branchRules.set(raw.base.ref, policy)
      }
      const [reviews, checks, rules] = await Promise.all([
        optional('Review history', warnings, paginate(`${path}/pulls/${raw.number}/reviews`, token, (value: ReviewObservation[]) => value)),
        optional('CI check evidence', warnings, paginate(`${path}/commits/${raw.head.sha}/check-runs?filter=latest`, token, (value: { check_runs: CheckRun[] }) => value.check_runs)),
        policy,
      ])
      const observed = reviews.filter(review => review.submitted_at && review.state !== 'PENDING').sort((a, b) => a.submitted_at!.localeCompare(b.submitted_at!))
      const decisions = new Map<string, string>()
      for (const review of observed) if (review.user && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) decisions.set(review.user.login, review.state)
      const failed = checks.some(check => ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'stale'].includes(check.conclusion || ''))
      const check: Check = failed ? 'Failed' : checks.some(item => !item.conclusion) ? 'Running' : checks.some(item => item.conclusion === 'success') && checks.every(item => ['success', 'neutral', 'skipped'].includes(item.conclusion || '')) ? 'Passed' : 'Unavailable'
      const approvals = new Set(observed.filter(review => review.user?.type === 'User' && decisions.get(review.user.login) === 'APPROVED').map(review => review.user!.login)).size
      const approved = approvals > 0
      const requiredReviews = Math.max(0, ...rules.filter(rule => rule.type === 'pull_request').map(rule => rule.parameters?.required_approving_review_count || 0))
      const reviewGap = requiredReviews > approvals ? `Observed ${approvals} of ${requiredReviews} approvals required by branch rules` : undefined
      const openChanges = [...decisions.values()].includes('CHANGES_REQUESTED')
      const fallback: Stage = work.stage === 'Blocked' ? 'Blocked' : raw.draft ? 'In progress' : openChanges ? 'Changes requested' : 'In review'
      const requested = raw.requested_reviewers?.slice(0, 3).map(reviewer => reviewer.login).join(', ') || undefined
      const phase = workflowStage(work.labels, fallback, {
        head: raw.head.sha, base: raw.base.sha, author: raw.user?.login, reviews: observed, reviewer: requested,
        canRelease: !raw.draft && !openChanges && work.stage !== 'Blocked' && !reviewGap && check === 'Passed',
      })
      let stage = phase.stage
      const deployEvents: Evidence[] = []
      if (raw.merged_at) {
        stage = 'Merged'
        for (const deploy of production.filter(deploy => raw.merge_commit_sha === deploy.sha)) {
          const statuses = await optional('Deployment status', warnings, paginate(`${path}/deployments/${deploy.id}/statuses`, token, (value: DeployStatus[]) => value))
          const latest = statuses[0]
          if (latest?.state === 'success') stage = 'Deployed'
          if (latest) deployEvents.push({ title: `Deployment · ${latest.state}`, at: latest.created_at, detail: deploy.environment, url: safeLink(latest.target_url) })
        }
      }
      existing.set(`pull:${work.id}`, { ...work, stage, workflow: phase.workflow, check, reviewGap, merged: raw.merged_at || undefined, reviewed: observed[0]?.submitted_at,
        approved: work.attribution && observed.length ? approved : undefined,
        handoff: work.attribution && (stage === 'Blocked' ? 'Explicit blocker label · human follow-up required' : raw.requested_reviewers?.length ? 'Human review requested on GitHub' : undefined),
        evidence: [...work.evidence, ...observed.filter(review => review.submitted_at).map(review => ({ title: `Review · ${review.state.toLowerCase().replaceAll('_', ' ')}`, at: review.submitted_at!, detail: actor(review.user), url: safeLink(review.html_url) })),
          ...checks.flatMap(run => run.completed_at || run.started_at ? [{ title: `Check · ${run.conclusion || 'running'}`, at: (run.completed_at || run.started_at)!, detail: run.name, url: safeLink(run.html_url) }] : []), ...deployEvents],
      })
    }))
  }
  for (const [key, item] of existing) {
    if (item.kind !== 'pull' || !item.merged || item.stage !== 'Merged') continue
    // Revisit recent merged revisions for deployments arriving after their PR changed.
    if (changed.some(pull => `#${pull.number}` === item.id)) continue
    const mergeSha = item.evidence.find(entry => entry.title === 'Merge revision')?.detail
    if (!mergeSha) continue
    for (const deploy of production.filter(deploy => deploy.sha === mergeSha)) {
      const latest = (await optional('Deployment status', warnings, paginate(`${path}/deployments/${deploy.id}/statuses`, token, (value: DeployStatus[]) => value)))[0]
      if (latest?.state === 'success') existing.set(key, { ...item, stage: 'Deployed', evidence: [...item.evidence, { title: 'Deployment · success', at: latest.created_at, detail: deploy.environment, url: safeLink(latest.target_url) }] })
    }
  }
  for (const pull of changed) {
    const item = existing.get(`pull:#${pull.number}`)
    if (item && pull.merge_commit_sha && pull.merged_at) item.evidence.push({ title: 'Merge revision', at: pull.merged_at, detail: pull.merge_commit_sha, url: item.url })
  }
  const items = [...existing.values()].sort((a, b) => b.updated.localeCompare(a.updated))
  const commitEvents = commits.map(commit => ({ title: 'Commit observed', at: commit.commit.committer.date, detail: `${commit.sha.slice(0, 8)} · ${commit.commit.message.split('\n')[0]}`, url: safeLink(commit.html_url) }))
  const activity = [...items.flatMap(item => item.evidence), ...commitEvents, ...(previous?.activity || []).filter(entry => entry.title === 'Commit observed')]
  const unique = [...new Map(activity.map(entry => [JSON.stringify(entry), entry])).values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150)
  return { items, repositories: [{ name: repo.full_name, description: repo.description || 'GitHub repository', language: repo.language || 'Unknown' }], activity: unique, asOf: now, warnings: [...warnings] }
}
