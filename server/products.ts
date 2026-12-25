import type { PoolClient } from 'pg'
import { productColors, type Product, type ProductColor, type ProductInput } from '../src/product-scope.js'
import { HttpError } from './security.js'

export function productId(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, 'Choose a valid product.')
  }
  return value
}

export function productInput(body: Record<string, unknown>): ProductInput {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const description = body.description === undefined ? '' : typeof body.description === 'string' ? body.description.trim() : null
  const color = body.color ?? ''
  const repositoryIds = body.repositoryIds
  if (!name || name.length > 80 || description === null || description.length > 320) throw new HttpError(400, 'Enter a product name up to 80 characters and a description up to 320.')
  if (color !== '' && !productColors.some(entry => entry === color)) throw new HttpError(400, 'Choose a supported product color.')
  if (!Array.isArray(repositoryIds) || repositoryIds.length > 25 || repositoryIds.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(repositoryIds).size !== repositoryIds.length) {
    throw new HttpError(400, 'Choose unique selected repositories for this product.')
  }
  return { name, description, color: color as ProductInput['color'], repositoryIds }
}

export async function readProducts(client: PoolClient, user: string, permitted: number[]): Promise<Product[]> {
  const { rows } = await client.query<{ id: string; name: string; description: string | null; color: ProductColor | null; archived: boolean; repository_ids: string[] }>(`
    SELECT p.id, p.name, p.description, p.color, p.archived_at IS NOT NULL AS archived,
      ARRAY(SELECT m.repository_id::text FROM relay_product_repository m
        WHERE m.user_id=p.user_id AND m.product_id=p.id AND m.repository_id=ANY($2::bigint[]) ORDER BY m.repository_id) AS repository_ids
    FROM relay_product p WHERE p.user_id=$1 ORDER BY p.archived_at NULLS FIRST, lower(p.name), p.id`, [user, permitted])
  return rows.map(row => ({ id: row.id, name: row.name, description: row.description ?? '', color: row.color ?? '', archived: row.archived, repositoryIds: row.repository_ids.map(Number) }))
}

export async function writeProduct(client: PoolClient, user: string, id: string | null, input: ProductInput) {
  const fields = [user, input.name, input.description || null, input.color || null]
  const { rows: [product] } = id
    ? await client.query<{ id: string }>(`UPDATE relay_product SET name=$2,description=$3,color=$4 WHERE user_id=$1 AND id=$5 AND archived_at IS NULL RETURNING id`, [...fields, id])
    : await client.query<{ id: string }>(`INSERT INTO relay_product (user_id,name,description,color) VALUES ($1,$2,$3,$4) RETURNING id`, fields)
  if (!product) throw new HttpError(404, 'Active product unavailable.')
  await client.query('DELETE FROM relay_product_repository WHERE user_id=$1 AND product_id=$2 AND NOT (repository_id=ANY($3::bigint[]))', [user, product.id, input.repositoryIds])
  await client.query(`INSERT INTO relay_product_repository (user_id,product_id,repository_id)
    SELECT $1,$2,repository_id FROM relay_repository WHERE user_id=$1 AND repository_id=ANY($3::bigint[])
    ON CONFLICT DO NOTHING`, [user, product.id, input.repositoryIds])
  return { id: product.id }
}

export async function setProductArchived(client: PoolClient, user: string, id: string, archived: boolean) {
  const result = await client.query(`UPDATE relay_product SET archived_at=CASE WHEN $3::boolean THEN COALESCE(archived_at,now()) ELSE NULL END
    WHERE user_id=$1 AND id=$2`, [user, id, archived])
  if (!result.rowCount) throw new HttpError(404, 'Product unavailable.')
  return { id }
}
