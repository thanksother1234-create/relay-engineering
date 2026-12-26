export const stages = ['Backlog', 'In progress', 'In review', 'Pending QA', 'QA in progress', 'Changes requested', 'QA blocked', 'Pending sign-off', 'Ready for release', 'Blocked', 'Merged', 'Deployed'] as const
export type Stage = typeof stages[number]
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low' | 'Unspecified'
export type Check = 'Passed' | 'Failed' | 'Running' | 'Unavailable'
export interface Evidence { title: string; at: string; detail: string; url?: string; repo?: string }
export interface WorkflowEvidence {
  label?: string
  source: 'label' | 'conflict' | 'unverified' | 'qa' | 'signoff'
  detail: string
  reviewer?: string
  url?: string
  qaUrl?: string
}
export interface Work {
  id: string; title: string; repo: string; kind: 'issue' | 'pull'; stage: Stage
  priority: Priority; author: string; owner: string; labels: string[]; check: Check
  created: string; updated: string; merged?: string; reviewed?: string; started?: string
  linked?: string; url?: string; description: string; evidence: Evidence[]
  attribution?: string; handoff?: string; approved?: boolean; reviewGap?: string; workflow?: WorkflowEvidence
}
export interface Repository { id?: number; name: string; description: string; language: string; synchronizedAt?: string | null; warnings?: string[] }
export interface Snapshot { items: Work[]; repositories: Repository[]; activity: Evidence[]; asOf: string; warnings: string[] }
export interface SyncProgress { total: number; ready: number; failed: number; active?: string; nextAttemptAt?: string }
export const day = 86_400_000
export const elapsed = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / day
export const terminal = (stage: Stage) => stage === 'Merged' || stage === 'Deployed'
export const inQaQueue = (work: Work) => !terminal(work.stage) && (
  ['Pending QA', 'QA in progress', 'QA blocked', 'Pending sign-off'].includes(work.stage) || work.workflow?.label === 'status:changes-requested'
)
export const attention = (work: Work, now: string) => [
  work.stage === 'Blocked' && 'Delivery blocked',
  work.check === 'Failed' && 'CI checks failed',
  work.kind === 'pull' && !terminal(work.stage) && elapsed(work.updated, now) >= 7 && 'PR inactive for 7+ days',
  work.kind === 'pull' && !terminal(work.stage) && work.reviewGap && work.reviewGap,
  work.stage === 'Changes requested' && (work.workflow?.label === 'status:changes-requested' ? 'QA requested changes' : 'Reviewer requested changes'),
  work.stage === 'QA blocked' && 'Independent QA blocked',
  !terminal(work.stage) && work.workflow?.source === 'conflict' && 'Conflicting workflow labels',
  !terminal(work.stage) && work.workflow?.source === 'unverified' && work.workflow.detail,
  work.kind === 'pull' && work.stage === 'Merged' && 'Deployment evidence missing',
].filter((reason): reason is string => Boolean(reason))

export function median(values: number[]) {
  const valid = values.filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
  const midpoint = Math.floor(valid.length / 2)
  return valid.length ? (valid[midpoint] + valid[Math.floor((valid.length - 1) / 2)]) / 2 : null
}

export function measures(items: Work[], asOf: string, days: number) {
  const inWindow = (date?: string) => date !== undefined && elapsed(date, asOf) >= 0 && elapsed(date, asOf) < days
  const pulls = items.filter(item => item.kind === 'pull')
  const merged = pulls.filter(item => inWindow(item.merged))
  const reviews = pulls.filter(item => inWindow(item.reviewed))
  const checks = pulls.filter(item => inWindow(item.updated) && (item.check === 'Passed' || item.check === 'Failed'))
  return {
    open: items.filter(item => item.kind === 'issue' && !terminal(item.stage)).length,
    inProgress: items.filter(item => item.stage === 'In progress').length,
    pulls: pulls.filter(item => !terminal(item.stage)).length,
    blocked: items.filter(item => item.stage === 'Blocked').length,
    merged: merged.length,
    review: median(reviews.map(item => elapsed(item.created, item.reviewed!))),
    lead: median(merged.map(item => elapsed(item.created, item.merged!))),
    cycle: median(merged.flatMap(item => item.started ? [elapsed(item.started, item.merged!)] : [])),
    failure: checks.length ? Math.round(100 * checks.filter(item => item.check === 'Failed').length / checks.length) : null,
    checks: checks.length,
    aging: median(items.filter(item => item.stage === 'Backlog').map(item => elapsed(item.created, asOf))),
    reviewCount: reviews.length,
  }
}

export function throughput(items: Work[], asOf: string, days: number) {
  return Array.from({ length: 7 }, (_, index) => {
    const end = days * (6 - index) / 7
    const start = days * (7 - index) / 7
    const bucket = items.filter(item => item.merged && elapsed(item.merged, asOf) >= end && elapsed(item.merged, asOf) < start)
    return { label: new Date(Date.parse(asOf) - start * day).toISOString().slice(0, 10), human: bucket.filter(item => !item.attribution).length, agent: bucket.filter(item => item.attribution).length }
  })
}


export type AttributionHistory = Record<string, { note: string; at: string }[]>
