import { day, type Check, type Priority, type Snapshot, type Stage, type Work } from './domain'
import type { Product } from './product-scope'

const asOf = '2026-12-25T14:00:00Z'
const ago = (days: number) => new Date(Date.parse(asOf) - days * day).toISOString()
const repositories = [
  { name: 'platform-api', description: 'Shared APIs and transaction orchestration', language: 'TypeScript' },
  { name: 'client-portal', description: 'Customer self-service and account management', language: 'TypeScript' },
  { name: 'risk-engine', description: 'Risk decisions and policy evaluation', language: 'Python' },
  { name: 'infra-core', description: 'Infrastructure and release automation', language: 'Terraform' },
].map((repo, index) => ({ ...repo, id: index + 1, synchronizedAt: asOf }))

export const demoProducts: Product[] = [
  { id: 'customer-experience', name: 'Customer Experience', description: 'Account access and self-service delivery.', color: 'indigo', archived: false, repositoryIds: [1, 2] },
  { id: 'risk-platform', name: 'Risk Platform', description: 'Risk policy and transaction controls.', color: 'teal', archived: false, repositoryIds: [1, 3] },
]
const people = ['Maya Chen', 'Jordan Ellis', 'Samira Patel', 'Alex Rivera', 'Noah Brooks']
const seeded: [string, string, Stage, Priority, number, Check, string?][] = [
  ['PLAT-142', 'Resolve intermittent settlement retry failures', 'Blocked', 'Critical', 0, 'Failed'],
  ['RISK-87', 'Add policy validation to exposure limits', 'In review', 'High', 2, 'Passed', 'Copilot'],
  ['WEB-231', 'Improve account recovery error states', 'In progress', 'Medium', 1, 'Running'],
  ['INFRA-64', 'Rotate staging deployment credentials', 'Blocked', 'High', 3, 'Unavailable', 'Codex'],
  ['PLAT-138', 'Add idempotency keys for transfer requests', 'Changes requested', 'High', 0, 'Passed'],
  ['WEB-228', 'Expose account permissions on team settings', 'Deployed', 'Medium', 1, 'Passed'],
  ['RISK-82', 'Instrument evaluation latency by policy', 'Merged', 'Medium', 2, 'Passed', 'Codex'],
  ['INFRA-61', 'Pin base images in the release pipeline', 'In review', 'Low', 3, 'Failed'],
  ['PLAT-146', 'Document reconciliation service ownership', 'Backlog', 'Low', 0, 'Unavailable'],
  ['WEB-237', 'Add pagination to the audit export history', 'Backlog', 'Medium', 1, 'Unavailable'],
  ['RISK-91', 'Add exception workflow for amended limits', 'In progress', 'High', 2, 'Running', 'Copilot'],
  ['INFRA-69', 'Publish recovery objectives for shared services', 'Backlog', 'Medium', 3, 'Unavailable'],
  ['PLAT-149', 'Capture transfer reversal reason codes', 'Backlog', 'Medium', 0, 'Unavailable'],
  ['WEB-239', 'Improve navigation focus order', 'In progress', 'Low', 1, 'Running'],
  ['RISK-94', 'Review retention controls for decision logs', 'Backlog', 'High', 2, 'Unavailable'],
]
const shipped = ['Validate settlement event ordering', 'Add service ownership metadata', 'Update dependency audit policy', 'Improve support for delegated access', 'Record runtime health probes', 'Consolidate query telemetry', 'Add release rollback evidence', 'Simplify account verification forms', 'Cache eligibility rules', 'Report inactive access grants', 'Add load-test reporting', 'Validate retry budget limits', 'Update error response contracts', 'Improve transaction summaries', 'Record policy version on evaluation', 'Add preflight checks', 'Update queued export states', 'Normalize reconciliation timestamps']
const labels = ['Reliability', 'Customer experience', 'Governance', 'Infrastructure']

