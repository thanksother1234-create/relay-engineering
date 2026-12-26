import { Archive, ArrowRight, Boxes, Pencil, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Repository } from './domain'
import { productColors, type Product, type ProductCommand, type ProductInput } from './product-scope'
import { RepositoryPicker } from './repository-picker'

const emptyProduct: ProductInput = { name: '', description: '', color: '', repositoryIds: [] }

export function ProductManagement({ products, repositories, change, overview, demo }: {
  products: Product[]; repositories: Repository[]; change: (command: ProductCommand) => Promise<void>; overview: (id: string) => void; demo: boolean
}) {
  const [editor, setEditor] = useState<{ id?: string; values: ProductInput } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const editing = Boolean(editor)
  useEffect(() => {
    if (editing) nameInput.current?.focus()
    else if (opener.current) { opener.current.focus(); opener.current = null }
  }, [editing])

  function closeEditor() {
    setEditor(null)
  }

  async function perform(command: ProductCommand, success: string) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await change(command)
      setMessage(success)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this product. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const eligible = repositories.flatMap(repo => repo.id === undefined ? [] : [{ id: repo.id, name: repo.name }])
  const active = products.filter(product => !product.archived)
  const archived = products.filter(product => product.archived)
  const editValues = (value: Partial<ProductInput>) => setEditor(current => current && { ...current, values: { ...current.values, ...value } })
  return <div className="product-management">
    <div className="row product-actions-row"><button ref={add} className="button primary" disabled={busy || editing} onClick={event => { opener.current = event.currentTarget; setError(''); setEditor({ values: emptyProduct }) }}><Plus size={17} /> New product</button>
      {demo && <p className="muted">Demo changes last until you reload this page.</p>}
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {editor && <form className="panel product-editor" onSubmit={event => {
      event.preventDefault()
      const values = { ...editor.values, name: editor.values.name.trim(), description: editor.values.description.trim() }
      const command: ProductCommand = editor.id ? { ...values, action: 'update-product', id: editor.id } : { ...values, action: 'create-product' }
      void perform(command, editor.id ? 'Product updated.' : 'Product created.').then(saved => { if (saved) closeEditor() })
    }}>
      <h2>{editor.id ? 'Edit product' : 'New product'}</h2>
      <label className="scope-field"><span>Name</span><input ref={nameInput} required maxLength={80} value={editor.values.name} onChange={event => editValues({ name: event.target.value })} /></label>
      <label className="scope-field"><span>Description (optional)</span><textarea rows={3} maxLength={320} value={editor.values.description} onChange={event => editValues({ description: event.target.value })} /></label>
      <label className="scope-field"><span>Color (optional)</span><select value={editor.values.color} onChange={event => editValues({ color: event.target.value as ProductInput['color'] })}><option value="">Default</option>{productColors.map(color => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}</select></label>
      <p className="muted">A repository can belong to more than one product. Membership is stored in Relay.</p>
      <RepositoryPicker repositories={eligible} selected={editor.values.repositoryIds} onChange={repositoryIds => editValues({ repositoryIds })} limit={25} disabled={busy} />
      <div className="row product-actions-row"><button className="button primary" disabled={busy || !editor.values.name.trim()}>Save product</button><button type="button" className="button" disabled={busy} onClick={closeEditor}>Cancel</button></div>
    </form>}
    <div className="repository-grid">
      {active.map(product => <section className="panel product-card" key={product.id}>
        <span className="repo-icon product-dot" data-color={product.color}><Boxes size={20} /></span>
        <h2>{product.name}</h2>
        {product.description && <p className="muted">{product.description}</p>}
        <p className="muted">{product.repositoryIds.length} {product.repositoryIds.length === 1 ? 'repository' : 'repositories'}</p>
        <div className="row product-actions-row">
          <button className="button" onClick={() => overview(product.id)}>View overview <ArrowRight size={16} /></button>
          <button className="button quiet" disabled={busy || editing} onClick={event => { opener.current = event.currentTarget; setError(''); setEditor({ id: product.id, values: product }) }}><Pencil size={15} /> Edit<span className="sr-only"> {product.name}</span></button>
          <button className="button quiet" disabled={busy || editing} onClick={() => void perform({ action: 'archive-product', id: product.id }, 'Product archived.').then(saved => { if (saved) add.current?.focus() })}><Archive size={15} /> Archive<span className="sr-only"> {product.name}</span></button>
        </div>
      </section>)}
      {!active.length && <section className="panel workspace-empty"><h2>No active products</h2><p>Create a product to view delivery across a group of repositories.</p></section>}
    </div>
    {archived.length > 0 && <details className="panel product-editor"><summary>Archived products ({archived.length})</summary>
      {archived.map(product => <div className="row product-actions-row" key={product.id}><strong>{product.name}</strong><button className="button" disabled={busy || editing} onClick={() => void perform({ action: 'restore-product', id: product.id }, 'Product restored.').then(saved => { if (saved) add.current?.focus() })}><RotateCcw size={15} /> Restore<span className="sr-only"> {product.name}</span></button></div>)}
    </details>}
  </div>
}
