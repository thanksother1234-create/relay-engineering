// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('preserves legacy records on replay and grants only the product operations to the configured runtime', async () => {
  const database = new PGlite()
  try {
    const [schema, migration] = await Promise.all([
      readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'),
      readFile(new URL('../server/migrations/001-products.sql', import.meta.url), 'utf8'),
    ])
    await database.exec(schema)
    await database.exec(`
      CREATE ROLE "fixture-app-runtime" LOGIN;
      GRANT USAGE ON SCHEMA public TO "fixture-app-runtime";
      GRANT SELECT, UPDATE ON relay_connection, relay_repository TO "fixture-app-runtime";
      INSERT INTO relay_connection (user_id,grant_id,github_user_id,token_envelope,expires_at)
        VALUES ('fixture-owner','11111111-2222-3333-4444-555555555555',42,'fixture-envelope','2027-01-01T00:00Z');
      INSERT INTO relay_repository (user_id,repository_id,installation_id,full_name,revision,snapshot,synchronized_at)
        VALUES ('fixture-owner',11,31,'fixture/selected',3,'{"items":[]}','2026-12-25T12:00Z');
      INSERT INTO relay_classification (user_id,repository_id,work_key,note)
        VALUES ('fixture-owner',11,'fixture/selected:issue:#1','Fixture attribution');
    `)
    const legacyRows = () => database.query(`
      SELECT c.grant_id, c.token_envelope, r.repository_id, r.installation_id, r.full_name, r.revision, r.snapshot, a.note
      FROM relay_connection c JOIN relay_repository r USING (user_id) JOIN relay_classification a USING (user_id, repository_id)
    `)
    const before = (await legacyRows()).rows

    await expect(database.exec(migration)).rejects.toThrow('Set relay.product_runtime_role to the existing runtime login')
    await database.exec('ROLLBACK')
    expect((await database.query("SELECT to_regclass('public.relay_product') AS table_name")).rows).toEqual([{ table_name: null }])

    await database.query("SELECT set_config('relay.product_runtime_role', $1, false)", ['fixture-app-runtime'])
    await database.exec(migration)
    const grants = async () => (await database.query(`
      SELECT table_name, privilege_type, is_grantable FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='fixture-app-runtime'
        AND table_name IN ('relay_product','relay_product_repository') ORDER BY table_name, privilege_type
    `)).rows
    const expectedGrants = [
      ['relay_product', 'INSERT'], ['relay_product', 'SELECT'], ['relay_product', 'UPDATE'],
      ['relay_product_repository', 'DELETE'], ['relay_product_repository', 'INSERT'], ['relay_product_repository', 'SELECT'],
    ].map(([table_name, privilege_type]) => ({ table_name, privilege_type, is_grantable: 'NO' }))
    expect(await grants()).toEqual(expectedGrants)

    await database.exec('SET ROLE "fixture-app-runtime"')
    expect((await database.query('SELECT repository_id FROM relay_repository')).rows).toEqual([{ repository_id: 11 }])
    const { rows: [product] } = await database.query<{ id: string }>("INSERT INTO relay_product(user_id,name) VALUES ('fixture-owner','Original') RETURNING id")
    await database.query("UPDATE relay_product SET name='Renamed' WHERE id=$1", [product.id])
    await database.query("INSERT INTO relay_product_repository(user_id,product_id,repository_id) VALUES ('fixture-owner',$1,11)", [product.id])
    const members = () => database.query('SELECT repository_id FROM relay_product_repository WHERE product_id=$1', [product.id])
    expect((await members()).rows).toEqual([{ repository_id: 11 }])
    await database.query('DELETE FROM relay_product_repository WHERE product_id=$1', [product.id])
    expect((await members()).rows).toEqual([])
    for (const statement of ['DELETE FROM relay_product', 'UPDATE relay_product_repository SET repository_id=11', 'CREATE TABLE public.runtime_probe(id integer)', 'SELECT * FROM relay_classification']) {
      await expect(database.query(statement)).rejects.toThrow(/permission denied/)
    }
    await database.exec('RESET ROLE')

    await database.exec(migration)
    expect(await grants()).toEqual(expectedGrants)
    expect((await legacyRows()).rows).toEqual(before)
    expect((await database.query('SELECT name FROM relay_product WHERE id=$1', [product.id])).rows).toEqual([{ name: 'Renamed' }])
  } finally {
    await database.close()
  }
}, 15000)
