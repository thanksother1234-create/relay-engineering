import type { Stage, WorkflowEvidence } from '../src/domain.js'

const workflowStages = new Map<string, Stage>([
  ['status:in-progress', 'In progress'],
  ['status:pending-qa', 'Pending QA'],
  ['status:qa-in-progress', 'QA in progress'],
  ['status:pending-sign-off', 'Pending sign-off'],
  ['status:ready-for-release', 'Ready for release'],
  ['status:changes-requested', 'Changes requested'],
  ['status:qa-blocked', 'QA blocked'],
])

export interface ReviewObservation {
  id?: number
  user: { login: string; type?: string } | null
  state: string
  submitted_at?: string
  html_url?: string
  body?: string | null
  commit_id?: string
}

interface PullWorkflow {
  head?: string; base?: string; author?: string; reviews: ReviewObservation[]
  reviewer?: string; canRelease: boolean
}

const gitSha = /^[0-9a-f]{40}$/
const qaMarker = /^<!-- relay-qa head=([0-9a-f]{40}) base=([0-9a-f]{40}) -->$/gm
const signoffMarker = /^<!-- relay-signoff head=([0-9a-f]{40}) base=([0-9a-f]{40}) qa=([1-9]\d{0,15}) -->$/gm
const allowlist = (value?: string) => new Set(value?.split(',').map(login => login.trim().toLowerCase()).filter(Boolean))

function oneMarker(body: string | null | undefined, pattern: RegExp) {
  const matches = [...(body ?? '').matchAll(pattern)]
  return matches.length === 1 ? matches[0] : undefined
}

function currentApprovals(pull: PullWorkflow) {
  if (!pull.head || !pull.base || !gitSha.test(pull.head) || !gitSha.test(pull.base)) return []
  const latest = new Map<string, ReviewObservation>()
  const submitted = pull.reviews.filter(review => review.submitted_at).sort((a, b) => a.submitted_at!.localeCompare(b.submitted_at!))
  for (const review of submitted) {
    if (review.user && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) latest.set(review.user.login.toLowerCase(), review)
  }
  return [...latest.values()].filter(review => review.state === 'APPROVED' && review.commit_id === pull.head
    && review.user!.login.toLowerCase() !== pull.author?.toLowerCase() && review.html_url?.startsWith('https://github.com/')
    && Number.isSafeInteger(review.id) && review.id! > 0)
}

function proofs(pull: PullWorkflow) {
  const allowedQa = allowlist(process.env.RELAY_QA_REVIEWERS)
  const allowedSignoff = allowlist(process.env.RELAY_SIGNOFF_REVIEWERS)
  const candidates = currentApprovals(pull)
  const qa = candidates.filter(review => {
    const result = oneMarker(review.body, qaMarker)
    return allowedQa.has(review.user!.login.toLowerCase()) && result?.[1] === pull.head && result?.[2] === pull.base
  })
  for (const signoff of candidates) {
    if (!allowedSignoff.has(signoff.user!.login.toLowerCase())) continue
    const result = oneMarker(signoff.body, signoffMarker)
    if (result?.[1] !== pull.head || result?.[2] !== pull.base) continue
    const review = qa.find(entry => String(entry.id) === result?.[3] && entry.user!.login.toLowerCase() !== signoff.user!.login.toLowerCase()
      && entry.submitted_at! <= signoff.submitted_at!)
    if (review) return { qa: review, signoff }
  }
  return { qa: qa.at(-1), signoff: undefined }
}

export function workflowStage(labels: string[], fallback: Stage, pull?: PullWorkflow): { stage: Stage; workflow?: WorkflowEvidence } {
  const supplied = [...new Set(labels.filter(label => workflowStages.has(label)))]
  if (!supplied.length) return { stage: fallback }
  if (supplied.length > 1) return { stage: fallback, workflow: { source: 'conflict', detail: 'Multiple workflow labels were observed. A single label is required.' } }
  const label = supplied[0]
  const phase = workflowStages.get(label)!
  const reviewer = pull?.reviewer
  if (phase !== 'Ready for release' && phase !== 'Pending sign-off') {
    return { stage: phase, workflow: { label, source: 'label', detail: 'Workflow status reported by the GitHub label.', reviewer } }
  }
  const verified = pull && proofs(pull)
  if (phase === 'Pending sign-off' && verified?.qa) {
    return { stage: phase, workflow: { label, source: 'qa', detail: 'Independent QA approval observed for the current head and base.', reviewer: verified.qa.user!.login, url: verified.qa.html_url } }
  }
  if (phase === 'Ready for release' && verified?.signoff && pull?.canRelease) {
    return { stage: phase, workflow: { label, source: 'signoff', detail: 'Independent QA and release sign-off observed for the current head and base.', reviewer: verified.signoff.user!.login, url: verified.signoff.html_url, qaUrl: verified.qa?.html_url } }
  }
  const detail = phase === 'Pending sign-off'
    ? 'Current independent QA approval is unverified.'
    : verified?.signoff ? 'Current CI or review requirements still need evidence.' : 'Current independent QA and release sign-off are unverified.'
  return { stage: phase === 'Pending sign-off' ? phase : fallback, workflow: { label, source: 'unverified', detail, reviewer } }
}
