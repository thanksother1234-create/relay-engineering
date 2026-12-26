import { useState } from 'react'

export interface RepositoryChoice { id: number; name: string }

export function RepositoryPicker({ repositories, selected, onChange, limit, disabled }: {
  repositories: RepositoryChoice[]; selected: number[]; onChange: (ids: number[]) => void; limit: number; disabled?: boolean
}) {
  const [search, setSearch] = useState('')
  const matches = repositories.filter(repo => repo.name.toLowerCase().includes(search.trim().toLowerCase()))
  const chosen = new Set(selected)
  const available = repositories.filter(repo => !chosen.has(repo.id))
  const count = Math.max(0, limit - selected.length)
  return <fieldset className="repository-picker" disabled={disabled}>
    <legend>Select repositories</legend>
    <label className="scope-field"><span>Search repositories</span><input value={search} onChange={event => setSearch(event.target.value)} /></label>
    <div className="row picker-actions">
      <button type="button" className="button" disabled={!count || !available.length} onClick={() => onChange([...selected, ...available.slice(0, count).map(repo => repo.id)])}>Select all eligible</button>
      <button type="button" className="button" disabled={!selected.length} onClick={() => onChange([])}>Clear selection</button>
    </div>
    <p className="muted" role="status">{selected.length} selected. {selected.length >= limit && available.length > 0 ? `Selection limit reached (${limit}).` : `${matches.length} of ${repositories.length} shown.`}</p>
    {matches.length ? <div className="picker-options">{matches.map(repo => <label className="repo-option" key={repo.id}>
      <input type="checkbox" checked={chosen.has(repo.id)} disabled={!chosen.has(repo.id) && !count} onChange={event => onChange(event.target.checked ? [...selected, repo.id] : selected.filter(id => id !== repo.id))} />
      <span>{repo.name}</span>
    </label>)}</div> : <p className="muted">{repositories.length ? 'No repositories match the search.' : 'No repositories available.'}</p>}
  </fieldset>
}
