import { attachDatabasePool } from '@vercel/functions'
import pg from 'pg'

let database: pg.Pool | undefined
export function pool() {
  if (!database) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing')
    database = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 5000, statement_timeout: 8000 })
    attachDatabasePool(database)
  }
  return database
}

export async function transaction<T>(work: (client: pg.PoolClient) => Promise<T>) {
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