const items: Work[] = seeded.flatMap(([id, title, stage, priority, index, check, agent], i) => {
  const repo = repositories[index].name
  const owner = people[i % people.length]
  const updated = ago(.04 + i * .23)
  const created = ago(5 + i * .7)
  const linked = stage !== 'Backlog' && stage !== 'In progress'
  const evidence = [{ title: stage === 'Blocked' ? 'Escalation recorded' : 'Work status updated', at: updated, detail: stage === 'Blocked' ? 'Owner requires engineering support before work can proceed.' : `Recorded in ${repo} as ${stage.toLowerCase()}.` }]
  const description = id === 'PLAT-142'
    ? 'Intermittent retries are blocking settlement verification.\n\n## Verification\n\n- [ ] Reproduce the retry against the **staging** service.\n- [ ] Confirm that replaying the request preserves the `settlement_id`.\n\nRecord the outcome before closing the issue.'
    : `${title}. Coordinate verification with the ${repo} maintainers and record the outcome before closing this work item.`
  const teammateLabels: Record<string, string[]> = { 'PLAT-142': ['agent-owner:demo-guide'], 'RISK-87': ['agent-owner:demo-review'], 'INFRA-64': ['agent-owner:demo-guide', 'agent-owner:demo-review'] };
  const issue: Work = { id, title, repo, kind: 'issue', stage, priority, owner, author: owner, check, labels: [labels[index], ...(teammateLabels[id] ?? [])], created, updated, linked: linked ? `#${318 - i}` : undefined, description, evidence, attribution: agent && `Explicit demo agent assignment · ${agent}`, handoff: agent && (stage === 'Blocked' ? 'Escalated to infrastructure owner' : 'Maintainer review checkpoint'), approved: agent ? stage === 'Merged' : undefined }
  if (!linked) return [issue]
  const isMerged = stage === 'Merged' || stage === 'Deployed'
  const workflow: Work['workflow'] = id === 'RISK-87' ? { label: 'status:qa-in-progress', source: 'label', reviewer: 'Samira Patel', detail: 'Fictional QA review in progress.' } : undefined
  return [issue, { ...issue, id: `#${318 - i}`, kind: 'pull', stage: workflow ? 'QA in progress' : stage, workflow, linked: id, author: agent ? `${agent} [bot]` : owner, merged: isMerged ? updated : undefined, reviewed: check === 'Passed' ? ago(2.5) : undefined, started: ago(4), evidence: [...evidence, { title: `CI · ${check}`, at: updated, detail: 'Synthetic check-suite observation.' }, ...(check === 'Passed' ? [{ title: 'Human review recorded', at: ago(2.5), detail: stage === 'Changes requested' ? 'Reviewer requested changes.' : 'Maintainer reviewed the changes.' }] : []), ...(stage === 'Deployed' ? [{ title: 'Production deployment succeeded', at: updated, detail: 'Synthetic deployment status for the merged revision.' }] : [])] }]
})
shipped.forEach((title, index) => {
  const merged = ago(1 + (index * 1.57) % 28)
  const repo = repositories[index % repositories.length].name
  const owner = people[index % people.length]
  items.push({ id: `#${293 - index}`, title, repo, kind: 'pull', stage: index % 3 === 0 ? 'Merged' : 'Deployed', priority: 'Medium', author: index % 4 === 0 ? 'Codex [bot]' : owner, owner, labels: [labels[index % labels.length]], check: 'Passed', created: new Date(Date.parse(merged) - 4 * day).toISOString(), started: new Date(Date.parse(merged) - 2 * day).toISOString(), reviewed: new Date(Date.parse(merged) - 2.7 * day).toISOString(), updated: merged, merged, description: `Completed delivery work in ${repo}.`, evidence: [{ title: index % 3 === 0 ? 'Pull request merged' : 'Production deployment succeeded', at: merged, detail: title }], attribution: index % 4 === 0 ? 'Explicit demo bot author · Codex' : undefined, approved: index % 4 === 0 ? true : undefined })
})
export const demo: Snapshot = {
  items, repositories, asOf, warnings: [],
  activity: items.flatMap(item => item.evidence.map(entry => ({ ...entry, repo: item.repo, detail: `${item.id} · ${item.repo} · ${entry.detail}` }))).sort((a, b) => b.at.localeCompare(a.at)),
}
