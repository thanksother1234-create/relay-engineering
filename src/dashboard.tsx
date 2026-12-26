import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bell, Bot, Boxes, CalendarDays, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, CircleAlert, CircleDot, Clock3, Columns3, ExternalLink, FolderGit2, GitMerge, GitPullRequest, GitFork as Github, LayoutDashboard, List, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plug, Search, Settings, ShieldCheck, Sun, X, Zap } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { attention, elapsed, inQaQueue, measures, stages, terminal, throughput, type AttributionHistory, type Evidence, type Snapshot, type SyncProgress, type Work } from './domain'
import { Account, ConnectedWorkspace, useIdentity, WorkspaceRequestError } from './identity'
import type { IssueActivityLoader, IssueActivityPage } from './issue-activity-types'
import { repositoriesInProduct, scopedSnapshot, unassignedScope, type Product, type ProductCommand } from './product-scope'
import { ProductManagement } from './products'
import { AssignedTeammate, resolveTeammate, TeammateFilter, TeammateRegistry, TeamRoster, useTeammates } from './teammates'

const MarkdownRenderer = lazy(() => import('./markdown').then(module => ({ default: module.MarkdownContent })))
const IssueActivity = lazy(() => import('./issue-activity').then(module => ({ default: module.IssueActivity })))

function MarkdownContent(props: ComponentProps<typeof MarkdownRenderer>) {
  return <Suspense fallback={<p className="muted" role="status">Loading description…</p>}>
    <MarkdownRenderer {...props} />
  </Suspense>
}

const primary = [
  ['/', 'Overview', LayoutDashboard],
  ['/products', 'Products', Boxes],
  ['/repositories', 'Projects & repositories', FolderGit2],
  ['/backlog', 'Backlog', List],
  ['/board', 'Delivery board', Columns3],
  ['/pulls', 'Pull requests', GitPullRequest],
] as const
const operations = [
  ['/agents', 'Teammate activity', Bot],
  ['/quality', 'Quality & governance', ShieldCheck],
  ['/analytics', 'Analytics', ChartNoAxesCombined],
  ['/activity', 'Activity & deployments', Clock3],
] as const
const admin = [['/integrations', 'Integrations', Plug], ['/settings', 'Settings', Settings]] as const
const routes = [...primary, ...operations, ...admin]
const duration = (value: number | null) => value === null ? '—' : value < 1 ? `${Math.round(value * 24)}h` : `${value.toFixed(1)}d`
const date = (value: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(value))
const timestamp = (value: string) => `${date(value)}, ${value.slice(11, 16)} UTC`
const initials = (name: string) => name.split(' ').slice(0, 2).map(word => word[0]).join('').toUpperCase()
const tone = (label: string) => ({ Critical: 'red', High: 'orange', Medium: 'blue', Low: 'gray', Passed: 'green', Failed: 'red', Running: 'blue', 'On track': 'green', 'At risk': 'orange', Blocked: 'red', Deployed: 'green', Merged: 'purple', 'In review': 'purple', 'In progress': 'blue', 'Changes requested': 'orange', 'Pending QA': 'purple', 'QA in progress': 'blue', 'QA blocked': 'red', 'Pending sign-off': 'orange', 'Ready for release': 'green' })[label] || 'gray'

export function Badge({ children }: { children: string }) {
  return <span className={`badge ${tone(children)}`}><i />{children}</span>
}
function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="empty"><CircleDot size={23} /><strong>{title}</strong><p>{detail}</p></div>
}
function IconButton({ label, children, onClick }: { label: string; children: ReactNode; onClick: () => void }) {
  return <button type="button" className="icon-button" title={label} aria-label={label} onClick={onClick}>{children}</button>
}
function Modal({ title, close, children, drawer = false }: { title: string; close: () => void; children: ReactNode; drawer?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); dialog?.querySelector<HTMLElement>('[data-dialog-autofocus]')?.focus(); return () => dialog?.close() }, [])
  const dismiss = () => {
    ref.current?.close()
    close()
  }
  return <dialog ref={ref} className={drawer ? 'drawer' : 'modal'} aria-label={title} onCancel={event => { event.preventDefault(); dismiss() }} onClick={event => { if (event.target === event.currentTarget) dismiss() }}>
    <div className="dialog-body"><div className="panel-head"><h2>{title}</h2><IconButton label="Close dialog" onClick={dismiss}><X size={18} /></IconButton></div>{children}</div>
  </dialog>
}
function Timeline({ entries }: { entries: Evidence[] }) {
  return entries.length ? <ol className="timeline">{entries.map((entry, index) => <li key={`${entry.title}-${index}`}><span className="event-icon"><CircleDot size={16} /></span><div><strong>{entry.title}</strong><p>{entry.detail}</p>{entry.url && <a href={entry.url} target="_blank" rel="noreferrer">View on GitHub <ExternalLink size={12} /></a>}</div><time dateTime={entry.at}>{timestamp(entry.at)}</time></li>)}</ol> : <Empty title="No activity available" detail="New source observations will appear here." />
}

