import Dashboard from './dashboard'
import { demo, demoProducts } from './demo'
import type { Work } from './domain'
import type { IssueActivityPage } from './issue-activity-types'

function issueActivity(work: Work, page: number): IssueActivityPage {
  const settlement = work.id === 'PLAT-142' && work.repo === 'platform-api'
  const entries: IssueActivityPage['entries'] = !settlement ? [] : page === 1 ? [
    { id: 'demo-event-1', kind: 'event', author: 'Maya Chen', at: '2026-12-22T10:00:00Z', text: 'Labeled · Reliability' },
    { id: 'demo-comment-1', kind: 'comment', author: 'Jordan Ellis', at: '2026-12-22T10:30:00Z', text: 'The **staging retry** reproduced twice. I recorded the three response IDs in the fixture run.' },
  ] : [
    { id: 'demo-comment-2', kind: 'comment', author: 'Maya Chen', at: '2026-12-23T11:00:00Z', text: 'The replay preserved the settlement ID. The follow-up is tracked in the linked pull request.' },
  ]
  return { entries, nextPage: settlement && page === 1 ? 2 : null, limited: false, fetchedAt: demo.asOf }
}

export default function DemoWorkspace() {
  return <Dashboard demoSnapshot={demo} demoProducts={demoProducts} demoIssueActivity={issueActivity} />
}
