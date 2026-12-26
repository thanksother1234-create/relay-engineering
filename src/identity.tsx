import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ClerkProvider, SignInButton, UserButton, useAuth } from '@clerk/react'
import { ExternalLink, GitFork as Github, RefreshCw } from 'lucide-react'
import type { SyncProgress } from './domain'
import { verifiedTimelineUnavailable } from './issue-activity-types'
import { RepositoryPicker } from './repository-picker'

type Request = <T = unknown>(body?: Record<string, unknown>, signal?: AbortSignal) => Promise<T>
interface Identity { configured: boolean; ready: boolean; user: string | null; request: Request }
export class WorkspaceRequestError extends Error {
  constructor(readonly status: number, message: string, readonly staleActivityScope?: string) { super(message) }
}
const workspaceOrigin = import.meta.env.VITE_RELAY_WORKSPACE_ORIGIN
const onWorkspaceOrigin = !workspaceOrigin || workspaceOrigin === window.location.origin
const publishableKey = onWorkspaceOrigin ? import.meta.env.VITE_CLERK_PUBLISHABLE_KEY : ''
const IdentityContext = createContext<Identity>({ configured: false, ready: true, user: null, request: async () => { throw new Error('Authentication is unavailable.') } })
export const useIdentity = () => useContext(IdentityContext)
function Session({ children }: { children: ReactNode }) {
  const { getToken, isLoaded, userId } = useAuth()
  const request: Request = async (body, signal) => {
    const token = await getToken()
    if (!token) throw new Error('Sign in to access the private workspace.')
    const response = await fetch('/api/workspace', {
      method: body ? 'POST' : 'GET', signal,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const value = await response.json()
    if (!response.ok) {
      const staleActivityScope = body?.action === 'issue-activity' && (response.status === 429 || response.status === 502)
        && value.code === verifiedTimelineUnavailable && typeof value.activityScope === 'string' && /^[\w-]{43}$/.test(value.activityScope)
        ? value.activityScope : undefined
      throw new WorkspaceRequestError(response.status, value.error || 'The workspace request failed.', staleActivityScope)
    }
    return value
  }
  return <IdentityContext.Provider value={{ configured: true, ready: isLoaded, user: userId || null, request }}>{children}</IdentityContext.Provider>
}
export function IdentityProvider({ children }: { children: ReactNode }) {
  return publishableKey ? <ClerkProvider publishableKey={publishableKey} signInFallbackRedirectUrl="/workspace" signUpFallbackRedirectUrl="/workspace" afterSignOutUrl="/"><Session>{children}</Session></ClerkProvider> : children
}
export function Account() {
  const { user } = useIdentity()
  return user ? <UserButton /> : null
}

export function WorkspaceAccess({ primary = false }: { primary?: boolean }) {
  const { configured, ready, user } = useIdentity()
  const className = primary ? 'button primary' : 'button'
  if (user) return <a className={className} href="/workspace">Open workspace</a>
  if (configured) return <SignInButton mode="modal" forceRedirectUrl="/workspace" signUpForceRedirectUrl="/workspace"><button className={className} disabled={!ready}>Sign in</button></SignInButton>
  if (!onWorkspaceOrigin) return <a className={className} href={new URL('/workspace', workspaceOrigin).href}>Open workspace</a>
  return null
}

interface RepositoryOption { id: number; name: string; selected: boolean }
interface Connection { authorized: boolean; installUrl?: string; repositories: RepositoryOption[]; limit: number }
export function ConnectedWorkspace({ refresh, sync }: { refresh: () => void; sync?: SyncProgress }) {
  const { user, request } = useIdentity()
  const [options, setOptions] = useState<Connection | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const callback = new URLSearchParams(window.location.search).get('github')
  const finishing = useRef<{ user: string; promise: Promise<unknown> } | null>(null)
  const applyOptions = (value: Connection) => {
    setOptions(value)
    setSelected(value.repositories.filter(repo => repo.selected).map(repo => repo.id))
  }
  const load = async () => applyOptions(await request<Connection>({ action: 'repositories' }))
  // Explicit load also provides a retry path for GitHub permission or rate-limit errors.
  useEffect(() => {
    if (!user) return
    let current = true
    if (callback === 'complete' && finishing.current?.user !== user) finishing.current = { user, promise: request({ action: 'finish' }) }
    const complete = callback === 'complete' && finishing.current?.user === user ? finishing.current.promise : Promise.resolve()
    complete.then(() => {
      if (!current) return
      if (callback === 'complete') {
        window.history.replaceState(window.history.state, '', '/integrations')
        refresh()
      }
      return request<Connection>({ action: 'repositories' })
    }).then(value => { if (current && value) applyOptions(value) }).catch((error: Error) => { if (current) setError(error.message) })
    return () => { current = false }
    // A change in principal, not a new render, invalidates repository access.
  }, [user])
  const operate = async (run: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await run() } catch (reason) { setError(reason instanceof Error ? reason.message : 'The request failed. Try again.') } finally { setBusy(false) }
  }
  const connect = () => operate(async () => {
    const { url } = await request<{ url: string }>({ action: 'authorize' })
    window.location.assign(url)
  })
  return <section className="panel preferences"><div className="panel-head"><div><h2><Github size={19} /> GitHub App</h2><p>Read-only repository synchronization with per-user access checks.</p></div></div>
    <div className="integration-body">
      {user && <>
        {callback === 'failed' && <p role="alert" className="notice">GitHub authorization did not finish. Start the connection again.</p>}
        <div className="row">
          {options?.installUrl && <a className="button" href={options.installUrl}><Github size={17} /> Install GitHub App <ExternalLink size={14} /></a>}
          <button className="button primary" disabled={busy} onClick={() => void connect()}><Github size={17} />{options?.authorized ? 'Reauthorize GitHub' : 'Connect GitHub'}</button>
          <button className="button" disabled={busy} onClick={() => void operate(load)}><RefreshCw size={16} /> Reload repositories</button>
        </div>
        {options?.authorized && <><h3>Authorized repositories</h3>
          {!options.repositories.length && <p className="muted">Install the GitHub App for at least one repository, then reload the list.</p>}
          <form onSubmit={event => {
            event.preventDefault()
            void operate(async () => { await request({ action: 'select', repositoryIds: selected }); refresh(); await load() })
          }}>
            <p className="muted">Up to {options.limit} repositories per workspace. Relay synchronizes one repository at a time.</p>
            <RepositoryPicker repositories={options.repositories} selected={selected} onChange={setSelected} limit={options.limit} disabled={busy} />
            <button className="button primary" disabled={busy || !options.repositories.length}>{busy ? 'Working…' : 'Save selection and sync'}</button>
          </form>
          {sync && <p role="status" className="muted">{sync.ready} of {sync.total} repositories synchronized.{sync.active ? ` Syncing ${sync.active}.` : ''}{sync.failed ? ` ${sync.failed} awaiting retry.` : ''}</p>}
          <div className="row"><button className="button" disabled={busy} onClick={() => void operate(async () => { await request({ action: 'sync' }); refresh() })}><RefreshCw size={16} /> Sync now</button></div>
        </>}
        <button className="button justify-self-start" disabled={busy} onClick={() => {
          if (window.confirm('Disconnect GitHub and delete this workspace’s synchronized data and attribution notes?')) void operate(async () => { await request({ action: 'disconnect' }); refresh(); await load() })
        }}>Disconnect GitHub</button>
      </>}
      {error && <p className="notice" role="alert">{error}</p>}
    </div></section>
}
