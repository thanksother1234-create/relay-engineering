import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ClerkProvider, SignInButton, UserButton, useAuth } from '@clerk/react'
import { ExternalLink, GitFork as Github, RefreshCw } from 'lucide-react'

type Request = <T = unknown>(body?: Record<string, unknown>) => Promise<T>
interface Identity { configured: boolean; user: string | null; request: Request }
const workspaceOrigin = import.meta.env.VITE_RELAY_WORKSPACE_ORIGIN
const onWorkspaceOrigin = !workspaceOrigin || workspaceOrigin === window.location.origin
const publishableKey = onWorkspaceOrigin ? import.meta.env.VITE_CLERK_PUBLISHABLE_KEY : ''
const IdentityContext = createContext<Identity>({ configured: false, user: null, request: async () => { throw new Error('Authentication is unavailable.') } })
export const useIdentity = () => useContext(IdentityContext)
function Session({ children }: { children: ReactNode }) {
  const { getToken, userId } = useAuth()
  const request: Request = async body => {
    const token = await getToken()
    if (!token) throw new Error('Sign in to access the private workspace.')
    const response = await fetch('/api/workspace', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const value = await response.json()
    if (!response.ok) throw new Error(value.error || 'The workspace request failed.')
    return value
  }
  return <IdentityContext.Provider value={{ configured: true, user: userId || null, request }}>{children}</IdentityContext.Provider>
}
export function IdentityProvider({ children }: { children: ReactNode }) {
  return publishableKey ? <ClerkProvider publishableKey={publishableKey} signInFallbackRedirectUrl="/integrations" afterSignOutUrl="/"><Session>{children}</Session></ClerkProvider> : children
}
export function Account({ connected, openSettings }: { connected: boolean; openSettings: () => void }) {
  const { user } = useIdentity()
  return user ? <UserButton /> : <button className="avatar profile" title="Profile and settings" aria-label="Profile and settings" onClick={openSettings}>{connected ? 'GH' : 'JD'}</button>
}

interface RepositoryOption { id: number; name: string; selected: boolean }
interface Connection { authorized: boolean; installUrl?: string; repositories: RepositoryOption[]; needsSync?: boolean }
export function ConnectedWorkspace({ connected, setWorkspace, refresh }: { connected: boolean; setWorkspace: (value: 'demo' | 'connected') => void; refresh: () => void }) {
  const { configured, user, request } = useIdentity()
  const [options, setOptions] = useState<Connection | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const callback = new URLSearchParams(window.location.search).get('github')
  const finishing = useRef<{ user: string; promise: Promise<unknown> } | null>(null)
  const load = async () => setOptions(await request<Connection>({ action: 'repositories' }))
  // Explicit load also provides a retry path for GitHub permission or rate-limit errors.
  useEffect(() => {
    if (!user) return
    let current = true
    if (callback === 'complete' && finishing.current?.user !== user) finishing.current = { user, promise: request({ action: 'finish' }) }
    const complete = callback === 'complete' && finishing.current?.user === user ? finishing.current.promise : Promise.resolve()
    complete.then(() => {
      if (callback === 'complete') window.history.replaceState(window.history.state, '', '/integrations')
      return request<Connection>({ action: 'repositories' })
    }).then(value => { if (current) setOptions(value) }).catch((error: Error) => { if (current) setError(error.message) })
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
      {!configured && (onWorkspaceOrigin ? <p className="notice">This deployment is running the public demo. GitHub connection becomes available when the operator configures Clerk, Neon and the GitHub App.</p> : <a className="button primary justify-self-start" href={new URL('/integrations', workspaceOrigin).href}><Github size={17} /> Open private workspace <ExternalLink size={14} /></a>)}
      {configured && !user && <SignInButton mode="modal"><button className="button primary"><Github size={17} /> Sign in to connect GitHub</button></SignInButton>}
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
            const repositoryIds = new FormData(event.currentTarget).getAll('repositories').map(Number)
            void operate(async () => { await request({ action: 'select', repositoryIds }); await load(); setWorkspace('connected'); refresh() })
          }}>
            <p className="muted">Up to four repositories per workspace.</p><fieldset key={options.repositories.map(repository => `${repository.id}=${repository.selected}`).join(',')}><legend>Select repositories to synchronize</legend>{options.repositories.map(repository => <label className="repo-option" key={repository.id}><input type="checkbox" name="repositories" value={repository.id} defaultChecked={repository.selected} />{repository.name}</label>)}</fieldset>
            <button className="button primary" disabled={busy || !options.repositories.length}>{busy ? 'Working…' : 'Save selection and sync'}</button>
          </form>
          <div className="row"><button className="button" disabled={busy} onClick={() => void operate(async () => { await request({ action: 'sync' }); refresh(); await load() })}><RefreshCw size={16} /> Sync now</button></div>
        </>}
        <button className="button justify-self-start" disabled={busy} onClick={() => {
          if (window.confirm('Disconnect GitHub and delete this workspace’s synchronized data and attribution notes?')) void operate(async () => { await request({ action: 'disconnect' }); setWorkspace('demo'); await load() })
        }}>Disconnect GitHub</button>
      </>}
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="row"><button className="button" aria-pressed={!connected} onClick={() => setWorkspace('demo')}>Demo workspace</button>{options?.authorized && <button className="button" aria-pressed={connected} onClick={() => setWorkspace('connected')}>Private workspace</button>}</div>
    </div></section>
}
