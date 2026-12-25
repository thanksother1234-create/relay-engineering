import type { Repository, Snapshot } from './domain'

export const productColors = ['indigo', 'teal', 'amber', 'rose', 'slate'] as const
export type ProductColor = typeof productColors[number]
export interface ProductInput {
  name: string
  description: string
  color: ProductColor | ''
  repositoryIds: number[]
}
export interface Product extends ProductInput { id: string; archived: boolean }
export type ProductCommand = ({ action: 'create-product' } & ProductInput)
  | ({ action: 'update-product'; id: string } & ProductInput)
  | { action: 'archive-product' | 'restore-product'; id: string }

export const unassignedScope = 'unassigned'

export function repositoriesInProduct(repositories: Repository[], products: Product[], scope: string) {
  const active = products.filter(product => !product.archived)
  if (!scope) return repositories
  if (scope === unassignedScope) {
    const assigned = new Set(active.flatMap(product => product.repositoryIds))
    return repositories.filter(repo => repo.id === undefined || !assigned.has(repo.id))
  }
  const assigned = new Set(active.find(product => product.id === scope)?.repositoryIds)
  return repositories.filter(repo => repo.id !== undefined && assigned.has(repo.id))
}

export function scopedSnapshot(snapshot: Snapshot, repositories: Repository[]) {
  if (snapshot.repositories === repositories) return snapshot
  const names = new Set(repositories.map(repo => repo.name))
  const dates = repositories.flatMap(repo => repo.synchronizedAt ? [repo.synchronizedAt] : []).sort()
  return {
    ...snapshot,
    repositories,
    items: snapshot.items.filter(item => names.has(item.repo)),
    activity: snapshot.activity.filter(event => event.repo && names.has(event.repo)),
    warnings: repositories.flatMap(repo => repo.warnings || []),
    asOf: dates[0] || snapshot.asOf,
  }
}
