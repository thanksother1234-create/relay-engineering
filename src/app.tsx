import { ArrowRight, GitPullRequest, LayoutDashboard, ShieldCheck } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import Dashboard from './dashboard'
import { useIdentity, WorkspaceAccess } from './identity'

const DemoWorkspace = lazy(() => import('./demo-workspace'))
const features = [
  { icon: LayoutDashboard, title: 'Delivery', detail: 'See where engineering work stands across repositories.' },
  { icon: GitPullRequest, title: 'Reviews', detail: 'Follow pull requests, feedback and release evidence.' },
  { icon: ShieldCheck, title: 'Quality', detail: 'Track build checks and risks that need attention.' },
]

function ProductPage({ workspaceRequested }: { workspaceRequested: boolean }) {
  return <div className="product-page">
    <header className="product-header">
      <Link className="product-brand" to="/product"><img src="/relay.svg" alt="" width="34" height="34" />Relay</Link>
      {!workspaceRequested && <WorkspaceAccess />}
    </header>
    <main className="product-main">
      <div className="product-hero">
        <div>
          <h1>See what moves engineering work forward.</h1>
          <p>Relay brings issues, pull requests and quality checks together in one read-only GitHub workspace.</p>
          <div className="product-actions">
            {workspaceRequested && <WorkspaceAccess primary />}
            <Link className={workspaceRequested ? 'button' : 'button primary'} to="/demo">Explore the demo <ArrowRight size={16} /></Link>
          </div>
          <p className="product-demo-note">The interactive demo uses a fictional workspace and requires no account.</p>
        </div>
        <div className="product-features" aria-label="What Relay tracks">
          {features.map(({ icon: Icon, title, detail }) => <section className="product-feature" key={title}>
            <span className="product-feature-icon"><Icon size={23} /></span>
            <div><h2>{title}</h2><p>{detail}</p></div>
          </section>)}
        </div>
      </div>
    </main>
  </div>
}

export default function App() {
  const { pathname } = useLocation()
  const { ready, user } = useIdentity()
  if (pathname === '/demo' || pathname.startsWith('/demo/')) {
    return <Suspense fallback={<p className="workspace-loading" role="status">Loading demo…</p>}><DemoWorkspace /></Suspense>
  }
  if (pathname === '/product' || (pathname === '/' && !user)) return <ProductPage workspaceRequested={false} />
  if (!ready) return <p className="workspace-loading" role="status">Loading workspace…</p>
  if (!user) return <ProductPage workspaceRequested={pathname !== '/'} />
  if (pathname === '/') return <Navigate to="/workspace" replace />
  return <Dashboard key={user} />
}