function WorkDetails({ work, items, open, close, asOf, override, setOverride, activity }: { work: Work; items: Work[]; open: (work: Work) => void; close: () => void; asOf: string; override?: AttributionHistory[string]; setOverride: (work: Work, evidence: string) => Promise<void>; activity?: ReactNode }) {
  const related = items.filter(item => (item.id === work.linked || item.linked === work.id) && item.repo === work.repo && item.kind !== work.kind)
  const latestPull = related.filter(item => item.kind === 'pull').sort((a, b) => b.updated.localeCompare(a.updated))[0]
  const [note, setNote] = useState('')
  const [saveError, setSaveError] = useState(false)
  const [saving, setSaving] = useState(false)
  return <Modal title={`${work.id} · ${work.repo}`} close={close} drawer>
    <div className={work.kind === 'issue' ? 'detail-content issue-detail' : 'detail-content'}><div className="row"><Badge>{work.stage}</Badge><Badge>{work.priority}</Badge></div><h1>{work.title}</h1>
      <MarkdownContent text={work.description} repository={work.repo} source={work.url} />
      {work.url && <a className="button" href={work.url} target="_blank" rel="noreferrer"><Github size={16} /> View on GitHub <ExternalLink size={14} /></a>}
      <dl className="detail-grid"><div><dt>GitHub assignee</dt><dd>{work.owner}</dd></div><div><dt>GitHub author</dt><dd>{work.author}</dd></div><div><dt>Assigned teammate</dt><dd><AssignedTeammate labels={work.labels} details /></dd></div><div><dt>Updated</dt><dd>{timestamp(work.updated)}</dd></div><div><dt>Latest CI evidence</dt><dd><Badge>{latestPull?.check ?? work.check}</Badge></dd></div></dl>
      {work.kind === 'issue' && <><h3>Labels</h3>{work.labels.length ? <ul className="issue-labels">{work.labels.map(label => <li key={label}><Badge>{label}</Badge></li>)}</ul> : <p className="muted">No GitHub labels.</p>}</>}
      <h3>{work.kind === 'issue' ? 'Linked pull requests' : 'Linked work'}</h3>
      {related.length ? related.map(item => <button key={workKey(item)} className="linked button" onClick={() => open(item)}><GitPullRequest size={16} />{item.id} · {item.title}<ArrowRight size={15} /></button>) : <p className="muted">No linked work in this snapshot.</p>}
      {activity}
      <h3>Quality & governance</h3><p className="muted">{attention(work, asOf).join(' · ') || 'No attention rules triggered for this record.'}</p>
      {work.workflow && <><h3>QA and release workflow</h3>
        {work.workflow.label && <p className="muted">GitHub label · {work.workflow.label}</p>}
        <p className="muted">{work.workflow.detail}</p>
        {work.workflow.reviewer && <p className="muted">Reviewer · {work.workflow.reviewer}</p>}
        {work.workflow.qaUrl && <a className="button" href={work.workflow.qaUrl} target="_blank" rel="noreferrer">View QA review <ExternalLink size={14} /></a>}
        {work.workflow.url && <a className="button" href={work.workflow.url} target="_blank" rel="noreferrer">View {work.workflow.source === 'signoff' ? 'sign-off' : 'QA review'} <ExternalLink size={14} /></a>}
      </>}
      <h3>AI attribution</h3><p className="muted">{override?.length ? `Manual categorization · ${override.at(-1)?.note}` : work.attribution || 'Unknown · no explicit attribution evidence'}</p>
      {work.handoff && <p>Handoff · {work.handoff}</p>}{work.approved !== undefined && <p>Human approval · {work.approved ? 'Recorded' : 'Awaiting evidence'}</p>}
      <form className="row" onSubmit={async event => { event.preventDefault(); if (!note.trim()) return; setSaving(true); setSaveError(false); try { await setOverride(work, note); setNote('') } catch { setSaveError(true) } finally { setSaving(false) } }}><input aria-label="Manual attribution evidence" placeholder="Add local attribution evidence" maxLength={160} value={note} onChange={event => setNote(event.target.value)} /><button className="button" disabled={!note.trim() || saving}>{saving ? 'Saving…' : 'Save evidence'}</button></form>
      {saveError && <p role="alert" className="muted">Evidence could not be saved. Try again.</p>}
      <h3>Activity & audit</h3><Timeline entries={[...(override || []).map(event => ({ title: 'Local attribution recorded', at: event.at, detail: event.note })), ...work.evidence, ...related.filter(item => item.kind === 'pull').flatMap(item => item.evidence)]} />
    </div>
  </Modal>
}
function Table({ items, open, compact, asOf, backlog }: { items: Work[]; open: (work: Work) => void; compact: boolean; asOf: string; backlog: boolean }) {
  return items.length ? <div className={`table-wrap ${compact ? 'compact' : ''}`} role={backlog ? 'region' : undefined} aria-label={backlog ? 'Backlog results' : undefined} tabIndex={backlog ? 0 : undefined}><table aria-label={backlog ? 'Backlog work items' : undefined}><thead><tr><th scope="col">Work item</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">GitHub assignee</th><th scope="col">Assigned teammate</th><th scope="col">Repository</th><th scope="col">Labels</th><th scope="col">Linked work</th><th scope="col">CI</th><th scope="col">Updated</th></tr></thead>
    <tbody>{items.map(work => <tr key={`${work.repo}-${work.id}`}><td data-label="Work item"><button className="work-link" onClick={() => open(work)}><span className="work-key">{work.id}</span>{work.title}</button></td><td data-label="Status"><Badge>{work.stage}</Badge></td><td data-label="Priority"><Badge>{work.priority}</Badge></td><td data-label="GitHub assignee"><span className="assignee"><span className="avatar mini">{initials(work.owner)}</span>{work.owner}</span></td><td data-label="Assigned teammate"><AssignedTeammate labels={work.labels} /></td><td data-label="Repository">{work.repo}</td><td data-label="Labels">{work.labels.join(', ') || '—'}</td><td data-label="Linked work">{work.linked || '—'}</td><td data-label="CI"><Badge>{work.check}</Badge></td><td data-label="Updated"><time title={timestamp(work.updated)}>{elapsed(work.updated, asOf) < 1 ? 'Today' : date(work.updated)}</time></td></tr>)}</tbody>
  </table></div> : <Empty title="No matching work" detail="Try a different query or clear the filters." />
}
function WorkList({ items, open, asOf, backlog }: { items: Work[]; open: (work: Work) => void; asOf: string; backlog: boolean }) {
  const { team } = useTeammates()
  const [params, setParams] = useSearchParams()
  const change = (key: string, value: string) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (value) next.set(key, value); else next.delete(key)
    if (key !== 'page') next.delete('page')
    return next
  }, { replace: true })
  const selected = (key: string) => params.get(key) || ''
  const filtered = items.filter(work => `${work.title} ${work.id} ${work.repo}`.toLowerCase().includes(selected('q').toLowerCase())
    && (!selected('stage') || work.stage === selected('stage'))
    && (!selected('priority') || work.priority === selected('priority'))
    && (!selected('label') || work.labels.includes(selected('label')))
    && (!selected('author') || work.author === selected('author'))
    && (!selected('ci') || work.check === selected('ci'))
    && (!selected('teammate') || resolveTeammate(work.labels, team).id === selected('teammate')))
  const sort = selected('sort')
  filtered.sort((a, b) => sort === 'oldest' ? a.updated.localeCompare(b.updated) : sort === 'priority' ? ['Critical', 'High', 'Medium', 'Low', 'Unspecified'].indexOf(a.priority) - ['Critical', 'High', 'Medium', 'Low', 'Unspecified'].indexOf(b.priority) : b.updated.localeCompare(a.updated))
  const count = Math.max(1, Math.ceil(filtered.length / 8))
  const page = Math.min(Math.max(1, Number(selected('page')) || 1), count)
  const filters = [
    ['stage', 'Status', 'Any status', stages],
    ['priority', 'Priority', 'Any priority', ['Critical', 'High', 'Medium', 'Low', 'Unspecified']],
    ['label', 'Label', 'Any label', [...new Set(items.flatMap(item => item.labels))]],
    ['author', 'Author', 'Any author', [...new Set(items.map(item => item.author))]],
    ['ci', 'CI', 'Any result', ['Passed', 'Failed', 'Running', 'Unavailable']],
  ] as const
  return <section className={backlog ? 'panel backlog-panel' : 'panel'}>
    <div className="filters"><label className="search-field"><Search size={16} /><input aria-label="Filter work" placeholder="Search by key or summary" value={selected('q')} onChange={event => change('q', event.target.value)} /></label>
      {filters.map(([name, title, any, values]) => <label className="work-filter" key={name}>
        <span hidden={!backlog}>{title}</span>
        <select aria-label={title} value={selected(name)} onChange={event => change(name, event.target.value)}>
          <option value="">{backlog ? any : `All ${title.toLowerCase()}`}</option>
          {values.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>)}
      <TeammateFilter value={selected('teammate')} change={value => change('teammate', value)} />
      <label className="work-filter"><span hidden={!backlog}>Sort</span><select aria-label="Sort issues" value={sort} onChange={event => change('sort', event.target.value)}><option value="">Recently updated</option><option value="oldest">Oldest update</option><option value="priority">Highest priority</option></select></label>
      <button className="button" aria-pressed={selected('density') === 'compact'} onClick={() => change('density', selected('density') ? '' : 'compact')}><List size={15} /> Compact</button>
    </div>
    <Table items={filtered.slice((page - 1) * 8, page * 8)} open={open} compact={selected('density') === 'compact'} asOf={asOf} backlog={backlog} />
    <div className="pagination"><span>{filtered.length} work items · Page {page} of {count}</span><div className="row"><button className="icon-button" aria-label="Previous page" disabled={page === 1} onClick={() => change('page', String(page - 1))}><ChevronLeft size={16} /></button><button className="icon-button" aria-label="Next page" disabled={page === count} onClick={() => change('page', String(page + 1))}><ChevronRight size={16} /></button></div></div>
  </section>
}
function Board({ items, open }: { items: Work[]; open: (work: Work) => void }) {
  const { team } = useTeammates()
  const [params, setParams] = useSearchParams()
  const assigned = params.get('teammate') || ''
  const [column, setColumn] = useState('All stages')
  const [query, setQuery] = useState('')
  const [priority, setPriority] = useState('')
  const [author, setAuthor] = useState('')
  const [label, setLabel] = useState('')
  const filtered = items.filter(item => `${item.id} ${item.title}`.toLowerCase().includes(query.toLowerCase()) && (!priority || item.priority === priority) && (!author || item.author === author) && (!label || item.labels.includes(label)) && (!assigned || resolveTeammate(item.labels, team).id === assigned))
  return <><div className="filters board-filters"><label className="search-field"><Search size={16} /><input aria-label="Search board" placeholder="Search board" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <select aria-label="Board stage" value={column} onChange={event => setColumn(event.target.value)}><option>All stages</option>{stages.map(stage => <option key={stage}>{stage}</option>)}</select>
    {([[priority, setPriority, 'Priority', ['Critical', 'High', 'Medium', 'Low', 'Unspecified']], [author, setAuthor, 'Author', [...new Set(items.map(item => item.author))]], [label, setLabel, 'Label', [...new Set(items.flatMap(item => item.labels))]]] as const).map(([value, setValue, title, options]) => <select key={title} aria-label={`Board ${title.toLowerCase()}`} value={value} onChange={event => setValue(event.target.value)}><option value="">All {title.toLowerCase()}</option>{options.map(option => <option key={option}>{option}</option>)}</select>)}
    <TeammateFilter value={assigned} change={value => setParams(previous => {
      const next = new URLSearchParams(previous)
      if (value) next.set('teammate', value); else next.delete('teammate')
      return next
    }, { replace: true })} />
    <span className="muted" role="status">{filtered.filter(inQaQueue).length} in QA · {filtered.filter(work => work.stage === 'Ready for release').length} ready for release</span></div><div className="board" tabIndex={0} aria-label="Delivery board">{stages.filter(stage => column === 'All stages' || stage === column).map(stage => {
    const cards = filtered.filter(item => item.stage === stage)
    return <section className="board-column" key={stage}><header><Badge>{stage}</Badge><span>{cards.length}</span></header>{cards.length ? cards.map(work => <button className="board-card" key={`${work.repo}-${work.id}`} onClick={() => open(work)}><span className="row board-key">{work.kind === 'pull' ? <GitPullRequest size={14} /> : <CircleDot size={14} />}{work.id}<span className="spacer" /><Badge>{work.priority}</Badge></span><strong>{work.title}</strong><span className="muted">{work.repo}{work.linked ? ` · ${work.linked}` : ''}</span>{work.workflow?.reviewer && <span className="muted">Reviewer · {work.workflow.reviewer}</span>}<span className="row card-bottom"><span className="board-assignee">GitHub assignee · {work.owner}</span><span className="spacer" /><Badge>{work.check}</Badge></span><span className="board-assignee">Assigned teammate</span><AssignedTeammate labels={work.labels} /></button>) : <p className="column-empty">No work items</p>}</section>
  })}</div></>
}

