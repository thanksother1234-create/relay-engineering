import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ExternalLink, MessageSquare, CircleDot } from 'lucide-react'
import { WorkspaceRequestError } from './identity'
import type { IssueActivityLoader } from './issue-activity-types'
import { MarkdownContent } from './markdown'

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

export function IssueActivity({ repository, repositoryId, issueKey, user, demo, load }: {
  repository: string; repositoryId?: number; issueKey: string; user: string | null; demo: boolean; load?: IssueActivityLoader
}) {
  const [refresh, setRefresh] = useState(0)
  const queryKey = ['issue-activity', demo ? 'demo' : 'workspace', user, repositoryId, issueKey, refresh]
  const query = useInfiniteQuery({
    queryKey, initialPageParam: 1, enabled: Boolean(load),
    queryFn: ({ pageParam, signal }) => load!(pageParam, signal),
    getNextPageParam: last => last.nextPage ?? undefined,
    gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const error = query.error instanceof WorkspaceRequestError ? query.error : undefined
  const status = error?.status
  const denied = status === 401 || status === 403 || status === 404 || status === 409
  const cached = query.data?.pages ?? []
  const activityScope = cached.at(-1)?.activityScope
  const verifiedStale = Boolean(activityScope && !denied && error?.staleActivityScope === activityScope)
  const canContinue = !query.isError || verifiedStale
  const pages = !query.isFetching && canContinue
    ? cached.filter(page => demo || (activityScope && page.activityScope === activityScope))
    : []
  const entries = [...new Map(pages.flatMap(page => page.entries.map(entry => [entry.id, entry] as const))).values()]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const lastPage = pages.at(-1)

  return <section className="issue-activity" aria-label="Issue conversation and timeline">
    <div className="issue-activity-heading"><h3>Conversation &amp; timeline</h3>
      {load && !demo && !denied && <button type="button" className="button" disabled={query.isFetching} onClick={() => setRefresh(value => value + 1)}>Refresh activity</button>}
    </div>
    {demo && <p className="muted">Fictional issue activity</p>}
    {!load && <p className="muted">Issue activity is unavailable for this snapshot.</p>}
    {load && query.isFetching && <p className="muted" role="status">{query.isPending ? 'Loading issue activity…' : 'Checking workspace access for more activity…'}</p>}
    {!query.isFetching && denied && <p role="alert">Issue activity is no longer available. Check your GitHub connection and repository access.</p>}
    {!query.isFetching && query.isError && !denied && <p role="alert">
      {lastPage ? 'Showing previously loaded activity. GitHub did not return the requested update.' : 'GitHub activity could not be verified or loaded. Refresh to try again.'}
      {status === 429 && ' GitHub rate limit reached. Retry after it resets.'}
    </p>}
    {lastPage && !demo && <p className="muted">Latest page read from GitHub <time dateTime={lastPage.fetchedAt}>{dateTime.format(Date.parse(lastPage.fetchedAt))} UTC</time></p>}
    {lastPage && !entries.length && <p className="muted">{query.hasNextPage ? 'No displayable activity in the loaded pages.' : 'No comments or timeline events observed.'}</p>}
    {entries.length > 0 && <ol className="issue-activity-list">{entries.map(entry => <li key={entry.id}>
      <div className="issue-activity-meta">
        {entry.kind === 'comment' ? <MessageSquare size={14} aria-hidden="true" /> : <CircleDot size={14} aria-hidden="true" />}
        <span>{entry.kind === 'comment' ? 'Comment' : 'Event'}</span><strong>{entry.author || 'Unknown GitHub actor'}</strong>
        <time dateTime={entry.at}>{dateTime.format(Date.parse(entry.at))} UTC</time>
      </div>
      {entry.kind === 'comment'
        ? <MarkdownContent text={entry.text || 'No comment text.'} repository={repository} source={entry.url} />
        : <p>{entry.text}</p>}
      {entry.truncated && <p className="muted">Open the source to read the full comment.</p>}
      {entry.url && <a href={entry.url} target="_blank" rel="noopener noreferrer">{entry.kind === 'comment' ? 'View comment on GitHub' : 'View issue timeline on GitHub'} <ExternalLink size={12} aria-hidden="true" /></a>}
    </li>)}</ol>}
    {canContinue && query.hasNextPage && <button type="button" className="button" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>
      {query.isFetchingNextPage ? 'Loading more activity…' : query.isFetchNextPageError ? 'Retry loading more' : 'Load more activity'}
    </button>}
    {lastPage?.limited && <p className="muted">Relay reached its page limit. Open the issue on GitHub for more activity.</p>}
  </section>
}
