import { createContext, useContext, useState, type ReactNode } from 'react'
import beacon from './assets/teammates/beacon.svg'
import compass from './assets/teammates/compass.svg'
import dot from './assets/teammates/dot.png'
import forge from './assets/teammates/forge.svg'
import huddle from './assets/teammates/huddle.svg'
import sentinel from './assets/teammates/sentinel.svg'
import switchboard from './assets/teammates/switchboard.svg'

interface Teammate { id: string; name: string; role: string; initials: string; icon?: string }
const defaults: Teammate[] = [
  { id: 'huddle', name: 'Huddle', role: 'Gridiron engineering', initials: 'HU', icon: huddle },
  { id: 'forge', name: 'Forge', role: 'PoE Optimizer', initials: 'F', icon: forge },
  { id: 'beacon', name: 'Beacon', role: 'Portfolio & Atlas', initials: 'BE', icon: beacon },
  { id: 'switchboard', name: 'Switchboard', role: 'Relay Engineering', initials: 'SW', icon: switchboard },
  { id: 'compass', name: 'Compass', role: 'Wayline Design System', initials: 'CO', icon: compass },
  { id: 'sentinel', name: 'Sentinel', role: 'Independent QA', initials: 'S', icon: sentinel },
  { id: 'dot', name: 'Dot', role: 'Sign-off', initials: 'DO', icon: dot },
  { id: 'dispatch', name: 'Dispatch', role: 'Release Operations', initials: 'DI' },
  { id: 'gauge', name: 'Gauge', role: 'Wayline Design Quality', initials: 'GA' },
  { id: 'flow', name: 'Flow', role: 'Product UX', initials: 'FL' },
  { id: 'aegis', name: 'Aegis', role: 'Security & Architecture', initials: 'AG' },
]
const fixtures: Teammate[] = [{ id: 'demo-guide', name: 'Lumen', role: 'Fictional delivery teammate', initials: 'LU' }, { id: 'demo-review', name: 'Quill', role: 'Fictional review teammate', initials: 'QU' }]
const states = { unassigned: 'No teammate assigned', unknown: 'Unrecognized teammate', conflict: 'Conflicting teammate labels' }
type State = keyof typeof states
type Owner = { id: string; teammate: Teammate; labels: string[] } | { id: State; teammate?: never; labels: string[] }
type Profile = Omit<Teammate, 'icon'>

export function resolveTeammate(labels: string[], team: readonly Teammate[]): Owner {
  const explicit = [...new Set(labels.filter(label => label.startsWith('agent-owner:')))]
  if (!explicit.length) return { id: 'unassigned', labels: explicit }
  if (explicit.length > 1) return { id: 'conflict', labels: explicit }
  const teammate = team.find(entry => `agent-owner:${entry.id}` === explicit[0])
  return teammate ? { id: teammate.id, teammate, labels: explicit } : { id: 'unknown', labels: explicit }
}

function validProfile(value: unknown): value is Profile {
  if (!value || typeof value !== 'object') return false
  const { id, name, role, initials } = value as Partial<Profile>
  return typeof id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(id) && !Object.hasOwn(states, id)
    && typeof name === 'string' && Boolean(name.trim()) && name.length <= 48
    && typeof role === 'string' && Boolean(role.trim()) && role.length <= 80
    && typeof initials === 'string' && /^[A-Z0-9]{1,3}$/.test(initials)
}

export function readTeammateProfiles(storage: Pick<Storage, 'getItem'>, key: string): Profile[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) || '[]')
    if (Array.isArray(value)) return value.filter(validProfile).slice(0, 24).map(({ id, name, role, initials }) => ({ id, name, role, initials }))
  } catch { /* Use the default catalog when storage is unavailable or invalid. */ }
  return []
}

const Teammates = createContext<{ team: Teammate[]; save: (profile: Profile) => boolean; demo: boolean }>({
  team: defaults, save: () => false, demo: false,
})
export const useTeammates = () => useContext(Teammates)