function Throughput({ items, asOf, days }: { items: Work[]; asOf: string; days: number }) {
  const period = throughput(items, asOf, days)
  const ceiling = Math.max(4, ...period.map(bucket => bucket.human + bucket.agent))
  return <><div className="chart-legend"><span><i />Other / unattributed</span><span><i />Agent-attributed</span></div><div className="chart" role="img" aria-label="Stacked bar chart showing merged pull requests per period. Exact values are in the table below.">
    <div className="chart-axis">{[ceiling, Math.round(ceiling / 2), 0].map(value => <span key={value}>{value}</span>)}</div>
    <div className="chart-bars">{period.map(bucket => <div className="bar-slot" key={bucket.label}><div className="bar-track"><div className="bar-agent" style={{ height: `${bucket.agent / ceiling * 100}%` }} /><div className="bar-human" style={{ height: `${bucket.human / ceiling * 100}%` }} /></div><span>{date(bucket.label)}</span></div>)}</div>
  </div><details className="chart-data"><summary>View chart data</summary><table><thead><tr><th>Period start (UTC)</th><th>Other / unattributed</th><th>Agent-attributed</th></tr></thead><tbody>{period.map(bucket => <tr key={bucket.label}><td>{bucket.label}</td><td>{bucket.human}</td><td>{bucket.agent}</td></tr>)}</tbody></table></details></>
}

