import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { AssignedTeammate, readTeammateProfiles, resolveTeammate, TeammateRegistry, TeamRoster } from '../src/teammates'

const teammates = [{ id: 'dot', name: 'Dot', initials: 'DO', role: 'Sign-off' }]
afterEach(() => { cleanup(); localStorage.clear() })

it('uses exact current labels and keeps ambiguity and provenance distinct', () => {
  expect(resolveTeammate(['agent:dot', 'Agent-owner:dot'], teammates).id).toBe('unassigned')
  expect(resolveTeammate(['agent-owner:dot-extra'], teammates).id).toBe('unknown')
  expect(resolveTeammate(['agent-owner:dot', 'agent-owner:future'], teammates).id).toBe('conflict')
  expect(resolveTeammate(['agent-owner:dot', 'agent-owner:dot', 'agent:codex'], teammates).id).toBe('dot')
  expect(resolveTeammate(['agent:codex'], teammates).id).toBe('unassigned')
})

it('ignores invalid profiles and externally supplied icon data', () => {
  const profile = { id: 'test-owner', name: 'Local profile', role: 'Review', initials: 'LP' }
  const profiles = readTeammateProfiles({ getItem: () => JSON.stringify([
    { ...profile, icon: 'https://invalid.example/icon.svg' }, { ...profile, id: 'conflict' }, { ...profile, initials: '1234' }, null,
  ]) }, 'key')
  expect(profiles).toEqual([profile])
})

it('keeps display preferences in the signed-in workspace and demo fixtures separate', () => {
  const view = (user: string, demo = false) => <TeammateRegistry key={demo ? 'demo' : user} user={user} demo={demo}>
    <TeamRoster /><section aria-label="Assignment"><AssignedTeammate labels={['agent-owner:dot']} details /></section>
  </TeammateRegistry>
  const { container, rerender } = render(view('first'))
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(11)
  expect(container.querySelector('.teammate-assignment img')).toHaveAttribute('src', expect.stringMatching(/dot\.png/))
  fireEvent.change(screen.getByLabelText('Profile'), { target: { value: 'dot' } })
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Local Dot' } })
  fireEvent.submit(screen.getByRole('button', { name: 'Save profile' }).closest('form')!)
  expect(screen.getByRole('status')).toHaveTextContent('Teammate profile saved.')
  expect(within(screen.getByRole('region', { name: 'Assignment' })).getByText('Local Dot')).toBeInTheDocument()
  rerender(view('second'))
  expect(screen.queryByText('Local Dot')).not.toBeInTheDocument()
  rerender(view('first', true))
  expect(screen.getByText('Lumen')).toBeInTheDocument()
  expect(screen.getByText('Unrecognized teammate')).toBeInTheDocument()
  expect(screen.queryByText('Local Dot')).not.toBeInTheDocument()
  expect(container.querySelector('.teammate-assignment img')).toBeNull()
  rerender(view('first'))
  expect(within(screen.getByRole('region', { name: 'Assignment' })).getByText('Local Dot')).toBeInTheDocument()
})
