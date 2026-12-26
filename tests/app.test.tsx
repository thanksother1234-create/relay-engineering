import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../src/app'
import { useIdentity, WorkspaceRequestError } from '../src/identity'

vi.mock('../src/identity', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/identity')>()
  return { ...actual, useIdentity: vi.fn(), Account: () => null }
})

const request = vi.fn()
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function renderWorkspace(path: string, ready = true) {
  vi.mocked(useIdentity).mockReturnValue({ configured: true, ready, user: ready ? 'test-user' : null, request })
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></QueryClientProvider>)
}

const repository = { name: 'reference-team/relay', description: 'Verified delivery repository', language: 'TypeScript' }
const asOf = '2026-12-25T15:00:00.000Z'

it('opens a signed-in backlog directly from GitHub data', async () => {
  request.mockResolvedValue({
    snapshot: {
      repositories: [repository], asOf, activity: [], warnings: [],
      items: [{
        id: '#17', title: 'Validate live delivery evidence', repo: repository.name, kind: 'issue',
        stage: 'Backlog', priority: 'Medium', author: 'octo', owner: 'octo', labels: [],
        check: 'Unavailable', created: asOf, updated: asOf, description: 'Live record', evidence: [],
      }],
    },
    overrides: {}, needsSync: false,
  })
  renderWorkspace('/backlog?repo=platform-api')
  expect(await screen.findByRole('button', { name: /Validate live delivery evidence/ })).toBeVisible()
  expect(screen.getByRole('combobox', { name: /^Repository$/ })).toHaveValue('')
  expect(request).toHaveBeenCalledWith()
  expect(screen.queryByText('Northstar Engineering')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Take guided tour' })).not.toBeInTheDocument()
})

it('offers GitHub connection from the signed-in home when authorization is unavailable', async () => {
  request.mockRejectedValue(new WorkspaceRequestError(401, 'Reconnect GitHub'))
  renderWorkspace('/')
  expect(await screen.findByRole('link', { name: 'GitHub integration' })).toHaveAttribute('href', '/integrations')
  expect(screen.queryByText('Northstar Engineering')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Explore the demo' })).not.toBeInTheDocument()
})

it('uses the same authorized repositories for the filter and repository health', async () => {
  const secondRepository = { ...repository, name: 'reference-team/platform' }
  request.mockResolvedValue({
    snapshot: { repositories: [repository, secondRepository], items: [], activity: [], warnings: [], asOf },
    overrides: {}, needsSync: false,
  })
  renderWorkspace('/workspace')
  const health = await screen.findByRole('region', { name: 'Repository health' })
  const selector = screen.getByRole('combobox', { name: /^Repository$/ })
  expect(within(selector).getAllByRole('option').map(option => option.textContent)).toEqual(['All repositories', repository.name, secondRepository.name])
  expect(within(health).getAllByRole('button')).toHaveLength(2)
  expect(within(health).getByText(repository.name)).toBeVisible()
  expect(within(health).getByText(secondRepository.name)).toBeVisible()
  fireEvent.change(selector, { target: { value: secondRepository.name } })
  expect(within(health).getAllByRole('button')).toHaveLength(1)
  expect(within(health).getByRole('button')).toHaveTextContent(secondRepository.name)
})

it('waits for the session before rendering the signed-in entry route', () => {
  renderWorkspace('/board', false)
  expect(screen.getByRole('status')).toHaveTextContent('Loading workspace')
  expect(screen.queryByRole('heading', { name: 'Delivery board' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('keeps authorized repositories and empty product groups available in the signed-in header', async () => {
  const repositories = Array.from({ length: 10 }, (_, index) => ({ ...repository, id: index + 1, name: `reference-team/project-${index}` }))
  request.mockResolvedValue({
    snapshot: { repositories, items: [], activity: [], warnings: [], asOf },
    products: [{ id: 'empty', name: 'Empty product', archived: false, repositoryIds: [] }],
    overrides: {}, needsSync: false,
  })
  renderWorkspace('/workspace?product=empty&repo=reference-team%2Fproject-1')
  expect(await screen.findByRole('heading', { name: 'No repositories in this view' })).toBeVisible()
  const header = within(screen.getByRole('banner'))
  const product = header.getByRole('combobox', { name: 'Product' })
  const repo = header.getByRole('combobox', { name: 'Repository' })
  expect(product).toHaveValue('empty')
  expect(repo).toHaveValue('')
  fireEvent.change(product, { target: { value: '' } })
  expect(within(repo).getAllByRole('option')).toHaveLength(11)
  expect(screen.queryByText('Northstar Engineering')).not.toBeInTheDocument()
})

function prepareIssueDialog() {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', '') } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open') } },
  })
}

it('shows cached activity only under verified scope and hides it when access cannot be established', async () => {
  await import('../src/issue-activity')
  prepareIssueDialog()
  const item = {
    id: '#17', title: 'Review authorized work', repo: repository.name, kind: 'issue',
    stage: 'Backlog', priority: 'Medium', author: 'maintainer', owner: 'maintainer', labels: ['agent-owner:dot'],
    check: 'Unavailable', created: asOf, updated: asOf, description: '## Requirements',
    url: 'https://github.com/reference-team/relay/issues/17', evidence: [],
  }
  const scope = 'a'.repeat(43)
  let failure: Error | null = null
  request.mockImplementation(async body => {
    if (!body) return {
      snapshot: { repositories: [{ ...repository, id: 25 }], items: [item], activity: [], warnings: [], asOf },
      overrides: {}, needsSync: false,
    }
    if (failure) throw failure
    return {
      fetchedAt: asOf, limited: false, nextPage: 2, activityScope: scope,
      entries: [{ id: 'comment:1', kind: 'comment', author: 'reviewer', at: asOf, text: '**Verified evidence**\n\n![Attachment](https://example.invalid/a.png) [Unsafe](javascript:alert%281%29)', url: item.url + '#issuecomment-1' }],
    }
  })
  renderWorkspace('/backlog?' + new URLSearchParams({ repo: repository.name, issue: `${repository.name}:issue:#17` }))
  const activity = await screen.findByRole('region', { name: 'Issue conversation and timeline' })
  expect(await within(activity).findByText('Verified evidence', { selector: 'strong' })).toBeVisible()
  expect(within(activity).getByRole('link', { name: 'View comment on GitHub' })).toHaveAttribute('href', item.url + '#issuecomment-1')
  expect(within(activity).queryByRole('img')).not.toBeInTheDocument()
  expect(within(activity).queryByRole('link', { name: 'Unsafe' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith({ action: 'issue-activity', repositoryId: 25, issue: 17, page: 1 }, expect.any(AbortSignal))

  failure = new WorkspaceRequestError(502, 'GitHub timeline unavailable', scope)
  fireEvent.click(within(activity).getByRole('button', { name: 'Load more activity' }))
  expect(await within(activity).findByText(/Showing previously loaded activity/)).toBeVisible()
  expect(within(activity).getByText('Verified evidence')).toBeVisible()
  failure = new WorkspaceRequestError(502, 'GitHub access could not be verified')
  fireEvent.click(within(activity).getByRole('button', { name: 'Retry loading more' }))
  expect(await within(activity).findByText(/GitHub activity could not be verified/)).toBeVisible()
  expect(within(activity).queryByText('Verified evidence')).not.toBeInTheDocument()
  expect(within(activity).queryByRole('link', { name: 'View comment on GitHub' })).not.toBeInTheDocument()
  expect(within(activity).queryByRole('button', { name: 'Retry loading more' })).not.toBeInTheDocument()

  failure = null
  fireEvent.click(within(activity).getByRole('button', { name: 'Refresh activity' }))
  expect(await within(activity).findByText('Verified evidence')).toBeVisible()
  failure = new WorkspaceRequestError(502, 'GitHub timeline unavailable', 'b'.repeat(43))
  fireEvent.click(within(activity).getByRole('button', { name: 'Load more activity' }))
  expect(await within(activity).findByText(/GitHub activity could not be verified/)).toBeVisible()
  expect(within(activity).queryByText('Verified evidence')).not.toBeInTheDocument()

  failure = null
  fireEvent.click(within(activity).getByRole('button', { name: 'Refresh activity' }))
  expect(await within(activity).findByText('Verified evidence')).toBeVisible()
  failure = new WorkspaceRequestError(404, 'Issue unavailable')
  fireEvent.click(within(activity).getByRole('button', { name: 'Load more activity' }))
  expect(await within(activity).findByText(/Issue activity is no longer available/)).toBeVisible()
  expect(within(activity).queryByText('Verified evidence')).not.toBeInTheDocument()
})

it('does not request activity for a work item outside the current product scope', async () => {
  prepareIssueDialog()
  request.mockResolvedValue({
    snapshot: {
      repositories: [{ ...repository, id: 25 }, { ...repository, name: 'reference-team/other', id: 26 }],
      items: [{
        id: '#17', title: 'Authorized in a different product', repo: repository.name, kind: 'issue',
        stage: 'Backlog', priority: 'Medium', author: 'maintainer', owner: 'maintainer', labels: [],
        check: 'Unavailable', created: asOf, updated: asOf, description: 'Separate product', evidence: [],
      }],
      activity: [], warnings: [], asOf,
    },
    products: [{ id: 'other', name: 'Other product', archived: false, repositoryIds: [26] }],
    overrides: {}, needsSync: false,
  })
  renderWorkspace('/backlog?' + new URLSearchParams({ product: 'other', issue: `${repository.name}:issue:#17` }))
  expect(await screen.findByRole('dialog', { name: 'Issue unavailable' })).toBeVisible()
  expect(screen.queryByText('Authorized in a different product')).not.toBeInTheDocument()
  expect(request.mock.calls).toEqual([[]])
})