function Overview({ snapshot, items, days, open, link }: { snapshot: Snapshot; items: Work[]; days: number; open: (work: Work) => void; link: (path: string) => void }) {
  const metrics = measures(items, snapshot.asOf, days)
  const flagged = items.filter(work => attention(work, snapshot.asOf).length)
  const kpis = [
    { name: 'Open issues', value: metrics.open, info: `${metrics.inProgress} work items in progress`, icon: CircleDot, color: 'blue', path: '/backlog' },
    { name: 'Open pull requests', value: metrics.pulls, info: 'Open reviews and changes', icon: GitPullRequest, color: 'purple', path: '/pulls' },
    { name: 'Merged pull requests', value: metrics.merged, info: `In the last ${days} days`, icon: GitMerge, color: 'green', path: '/analytics' },
    { name: 'Median review time', value: duration(metrics.review), info: `${metrics.reviewCount} observed first reviews`, icon: Clock3, color: 'orange', path: '/analytics' },
  ]
  return <>
    <div className="kpi-grid">{kpis.map(({ name, value, info, icon: Icon, color, path }) => <button key={name} className="panel kpi" onClick={() => link(path)}><span className="kpi-top"><span className={`metric-icon ${color}`}><Icon size={18} /></span><ArrowUpRight size={15} /></span><span className="kpi-name">{name}</span><strong>{value}</strong><span className="muted">{info}</span></button>)}</div>
    <div className="dashboard-grid">
      <section className="panel throughput"><div className="panel-head"><div><h2>Delivery throughput</h2><p>Merged pull requests over time</p></div><button className="button quiet" onClick={() => link('/analytics')}>View analytics <ArrowRight size={15} /></button></div><Throughput items={items} asOf={snapshot.asOf} days={days} /></section>
      <section className="panel health" aria-labelledby="repository-health"><div className="panel-head"><div><h2 id="repository-health">Repository health</h2><p>Open delivery risks by repository</p></div><FolderGit2 size={17} /></div><div className="health-list">{snapshot.repositories.map((repo, index) => {
        const work = items.filter(item => item.repo === repo.name)
        const active = work.filter(item => !terminal(item.stage) && attention(item, snapshot.asOf).length > 0).length
        return <button key={repo.name} onClick={() => link(`/quality?repo=${encodeURIComponent(repo.name)}`)}><span className={`repo-icon color-${index % 4}`}><FolderGit2 size={16} /></span><span><strong>{repo.name}</strong><small>{work.length} observed work items</small></span><Badge>{work.length ? active ? 'At risk' : 'On track' : 'No data'}</Badge></button>
      })}</div></section>
    </div>
    <section className="panel attention"><div className="panel-head"><div><h2>Needs attention <span className="count">{flagged.length}</span></h2><p>Open risks and gaps in delivery evidence</p></div><button className="button quiet" onClick={() => link('/quality')}>View governance <ArrowRight size={15} /></button></div>
      {flagged.length ? flagged.slice(0, 4).map(work => <button key={`${work.repo}-${work.id}`} className="attention-row" onClick={() => open(work)}><span className="event-icon alert"><CircleAlert size={17} /></span><span><strong>{work.title}</strong><small>{work.id} · {work.repo}</small></span><span className="reason">{attention(work, snapshot.asOf)[0]}</span><ChevronRight size={16} /></button>) : <Empty title="No attention rules triggered" detail="New blockers and evidence gaps will appear here." />}
    </section>
  </>
}

