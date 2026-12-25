import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from '../src/dashboard'
import { demo } from '../src/demo'

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', '') } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open') } },
  })
})
afterEach(cleanup)
it('opens delivery details and preserves a backlog filter', () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/demo/backlog?stage=Blocked']}><Dashboard demoSnapshot={demo} /></MemoryRouter></QueryClientProvider>)
  const filter = screen.getByRole('combobox', { name: 'Status' })
  expect(filter).toHaveValue('Blocked')
  fireEvent.click(screen.getByRole('button', { name: /PLAT-142/ }))
  const detail = screen.getByRole('dialog')
  expect(within(detail).getByRole('heading', { name: 'Activity & audit' })).toBeVisible()
  fireEvent.click(within(detail).getByRole('button', { name: 'Close dialog' }))
  expect(filter).toHaveValue('Blocked')
})
