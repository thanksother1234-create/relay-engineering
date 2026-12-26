import type { ComponentProps } from 'react'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const gfm = [remarkGfm]

function ExternalLink({ href, title, children }: ComponentProps<'a'>) {
  return href
    ? <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>
    : <span>{children}</span>
}

const components: Components = {
  a: ExternalLink,
  img: ({ alt, src, title }) => <ExternalLink href={src} title={title}>{alt || 'Open attachment'}</ExternalLink>,
  input: ({ checked }) => <input type="checkbox" aria-label="Task status" checked={Boolean(checked)} disabled readOnly />,
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => <div className="markdown-table" role="region" aria-label="Markdown table" tabIndex={0}><table>{children}</table></div>,
}

export function MarkdownContent({ text, repository, source }: { text: string; repository: string; source?: string }) {
  const fileBase = /^[\w.-]+\/[\w.-]+$/.test(repository) ? `https://github.com/${repository}/blob/HEAD/` : undefined
  const safeSource = source?.startsWith('https://github.com/') ? source : undefined
  return <div className="markdown-content">
    <Markdown
      skipHtml
      remarkPlugins={gfm}
      components={components}
      urlTransform={value => {
        const url = defaultUrlTransform(value)
        if (!url) return undefined
        try {
          const destination = new URL(url, url.startsWith('#') ? safeSource : fileBase)
          if ((destination.protocol === 'https:' || destination.protocol === 'http:' || destination.protocol === 'mailto:') && !destination.username && !destination.password) {
            return destination.href
          }
        } catch {
          return undefined
        }
      }}
    >{text}</Markdown>
  </div>
}