function Analytics({ items, asOf, days }: { items: Work[]; asOf: string; days: number }) {
  const values = measures(items, asOf, days)
  return <><div className="kpi-grid">{([
    ['Lead time to merge', duration(values.lead), `PR opened to merge · ${values.merged} merged PRs`],
    ['Cycle time', duration(values.cycle), 'Recorded work start to merge'],
    ['CI failure rate', values.failure === null ? '—' : `${values.failure}%`, `Latest decisive PR CI result · ${values.checks} observations`],
    ['Median backlog age', duration(values.aging), 'Issue opened to snapshot date'],
  ]).map(([label, value, definition]) => <section className="panel kpi" key={label}><span className="kpi-name">{label}</span><strong>{value}</strong><span className="muted">{definition}</span></section>)}</div>
  <section className="panel throughput"><div className="panel-head"><div><h2>Delivery throughput</h2><p>Merged pull requests by explicit agent attribution</p></div></div><Throughput items={items} asOf={asOf} days={days} /></section>
  <section className="panel attention"><div className="panel-head"><div><h2>Repository breakdown</h2><p>Review time starts at PR creation and ends at the first submitted review. Open work metrics use the current snapshot.</p></div></div><div className="table-wrap"><table><thead><tr><th>Repository</th><th>Merged</th><th>Observed reviews</th><th>Median review</th><th>CI observations</th><th>CI failures</th></tr></thead><tbody>{[...new Set(items.map(item => item.repo))].map(repo => {
    const value = measures(items.filter(item => item.repo === repo), asOf, days)
    return <tr key={repo}><td data-label="Repository">{repo}</td><td data-label="Merged">{value.merged}</td><td data-label="Observed reviews">{value.reviewCount}</td><td data-label="Median review">{duration(value.review)}</td><td data-label="CI observations">{value.checks}</td><td data-label="CI failures">{value.failure === null ? '—' : `${value.failure}%`}</td></tr>
  })}</tbody></table></div></section></>
}
function Operations({ items, asOf, open, agent, overrides }: { items: Work[]; asOf: string; open: (work: Work) => void; agent: boolean; overrides: AttributionHistory }) {
  const visible = items.filter(work => agent ? work.attribution || overrides[workKey(work)] || work.labels.some(label => label.startsWith('agent-owner:')) : work.stage === 'Ready for release' || inQaQueue(work) || attention(work, asOf).length)
  return <><div className="notice">{agent ? <Bot size={18} /> : <ShieldCheck size={18} />}<span>{agent ? 'Current ownership comes from GitHub teammate labels. AI attribution and activity are shown separately with their source evidence.' : 'Rules flag blockers, failed checks, requested changes, inactivity and missing deployment evidence. Passing CI is one input to human review.'}</span></div>
    <section className="panel"><div className="panel-head"><div><h2>{agent ? 'Assignments and attributed work' : 'Review queue'}</h2><p>{visible.length} matching work items{!agent && ` · ${items.filter(inQaQueue).length} in QA · ${items.filter(work => work.stage === 'Ready for release').length} ready for release`}</p></div></div>{visible.length ? visible.map(work => <button key={workKey(work)} className="attention-row" onClick={() => open(work)}><span className={`event-icon ${agent ? '' : 'alert'}`}>{agent ? <Bot size={17} /> : <CircleAlert size={17} />}</span><span><strong>{work.title}</strong><small>{work.id} · {work.repo}</small>{agent ? <><AssignedTeammate labels={work.labels} /><small>AI attribution · {overrides[workKey(work)]?.at(-1)?.note || work.attribution || 'Unknown'}</small></> : <small>{[attention(work, asOf).join(' · '), work.workflow?.reviewer].filter(Boolean).join(' · ') || work.workflow?.detail}</small>}</span><Badge>{work.stage}</Badge><ChevronRight size={16} /></button>) : <Empty title="No matching work" detail="Matching evidence and new activity will appear here." />}</section>
    {agent && <section className="panel attention"><div className="panel-head"><div><h2>Source activity timeline</h2><p>Recorded source events for the work items above</p></div></div><Timeline entries={visible.flatMap(work => work.evidence.map(event => ({ ...event, detail: `${work.id} · ${event.detail}` }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 16)} /></section>}</>
}
const workKey = (work: Work) => `${work.repo}:${work.kind}:${work.id}`
const headings: Record<string, [string, string]> = {
  '/': ['Engineering overview', 'Track delivery, review activity and quality across your engineering workspace.'],
  '/products': ['Products', 'Group selected repositories and view delivery across each product.'],
  '/repositories': ['Projects & repositories', 'Explore the repositories and services in this workspace.'],
  '/backlog': ['Backlog', 'Search, prioritize and review engineering work across repositories.'],
  '/board': ['Delivery board', 'Follow issues and pull requests from backlog to deployment.'],
  '/pulls': ['Pull requests', 'Review change status, linked issues and verification evidence.'],
  '/agents': ['Teammate activity', 'See named AI teammates, current assignments, and source evidence.'],
  '/quality': ['Quality & governance', 'Inspect delivery risks and the source evidence behind each rule.'],
  '/analytics': ['Analytics', 'Measure delivery and review performance from observed events.'],
  '/activity': ['Activity & deployments', 'Follow source events across repositories in chronological order.'],
  '/integrations': ['Integrations', 'Connect an authorized GitHub repository in a private workspace.'],
  '/settings': ['Settings', 'Manage display preferences and workspace access.'],
}
const tour = [
  ['Start with engineering health', '/', 'Use the repository and date controls to focus the overview. Open a KPI or attention item to inspect the underlying work.'],
  ['Follow the delivery board', '/board', 'Filter by stage, priority or author, then select a card to inspect its linked work and quality evidence.'],
  ['Review agent handoffs', '/agents', 'Inspect source attribution, escalations and human approvals alongside CI evidence.'],
  ['Audit delivery risks', '/quality', 'Open a flagged issue or pull request to see which rules fired and why.'],
]

interface DashboardProps { demoSnapshot?: Snapshot; demoProducts?: Product[]; demoIssueActivity?: (work: Work, page: number) => IssueActivityPage }
export default function Dashboard(props: DashboardProps) {
  const { user } = useIdentity()
  return <TeammateRegistry user={user} demo={Boolean(props.demoSnapshot)} key={props.demoSnapshot ? 'demo' : user ?? ''}><WorkspaceDashboard {...props} /></TeammateRegistry>
}

function WorkspaceDashboard({ demoSnapshot, demoProducts, demoIssueActivity }: DashboardProps) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const identity = useIdentity()
  const [mobile, setMobile] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('relay-sidebar') === '1')
  const [theme, setTheme] = useState(() => localStorage.getItem('relay-theme') === 'dark' ? 'dark' : 'light')
  const isDemo = Boolean(demoSnapshot)
  const [dialog, setDialog] = useState<'search' | 'notifications' | 'tour' | null>(null)
  const [search, setSearch] = useState('')
  const [tourIndex, setTourIndex] = useState(0)
  const [detail, setDetail] = useState<Work | null>(null)
  const [sampleProducts, setSampleProducts] = useState(demoProducts ?? [])
  const [demoOverrides, setDemoOverrides] = useState<AttributionHistory>(() => { if (!isDemo) return {}; try { return JSON.parse(localStorage.getItem('relay-demo-attribution-history') || '{}') } catch { return {} } })
  const repo = params.get('repo') || ''
  const days = [7, 30, 90].includes(Number(params.get('days'))) ? Number(params.get('days')) : 30
  const query = useQuery({
    queryKey: ['workspace', identity.user],
    staleTime: 0,
    queryFn: () => identity.request<{ snapshot: Snapshot; products: Product[]; overrides: AttributionHistory; needsSync: boolean; sync?: SyncProgress }>(),
    enabled: !isDemo && Boolean(identity.user),
    retry: (count, error) => count < 1 && !(error instanceof WorkspaceRequestError && error.status === 401),
    refetchInterval: 60_000,
  })
  const workspaceSnapshot = demoSnapshot || (query.isError ? undefined : query.data?.snapshot)
  const products = isDemo ? sampleProducts : workspaceSnapshot ? query.data?.products ?? [] : []
  const activeProducts = products.filter(product => !product.archived)
  const requestedProduct = params.get('product') || ''
  const product = activeProducts.find(entry => entry.id === requestedProduct)
  const scope = product?.id || (requestedProduct === unassignedScope ? unassignedScope : '')
  const productName = product?.name || (scope === unassignedScope ? 'Unassigned' : 'All products')
  const productRepos = repositoriesInProduct(workspaceSnapshot?.repositories ?? [], products, scope)
  const selectedRepo = productRepos.some(repository => repository.name === repo) ? repo : ''
  const repos = selectedRepo ? productRepos.filter(repository => repository.name === selectedRepo) : productRepos
  const snapshot = workspaceSnapshot && scopedSnapshot(workspaceSnapshot, repos)
  const overrides = isDemo ? demoOverrides : query.data?.overrides || {}
  const needsConnection = !isDemo && query.error instanceof WorkspaceRequestError && query.error.status === 401
  const workspaceName = isDemo ? 'Northstar Engineering' : 'GitHub workspace'
  const pollAt = query.data?.sync?.nextAttemptAt
  useEffect(() => {
    if (isDemo || !query.data?.needsSync || query.isError) return
    let cancelled = false
    const id = window.setTimeout(() => {
      if (document.visibilityState === 'hidden') return
      identity.request({ action: 'poll' }).then(() => { if (!cancelled) void query.refetch() }).catch(() => { /* Retried when a subsequent poll returns fresh scheduling evidence. */ })
    }, Math.max(800, pollAt ? Date.parse(pollAt) - Date.now() + 250 : 800))
    return () => { cancelled = true; window.clearTimeout(id) }
  }, [isDemo, query.dataUpdatedAt, query.data?.needsSync, query.isError, identity, query.refetch, pollAt])
  useEffect(() => {
    if (!workspaceSnapshot || (scope === requestedProduct && selectedRepo === repo)) return
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (scope !== requestedProduct) next.delete('product')
      if (selectedRepo !== repo) next.delete('repo')
      next.delete('page')
      return next
    }, { replace: true })
  }, [workspaceSnapshot, scope, requestedProduct, selectedRepo, repo, setParams])
  const items = snapshot?.items ?? []
  const view = isDemo ? location.pathname.slice('/demo'.length) || '/' : location.pathname === '/workspace' ? '/' : location.pathname
  const active = headings[view] && !(isDemo && view === '/integrations') ? view : ''
  const showData = snapshot && snapshot.repositories.some(repository => repository.synchronizedAt !== null)
  const requestedIssue = params.get('issue')
  const linkedIssue = requestedIssue ? items.find(item => item.kind === 'issue' && workKey(item) === requestedIssue) : undefined
  const selectedDetail = detail ? items.find(item => workKey(item) === workKey(detail)) : undefined
  const shownDetail = linkedIssue ?? selectedDetail
  useEffect(() => { if (detail && !selectedDetail) setDetail(null) }, [detail, selectedDetail])
  const issueRepositoryId = linkedIssue ? repos.find(repository => repository.name === linkedIssue.repo)?.id : undefined
  const issueNumber = linkedIssue && /^#[1-9]\d*$/.test(linkedIssue.id) ? Number(linkedIssue.id.slice(1)) : undefined
  let loadActivity: IssueActivityLoader | undefined
  if (linkedIssue && isDemo && demoIssueActivity) loadActivity = async page => demoIssueActivity(linkedIssue, page)
  if (!isDemo && issueRepositoryId && issueNumber && Number.isSafeInteger(issueNumber)) {
    loadActivity = (page, signal) => identity.request<IssueActivityPage>({ action: 'issue-activity', repositoryId: issueRepositoryId, issue: issueNumber, page }, signal)
  }
  const [title, subtitle] = headings[active] || ['Page unavailable', 'Use the navigation to return to your engineering workspace.']
  const attentionItems = snapshot ? items.filter(work => attention(work, snapshot.asOf).length > 0) : []
  const persistent = () => new URLSearchParams([...params].filter(([key]) => key === 'repo' || key === 'days' || key === 'product'))
  const href = (path: string) => {
    const [pathname, query] = path.split('?')
    const next = persistent()
    new URLSearchParams(query).forEach((value, key) => value ? next.set(key, value) : next.delete(key))
    const destination = isDemo ? (pathname === '/' ? '/demo' : '/demo' + pathname) : pathname === '/' ? '/workspace' : pathname
    return destination + (next.size ? '?' + next.toString() : '')
  }
  const link = (path: string) => { navigate(href(path)); setMobile(false) }
  const filter = (key: string, value: string) => setParams(previous => {
    const next = new URLSearchParams(previous); if (value) next.set(key, value); else next.delete(key); next.delete('page'); return next
  }, { replace: true })
  const switchProduct = (value: string) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (value) next.set('product', value); else next.delete('product')
    const available = repositoriesInProduct(workspaceSnapshot?.repositories ?? [], products, value)
    if (!available.some(repository => repository.name === next.get('repo'))) next.delete('repo')
    next.delete('page')
    return next
  }, { replace: true })
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('relay-theme', theme) }, [theme])
  useEffect(() => { localStorage.setItem('relay-sidebar', collapsed ? '1' : '0') }, [collapsed])
  const setIssue = (work?: Work) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (work) next.set('issue', workKey(work))
    else next.delete('issue')
    return next
  }, { replace: true })
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      if (requestedIssue) setParams(previous => {
        const next = new URLSearchParams(previous)
        next.delete('issue')
        return next
      }, { replace: true })
      setDetail(null)
      setDialog('search')
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [requestedIssue, setParams])
  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light')
  const closeWork = () => { if (requestedIssue) setIssue(); setDetail(null) }
  const openWork = (work: Work) => {
    setDialog(null)
    if (work.kind === 'issue') { setDetail(null); setIssue(work) }
    else { if (requestedIssue) setIssue(); setDetail(work) }
  }
  const sidebar = (onNavigate: () => void) => <>
    <div className="brand"><img src="/relay.svg" alt="" width="32" height="32" /><span>Relay<small>Engineering Operations</small></span></div>
    <div className="workspace-card">
      <div className="workspace"><span className="workspace-logo" aria-hidden="true">{isDemo ? 'NS' : 'GH'}</span><div><strong>{workspaceName}</strong><small>{isDemo ? 'Example workspace' : 'Private workspace'}</small></div></div>
      <div className="workspace-scopes">
        <Link className="manage-products" to={href('/products')} onClick={onNavigate}>Manage products</Link>
      </div>
    </div>
    <nav aria-label="Main navigation">{([['Workspace', primary], ['Operations', operations], ['Administration', admin]] as const).map(([section, group]) => <div className="nav-group" key={section}><h2>{section}</h2>{group.filter(([path]) => !isDemo || path !== '/integrations').map(([path, label, Icon]) => <NavLink key={path} to={href(path)} end={path === '/'} title={label} aria-label={label} onClick={onNavigate}><Icon size={17} /><span>{label}</span></NavLink>)}</div>)}</nav>
    <div className="side-bottom">{isDemo && <><Link className="tour-button" to="/product" onClick={onNavigate}><ArrowLeft size={16} /><span>Back to Relay</span></Link><button className="tour-button" title="Take guided tour" onClick={() => { setMobile(false); setTourIndex(0); setDialog('tour') }}><Zap size={16} /><span>Take guided tour</span><ArrowUpRight size={14} /></button></>}<button className="collapse-button" onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}<span>Collapse sidebar</span></button></div>
  </>
  const saveOverride = async (work: Work, note: string) => {
    const key = workKey(work)
    if (!isDemo) { await identity.request({ action: 'classify', key, note }); await query.refetch(); return }
    const next = { ...demoOverrides, [key]: [...(demoOverrides[key] || []), { note: note.trim(), at: new Date().toISOString() }] }; setDemoOverrides(next); localStorage.setItem('relay-demo-attribution-history', JSON.stringify(next))
  }
  const changeProduct = async (command: ProductCommand) => {
    if (!isDemo) {
      await identity.request({ ...command })
      await query.refetch()
      return
    }
    setSampleProducts(products => {
      if (command.action === 'create-product') return [...products, { ...command, id: crypto.randomUUID(), archived: false }]
      return products.map(entry => {
        if (entry.id !== command.id) return entry
        if (command.action === 'update-product') return { ...entry, ...command }
        return { ...entry, archived: command.action === 'archive-product' }
      })
    })
  }
  const productOverview = (id: string) => link(`/?product=${encodeURIComponent(id)}&repo=`)
  const waylinePilot = active === '/' || active === '/backlog' || active === '/products'
  const dataRoute = active && !['/products', '/repositories', '/integrations', '/settings'].includes(active)
  return <div className={`shell ${collapsed ? 'is-collapsed' : ''}`} data-product={waylinePilot ? 'relay' : undefined} data-mode={waylinePilot ? theme : undefined}>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">{sidebar(() => setMobile(false))}</aside>
    {mobile && <Modal title="Navigation" close={() => setMobile(false)} drawer><div className="mobile-sidebar">{sidebar(() => setMobile(false))}</div></Modal>}
    <div className="main-shell">
      <header className="topbar"><div className="top-left"><span className="mobile-menu"><IconButton label="Open navigation" onClick={() => setMobile(true)}><Menu size={20} /></IconButton></span><div className="breadcrumb"><span>{workspaceName}</span><ChevronRight size={13} /><strong>{scope ? `${productName} / ` : ''}{routes.find(([path]) => path === active)?.[1] || 'Workspace'}</strong></div></div>
        <div className="top-controls">
          <button className="top-search button" aria-label="Global search" aria-keyshortcuts="Control+K Meta+K" title="Global search (Ctrl+K)" onClick={() => { setSearch(''); setDialog('search') }}><Search size={17} /><span>Search</span>{!waylinePilot && <kbd>Ctrl K</kbd>}</button>
          <IconButton label="Notifications" onClick={() => setDialog('notifications')}><Bell size={18} /></IconButton>
          <span className="theme-control"><IconButton label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'} onClick={toggleTheme}>{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</IconButton></span>
          {!isDemo && <Account />}
        </div>
        <div className="header-scopes">
          <label className="scope-field"><span>Product</span><span className="top-select"><Boxes size={16} aria-hidden="true" /><select aria-label="Product" value={scope} onChange={event => switchProduct(event.target.value)}>
            <option value="">All products</option>{activeProducts.map(entry => <option value={entry.id} key={entry.id}>{entry.name}</option>)}<option value={unassignedScope}>Unassigned</option>
          </select></span></label>
          <label className="scope-field"><span>Repository</span><span className="top-select"><FolderGit2 size={16} aria-hidden="true" /><select aria-label="Repository" value={selectedRepo} onChange={event => filter('repo', event.target.value)}>
            <option value="">All repositories</option>{productRepos.map(repository => <option key={repository.name}>{repository.name}</option>)}
          </select></span></label>
        </div>
      </header>
      <main id="main" className="content">
        <div className="heading"><div><div className="eyebrow"><span className={isDemo ? 'status-demo' : 'status-live'} />{isDemo ? 'Interactive demo' : 'Private workspace'}</div><h1>{active === '/' && scope ? productName : title}</h1><p>{subtitle}</p>{scope && active !== '/' && <p className="product-context">Product: {productName}</p>}</div>
          {(active === '/' || active === '/analytics') && <div className="heading-actions"><label className="top-select date-select"><CalendarDays size={16} /><select aria-label="Date range" value={days} onChange={event => filter('days', event.target.value)}>{[7, 30, 90].map(number => <option key={number} value={number}>Last {number} days</option>)}</select></label><button className="button primary" onClick={() => link('/board')}>Delivery board <ArrowRight size={16} /></button></div>}
        </div>
        {showData && <div className="freshness"><Clock3 size={13} />{isDemo ? 'Example data as of' : 'Oldest successful sync in view'} {timestamp(snapshot.asOf)}{!isDemo && elapsed(snapshot.asOf, new Date().toISOString()) > 1 && <Badge>Snapshot over 24h old</Badge>}</div>}
        {needsConnection && active !== '/integrations' && active !== '/settings' && <section className="panel workspace-empty"><h2>Connect GitHub to get started</h2><p>Authorize Relay and select the repositories you want to see in your workspace.</p><Link className="button primary" to="/integrations"><Plug size={16} /> GitHub integration</Link></section>}
        {!isDemo && query.isError && !needsConnection && active !== '/integrations' && <div role="alert" className="notice"><CircleAlert size={18} />Connected data could not be refreshed.<button className="button" onClick={() => void query.refetch()}>Retry</button></div>}
        {snapshot && snapshot.warnings.length > 0 && <details className="notice scoped-warnings"><summary>Repository sync notices ({snapshot.warnings.length})</summary><ul>{snapshot.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></details>}
        {!isDemo && query.isPending && active !== '/integrations' && <div className="skeleton" role="status" aria-label="Loading workspace" />}
        {snapshot && dataRoute && !showData && <section className="panel workspace-empty"><h2>{snapshot.repositories.length ? 'Waiting for repository data' : 'No repositories in this view'}</h2><p>{snapshot.repositories.length ? 'Metrics will appear after a successful sync.' : 'Choose another product or select repositories in Integrations.'}</p></section>}
        {showData && active === '/' && <Overview snapshot={snapshot} items={items} days={days} open={openWork} link={link} />}
        {showData && (active === '/backlog' || active === '/pulls') && <WorkList items={items.filter(work => work.kind === (active === '/backlog' ? 'issue' : 'pull'))} open={openWork} asOf={snapshot.asOf} backlog={active === '/backlog'} />}
        {showData && active === '/board' && <Board items={items} open={openWork} />}
        {showData && active === '/analytics' && <Analytics items={items} asOf={snapshot.asOf} days={days} />}
        {workspaceSnapshot && active === '/agents' && <TeamRoster />}
        {showData && (active === '/quality' || active === '/agents') && <Operations items={items} asOf={snapshot.asOf} open={openWork} agent={active === '/agents'} overrides={overrides} />}
        {showData && active === '/activity' && <section className="panel"><div className="panel-head"><div><h2>Source activity</h2><p>Commit, issue, review, check and deployment observations</p></div></div><Timeline entries={snapshot.activity.slice(0, 35)} /></section>}
        {workspaceSnapshot && active === '/products' && <ProductManagement products={products} repositories={workspaceSnapshot.repositories} change={changeProduct} overview={productOverview} demo={isDemo} />}
        {snapshot && active === '/repositories' && <>
          <div className="product-actions-row"><Link className="button" to={href('/products')}><Boxes size={16} /> Manage products</Link></div>
          <div className="repository-grid">{snapshot.repositories.map((repository, index) => {
            const memberships = activeProducts.filter(entry => repository.id !== undefined && entry.repositoryIds.includes(repository.id))
            return <section className="panel repo-card" key={repository.id ?? repository.name}>
              <span className={`repo-icon color-${index % 4}`}><FolderGit2 size={20} /></span><h2>{repository.name}</h2>
              <MarkdownContent text={repository.description} repository={repository.name} />
              <p className="muted">{memberships.length ? memberships.map(entry => entry.name).join(' · ') : 'Unassigned'}</p>
              <div className="row product-actions-row"><Badge>{repository.language}</Badge>{repository.synchronizedAt === null && <Badge>Awaiting sync</Badge>}<button className="button quiet" onClick={() => link(`/board?repo=${encodeURIComponent(repository.name)}`)}>View delivery <ArrowRight size={15} /></button></div>
            </section>
          })}{!snapshot.repositories.length && <Empty title="No repositories in this view" detail="Choose another product or select repositories in Integrations." />}</div>
        </>}
        {active === '/integrations' && <ConnectedWorkspace refresh={() => void query.refetch()} sync={query.data?.sync} />}
        {active === '/settings' && <section className="panel preferences"><div className="panel-head"><div><h2>Appearance</h2><p>Your theme preference is saved on this device.</p></div></div><div className="filters"><button className="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}><Sun size={16} /> Light</button><button className="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}><Moon size={16} /> Dark</button>{!isDemo && <button className="button" onClick={() => link('/integrations')}><Plug size={16} /> Workspace access</button>}</div></section>}
        {!active && <button className="button" onClick={() => link('/')}><ArrowLeft size={16} /> Return to overview</button>}
      </main>
    </div>
    {requestedIssue && !linkedIssue && workspaceSnapshot && <Modal title="Issue unavailable" close={closeWork} drawer><p className="detail-content">This issue is outside the current scope or unavailable in the latest workspace snapshot.</p></Modal>}
    {shownDetail && snapshot && <WorkDetails key={workKey(shownDetail)} work={shownDetail} items={items} open={openWork} close={closeWork} asOf={snapshot.asOf} override={overrides[workKey(shownDetail)]} setOverride={saveOverride}
      activity={linkedIssue && <Suspense fallback={<p className="muted" role="status">Loading issue activity…</p>}><IssueActivity repository={linkedIssue.repo} repositoryId={issueRepositoryId} issueKey={workKey(linkedIssue)} user={isDemo ? null : identity.user} demo={isDemo} load={loadActivity} /></Suspense>} />}
    {dialog === 'search' && <Modal title="Search workspace" close={() => setDialog(null)}><div className="search-dialog"><label className="search-field"><Search size={17} /><input data-dialog-autofocus aria-label="Search workspace" placeholder="Search issues and pull requests" value={search} onChange={event => setSearch(event.target.value)} /></label>{search.trim() ? <div className="search-results">{items.filter(work => `${work.id} ${work.title} ${work.repo}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8).map(work => <button className="attention-row" key={workKey(work)} onClick={() => openWork(work)}><GitPullRequest size={15} /><span><strong>{work.title}</strong><small>{work.id} · {work.repo}</small></span><ChevronRight size={15} /></button>)}{!items.some(work => `${work.id} ${work.title} ${work.repo}`.toLowerCase().includes(search.trim().toLowerCase())) && <Empty title="No work matches your search" detail="Try a different key, title or repository." />}</div> : <p className="muted">Search by issue key, title or repository.</p>}</div></Modal>}
    {dialog === 'notifications' && <Modal title="Notifications" close={() => setDialog(null)}>{attentionItems.length ? attentionItems.slice(0, 6).map(work => <button className="attention-row" key={workKey(work)} onClick={() => openWork(work)}><Bell size={16} /><span><strong>{work.title}</strong><small>{attention(work, snapshot?.asOf || '')[0]}</small></span></button>) : <Empty title="All caught up" detail="New attention items will appear here." />}</Modal>}
    {dialog === 'tour' && <Modal title="Guided demo tour" close={() => setDialog(null)}><div className="tour-content"><span className="metric-icon purple"><Zap size={19} /></span><p className="muted">Step {tourIndex + 1} of {tour.length}</p><h3>{tour[tourIndex][0]}</h3><p>{tour[tourIndex][2]}</p><div className="row"><button className="button" onClick={() => { link(tour[tourIndex][1]); setDialog(null) }}>Open view <ArrowUpRight size={15} /></button><span className="spacer" /><button className="button primary" onClick={() => tourIndex === tour.length - 1 ? setDialog(null) : setTourIndex(tourIndex + 1)}>{tourIndex === tour.length - 1 ? 'Finish' : 'Next'}{tourIndex === tour.length - 1 ? <Check size={16} /> : <ArrowRight size={16} />}</button></div></div></Modal>}
  </div>
}