export function TeammateRegistry({ user, demo, children }: { user: string | null; demo: boolean; children: ReactNode }) {
  const key = user && !demo ? `relay-teammates-v1:${user}` : ''
  const [profiles, setProfiles] = useState(() => key ? readTeammateProfiles(localStorage, key) : [])
  const catalog = demo ? fixtures : defaults
  const team = [...new Map<string, Teammate>([...catalog.map(entry => [entry.id, entry] as const), ...profiles.map(entry => [entry.id, { ...entry, icon: catalog.find(item => item.id === entry.id)?.icon }] as const)]).values()]
  const save = (profile: Profile) => {
    if (!key || !validProfile(profile)) return false
    const next = [...profiles.filter(entry => entry.id !== profile.id), profile]
    if (next.length > 24) return false
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { return false }
    setProfiles(next)
    return true
  }
  return <Teammates.Provider value={{ team, save, demo }}>{children}</Teammates.Provider>
}

function TeammateName({ teammate }: { teammate: Teammate }) {
  const [broken, setBroken] = useState(false)
  return <span className="teammate-name"><span className="avatar mini teammate-avatar" aria-hidden="true">{teammate.icon && !broken
    ? <img src={teammate.icon} alt="" width={24} height={24} onError={() => setBroken(true)} /> : teammate.initials}</span><span>{teammate.name}</span></span>
}

export function AssignedTeammate({ labels, details = false }: { labels: string[]; details?: boolean }) {
  const { team } = useTeammates()
  const owner = resolveTeammate(labels, team)
  return <span className="teammate-assignment">{owner.teammate ? <TeammateName key={owner.teammate.id} teammate={owner.teammate} /> : <span className="muted">{states[owner.id as State]}</span>}
    {details && owner.teammate && <small>{owner.teammate.role} · AI teammate</small>}
    {details && owner.labels.length > 0 && <small>GitHub label{owner.labels.length > 1 ? 's' : ''} · {owner.labels.join(', ')}</small>}
  </span>
}

export function TeammateFilter({ value, change }: { value: string; change: (id: string) => void }) {
  const { team } = useTeammates()
  return <label className="work-filter teammate-filter"><span>Assigned teammate</span><select aria-label="Assigned teammate" value={value} onChange={event => change(event.target.value)}>
    <option value="">All teammates</option>{team.map(entry => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
    {Object.entries(states).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
  </select></label>
}

const emptyProfile = { id: '', name: '', role: '', initials: '' }
export function TeamRoster() {
  const { team, save, demo } = useTeammates()
  const [draft, setDraft] = useState<Profile>(emptyProfile)
  const [existing, setExisting] = useState('')
  const [status, setStatus] = useState<{ type: 'alert' | 'status'; text: string }>()
  return <section className="panel team-roster">
    <h2>Team</h2><ul>{team.map(teammate => <li key={teammate.id}><TeammateName teammate={teammate} /><small>{teammate.role}</small></li>)}</ul>
    {!demo && <details><summary>Customize teammates on this device</summary><form className="team-form" onSubmit={event => {
      event.preventDefault()
      if (!existing && team.some(entry => entry.id === draft.id)) {
        setStatus({ type: 'alert', text: 'Select the existing profile to edit that label ID.' })
        return
      }
      const saved = save({ ...draft, name: draft.name.trim(), role: draft.role.trim() })
      if (saved) setExisting(draft.id)
      setStatus(saved ? { type: 'status', text: 'Teammate profile saved.' } : { type: 'alert', text: 'Check the profile fields and browser storage, then try again.' })
    }}>
      <label className="scope-field">Profile<select value={existing} onChange={event => {
        setExisting(event.target.value); setDraft(team.find(entry => entry.id === event.target.value) ?? emptyProfile); setStatus(undefined)
      }}><option value="">New teammate</option>{team.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <label className="scope-field">Label ID<input required pattern="[a-z][a-z0-9\-]{0,31}" maxLength={32} readOnly={Boolean(existing)} value={draft.id} onChange={event => setDraft({ ...draft, id: event.target.value })} /></label>
      <label className="scope-field">Display name<input required maxLength={48} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label className="scope-field">Role<input required maxLength={80} value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value })} /></label>
      <label className="scope-field">Initials<input required maxLength={3} value={draft.initials} onChange={event => setDraft({ ...draft, initials: event.target.value.toUpperCase() })} /></label>
      <button className="button">Save profile</button>{status && <p role={status.type}>{status.text}</p>}
    </form></details>}
  </section>
}
