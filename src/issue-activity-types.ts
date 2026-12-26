export interface IssueActivityEntry {
  id: string
  kind: 'comment' | 'event'
  author: string | null
  at: string
  text: string
  url?: string
  truncated?: boolean
}

export interface IssueActivityPage {
  entries: IssueActivityEntry[]
  nextPage: number | null
  limited: boolean
  fetchedAt: string
  activityScope?: string
}

export const verifiedTimelineUnavailable = 'verified-timeline-unavailable'

export type IssueActivityLoader = (page: number, signal: AbortSignal) => Promise<IssueActivityPage>
