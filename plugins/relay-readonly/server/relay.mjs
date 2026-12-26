import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod/v4'

const scope = {
  productId: z.string().trim().min(1).max(80).optional().describe('A product ID from relay_list_scope, or unassigned'),
  repositoryId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
}
const pageFields = { offset: z.number().int().min(0).max(1_000_000).default(0), limit: z.number().int().min(1).max(50).default(20) }
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

function failure(message) {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

function result(data) {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
}

function view(workspace, input) {
  const products = workspace.products.filter(product => !product.archived)
  const product = products.find(product => product.id === input.productId)
  if (input.productId && input.productId !== 'unassigned' && !product) return undefined
  const assigned = new Set(products.flatMap(entry => entry.repositoryIds))
  const members = new Set(product?.repositoryIds)
  let repositories = [...new Map(workspace.repositories.map(repo => [repo.id, repo])).values()]
  if (product) repositories = repositories.filter(repo => members.has(repo.id))
  if (input.productId === 'unassigned') repositories = repositories.filter(repo => !assigned.has(repo.id))
  if (input.repositoryId !== undefined) {
    repositories = repositories.filter(repo => repo.id === input.repositoryId)
    if (!repositories.length) return undefined
  }
  const observed = repositories.filter(repo => repo.synchronizedAt)
  const observedIds = new Set(observed.map(repo => repo.id))
  const asOf = observed.map(repo => repo.synchronizedAt).sort()[0] ?? null
  const items = workspace.items.filter(item => observedIds.has(item.repositoryId))
  items.sort((a, b) => b.updated.localeCompare(a.updated) || a.repositoryId - b.repositoryId || a.id.localeCompare(b.id))
  return { products, repositories, items, meta: {
    mode: workspace.mode, asOf, coverage: { selected: repositories.length, observed: observed.length, awaitingSnapshot: repositories.length - observed.length },
  } }
}

function safeLink(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && ['github.com', 'example.invalid'].includes(url.hostname) && !url.username && !url.password) return url.href
  } catch { /* An unavailable or malformed source has no link. */ }
  return null
}

function row(item) {
  return {
    id: item.id, repositoryId: item.repositoryId, title: item.title, kind: item.kind, state: item.state ?? null,
    stage: item.stage, priority: item.priority, updated: item.updated, source: safeLink(item.url),
  }
}

function page(items, { offset, limit }) {
  return { items: items.slice(offset, offset + limit), nextOffset: offset + limit < items.length ? offset + limit : null, total: items.length }
}

export function createRelayServer(readWorkspace) {
  const server = new McpServer({ name: 'relay-readonly', version: '0.1.0' })
  const register = (name, description, schema, handler) => {
    server.registerTool(name, { description, inputSchema: schema, annotations }, async input => {
      let workspace
      try { workspace = await readWorkspace() } catch { return failure('Relay could not verify workspace access. Try again.') }
      if (!workspace) return failure('Authentication is required for this Relay workspace.')
      const current = view(workspace, input)
      if (!current) return failure('The requested Relay scope is unavailable.')
      return handler(current, input)
    })
  }

  register('relay_list_scope', 'List accessible repositories and active products in the current Relay workspace. The local package uses fictional data.', z.strictObject({}), current => result({
    ...current.meta,
    repositories: current.repositories,
    products: current.products.map(product => ({ id: product.id, name: product.name, repositoryIds: product.repositoryIds })),
  }))

  register('relay_product_summary', 'Summarize observed delivery for a product or repository with explicit snapshot coverage. Counts describe the returned snapshot.', z.strictObject(scope), current => {
    const { items, meta } = current
    const metrics = meta.coverage.observed ? {
      observedWorkItems: items.length,
      observedOpenIssues: items.filter(item => item.kind === 'issue' && item.state === 'open').length,
      observedOpenPullRequests: items.filter(item => item.kind === 'pull' && item.state === 'open').length,
      observedMerges: items.filter(item => item.kind === 'pull' && item.merged).length,
      observedProductionDeployments: items.filter(item => item.kind === 'pull' && item.stage === 'Deployed').length,
    } : null
    return result({ ...meta, metrics, uncertainty: 'Counts reflect synchronized observations. Missing evidence cannot establish that a review, merge, or deployment did not occur.' })
  })

  register('relay_list_work', 'Search accessible work by product, repository, text, kind, source state, and priority. Results are paginated.', z.strictObject({
    ...scope, ...pageFields, query: z.string().trim().max(120).default(''), kind: z.enum(['issue', 'pull']).optional(),
    state: z.enum(['open', 'closed']).optional(), priority: z.enum(['Critical', 'High', 'Medium', 'Low', 'Unspecified']).optional(),
  }), (current, input) => {
    const q = input.query.toLowerCase()
    const matches = current.items.filter(item => (!input.kind || item.kind === input.kind)
      && (!input.state || item.state === input.state) && (!input.priority || item.priority === input.priority)
      && `${item.id} ${item.title}`.toLowerCase().includes(q))
    return result({ ...current.meta, ...page(matches.map(row), input) })
  })

  register('relay_get_pr_evidence', 'Read one accessible pull request and its observed CI, review and delivery evidence. Does not infer release readiness.', z.strictObject({
    ...scope, repositoryId: scope.repositoryId.unwrap(), number: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  }), (current, input) => {
    const pull = current.items.find(item => item.kind === 'pull' && item.id === `#${input.number}`)
    if (!pull) return failure('The requested pull request is unavailable in this scope.')
    return result({ ...current.meta, pull: row(pull), ci: pull.check === 'Unavailable' ? null : pull.check,
      merge: pull.merged ?? null, productionDeploymentObserved: pull.stage === 'Deployed' ? true : null,
      evidence: pull.evidence.map(entry => ({ title: entry.title, detail: entry.detail, at: entry.at, source: safeLink(entry.url) })),
      releaseReadiness: 'unknown', uncertainty: 'CI is separate from independent QA and the release approval decision.',
    })
  })

  register('relay_agent_activity', 'List paginated work with recorded agent attribution and its source. Unattributed work stays unknown.', z.strictObject({ ...scope, ...pageFields }), (current, input) => {
    const attributed = current.items.filter(item => item.attribution).map(item => ({ ...row(item), attribution: item.attribution }))
    return result({ ...current.meta, ...page(attributed, input), uncertainty: 'An observed label is repository evidence and does not independently prove who authored a commit.' })
  })

  return server
}
