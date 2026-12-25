import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { MarkdownContent } from '../src/markdown'

afterEach(cleanup)

const repository = 'owner/project'
const source = 'https://github.com/owner/project/issues/6'

it('renders GitHub Markdown as headings, lists, task state, code and tables', () => {
  const body = [
    '## Requirements', '',
    'Verify the **signature** and keep the _delivery ID_.', '',
    '- [x] Validate the request',
    '- [ ] Confirm polling', '',
    '> Keep the route read-only.', '',
    '```sh', 'npm test', '```', '',
    '| Check | Result |',
    '| --- | --- |',
    '| Replay | ~~Pending~~ |',
  ].join('\n')

  const { container } = render(<MarkdownContent text={body} repository={repository} source={source} />)
  expect(screen.getByRole('heading', { name: 'Requirements', level: 3 })).toBeVisible()
  expect(container.querySelector('strong')).toHaveTextContent('signature')
  expect(container.querySelector('em')).toHaveTextContent('delivery ID')
  const tasks = screen.getAllByRole('checkbox')
  expect(tasks[0]).toBeChecked()
  expect(tasks[1]).not.toBeChecked()
  expect(tasks[1]).toBeDisabled()
  expect(container.querySelector('pre code')).toHaveTextContent('npm test')
  const table = within(screen.getByRole('region', { name: 'Markdown table' })).getByRole('table')
  expect(within(table).getByRole('columnheader', { name: 'Result' })).toBeVisible()
  expect(container.querySelector('del')).toHaveTextContent('Pending')
})

it('resolves repository links and keeps unsafe markup and automatic image requests out', () => {
  const body = [
    '[Guide](docs/checks.md)',
    '[Source section](#verification)',
    '[Unsafe](javascript:alert%281%29)',
    '[Credentials](https://wrong@github.com/owner/project)',
    '![Check screenshot](https://assets.example/screenshot.png)', '',
    '<iframe src="https://assets.example/embed"></iframe>',
  ].join('\n')

  const { container } = render(<MarkdownContent text={body} repository={repository} source={source} />)
  expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', 'https://github.com/owner/project/blob/HEAD/docs/checks.md')
  expect(screen.getByRole('link', { name: 'Source section' })).toHaveAttribute('href', source + '#verification')
  expect(screen.queryByRole('link', { name: 'Unsafe' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Credentials' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Check screenshot' })).toHaveAttribute('href', 'https://assets.example/screenshot.png')
  expect(container.querySelector('img, iframe')).toBeNull()
})
