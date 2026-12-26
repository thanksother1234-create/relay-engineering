import type { IssueActivityEntry } from '../src/issue-activity-types.js'
import { HttpError } from './security.js'

export const issueActivityPageLimit = 20
const commentLimit = 16_000

export class VerifiedTimelineUnavailable extends HttpError {
  constructor(status: 429 | 502, readonly activityScope: string) {
    super(status, status === 429 ? 'GitHub rate limit reached. Retry after it resets.' : 'GitHub activity could not be loaded. Try again.')
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function boundedText(value: unknown, limit: number) {
  return typeof value === 'string' ? value.slice(0, limit) : undefined
}

export function parseIssueTimeline(data: unknown[], issueUrl: string, page: number): IssueActivityEntry[] {
  return data.flatMap((value, index): IssueActivityEntry[] => {
    const event = record(value)
    const type = typeof event.event === 'string' && /^[a-z_]{1,60}$/.test(event.event) ? event.event : ''
    const at = boundedText(event.created_at, 40)
    if (!type || !at || !Number.isFinite(Date.parse(at))) return []

    const id = typeof event.id === 'number' && Number.isSafeInteger(event.id) && event.id > 0 ? event.id : null
    const actor = record(type === 'commented' ? event.user : event.actor)
    const author = boundedText(actor.login, 100) || null
    if (type === 'commented') {
      if (!id || typeof event.body !== 'string') return []
      return [{
        id: `comment:${id}`, kind: 'comment', author, at,
        text: event.body.slice(0, commentLimit), url: `${issueUrl}#issuecomment-${id}`,
        truncated: event.body.length > commentLimit,
      }]
    }

    const context = boundedText(record(event.label).name, 100) || boundedText(record(event.assignee).login, 100)
    const title = type[0].toUpperCase() + type.slice(1).replaceAll('_', ' ')
    return [{
      id: `event:${id ?? boundedText(event.node_id, 100) ?? `${page}:${index}`}`, kind: 'event',
      author, at, text: context ? `${title} · ${context}` : title, url: issueUrl,
    }]
  })
}
