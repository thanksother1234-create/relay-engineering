import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import Dashboard from './dashboard'
import { IdentityProvider } from './identity'
import './styles.css'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })
createRoot(document.getElementById('root')!).render(
  <StrictMode><IdentityProvider><QueryClientProvider client={queryClient}><BrowserRouter><Dashboard /></BrowserRouter></QueryClientProvider></IdentityProvider></StrictMode>,
)
