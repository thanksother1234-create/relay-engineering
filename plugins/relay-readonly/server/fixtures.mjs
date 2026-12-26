const observedAt = '2026-12-10T16:00:00.000Z'
const fixtureUrl = 'https://example.invalid/relay-fixtures'

const products = [
  { id: 'service-operations', name: 'Service Operations', archived: false, repositoryIds: [11, 12] },
  { id: 'shared-tooling', name: 'Shared Tooling', archived: false, repositoryIds: [12, 13] },
  { id: 'retired-service', name: 'Retired Service', archived: true, repositoryIds: [14] },
  { id: 'other-workspace', name: 'Other workspace product', archived: false, repositoryIds: [21] },
]
const repositories = [
  { id: 11, name: 'example/service-api', synchronizedAt: observedAt },
  { id: 12, name: 'example/shared-build', synchronizedAt: observedAt },
  { id: 13, name: 'example/recovery', synchronizedAt: null },
  { id: 14, name: 'example/service-notes', synchronizedAt: observedAt },
  { id: 21, name: 'other/hidden-repository', synchronizedAt: observedAt },
]
const items = [
  { id: '#6', repositoryId: 11, title: 'Add a settlement retry checklist', kind: 'pull', state: 'open', stage: 'In review', priority: 'High', check: 'Passed', updated: observedAt, attribution: 'Explicit repository label · agent:codex', evidence: [{ title: 'Check · success', detail: 'Fictional CI observation', at: observedAt, url: `${fixtureUrl}/service-api/pull/6/checks` }] },
  { id: '#3', repositoryId: 11, title: 'Document runbook ownership', kind: 'issue', state: 'open', stage: 'Backlog', priority: 'Low', check: 'Unavailable', updated: '2026-12-09T16:00:00.000Z', evidence: [] },
  { id: '#8', repositoryId: 12, title: 'Record the build manifest', kind: 'pull', state: 'closed', stage: 'Merged', priority: 'Medium', check: 'Unavailable', merged: '2026-12-08T16:00:00.000Z', updated: '2026-12-08T17:00:00.000Z', attribution: 'Explicit repository label · agent:dot', evidence: [{ title: 'Merge revision', detail: 'Fictional merge observation', at: '2026-12-08T16:00:00.000Z', url: `${fixtureUrl}/shared-build/pull/8` }] },
  { id: '#1', repositoryId: 14, title: 'Review unsupported release notes', kind: 'issue', state: 'open', stage: 'Backlog', priority: 'Low', check: 'Unavailable', updated: '2026-12-07T16:00:00.000Z', evidence: [] },
  { id: '#1', repositoryId: 21, title: 'Record from another fictional user', kind: 'pull', state: 'open', stage: 'In review', priority: 'High', check: 'Passed', updated: observedAt, evidence: [] },
]

const owners = new Map([
  ['demo-reader', { products: new Set(['service-operations', 'shared-tooling', 'retired-service']), repositoryIds: [11, 12, 13, 14] }],
  ['other-reader', { products: new Set(['other-workspace']), repositoryIds: [21] }],
])

// The installed stdio process fixes the demo principal in its own entry point.
// A future hosted adapter must supply the verified principal and recheck access before returning a view.
export function fixtureReader({ principal, authorizedIds = (_actor, selected) => selected }) {
  return async function readWorkspace() {
    const actor = await principal()
    const owner = owners.get(actor)
    if (!owner) return null
    const live = new Set(await authorizedIds(actor, owner.repositoryIds))
    const selected = new Set(owner.repositoryIds.filter(id => live.has(id)))
    return {
      mode: 'fictional-demo',
      products: products.filter(product => owner.products.has(product.id)).map(product => ({ ...product, repositoryIds: product.repositoryIds.filter(id => selected.has(id)) })),
      repositories: repositories.filter(repository => selected.has(repository.id)),
      items: items.filter(item => selected.has(item.repositoryId)).map(item => ({
        ...item,
        url: `${fixtureUrl}/${repositories.find(repo => repo.id === item.repositoryId).name.split('/').at(-1)}/${item.kind}/${item.id.slice(1)}`,
      })),
    }
  }
}
