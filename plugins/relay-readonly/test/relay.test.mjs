import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { fixtureReader } from '../server/fixtures.mjs'
import { createRelayServer } from '../server/relay.mjs'
import manifest from '../plugin.json' with { type: 'json' }
import mcp from '../mcp.json' with { type: 'json' }

const expectedTools = ['relay_agent_activity', 'relay_get_pr_evidence', 'relay_list_scope', 'relay_list_work', 'relay_product_summary']
const root = fileURLToPath(new URL('../', import.meta.url))
const info = { name: 'relay-protocol-test', version: '0.1.0' }

function tool(client, name, args = {}) {
  return client.callTool({ name, arguments: args })
}

test('the packaged stdio server advertises five validated read-only tools and paginates the demo', async t => {
  assert.equal(manifest.name, 'relay-readonly')
  const server = mcp.mcpServers.relay
  assert.equal(server.type, 'stdio')
  assert.equal(server.cwd, '${PLUGIN_ROOT}')
  assert.equal(server.command, 'node')
  const client = new Client(info)
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({ command: process.execPath, cwd: root, args: server.args }))
  const list = await client.listTools()
  assert.deepEqual(list.tools.map(entry => entry.name).sort(), expectedTools)
  assert.ok(list.tools.every(entry => entry.annotations.readOnlyHint && entry.inputSchema.type === 'object'))
  const summary = (await tool(client, 'relay_product_summary')).structuredContent
  assert.equal(summary.mode, 'fictional-demo')
  assert.equal(summary.coverage.selected, 4)
  assert.equal(summary.coverage.observed, 3)
  assert.equal(summary.metrics.observedWorkItems, 4)
  const waiting = (await tool(client, 'relay_product_summary', { repositoryId: 13 })).structuredContent
  assert.equal(waiting.metrics, null)
  assert.equal(waiting.asOf, null)
  const first = (await tool(client, 'relay_list_work', { productId: 'service-operations', limit: 1, kind: 'pull' })).structuredContent
  const second = (await tool(client, 'relay_list_work', { productId: 'service-operations', limit: 1, offset: first.nextOffset, kind: 'pull' })).structuredContent
  assert.equal(first.items[0].id, '#6')
  assert.equal(second.items[0].id, '#8')
  assert.equal(second.nextOffset, null)
  const filtered = (await tool(client, 'relay_list_work', { state: 'closed', priority: 'Medium', query: 'build' })).structuredContent
  assert.deepEqual(filtered.items.map(item => item.id), ['#8'])
  const evidence = (await tool(client, 'relay_get_pr_evidence', { repositoryId: 11, number: 6 })).structuredContent
  assert.equal(evidence.ci, 'Passed')
  assert.equal(evidence.releaseReadiness, 'unknown')
  assert.match(evidence.evidence[0].source, /^https:\/\/example\.invalid\//)
  const activity = (await tool(client, 'relay_agent_activity', { repositoryId: 12 })).structuredContent
  assert.equal(activity.items[0].attribution, 'Explicit repository label · agent:dot')
})

test('tool inputs cannot pick an identity, read revoked records, or expose another workspace', async t => {
  let actor = null
  let grants = [11, 12, 13, 14, 21]
  const server = createRelayServer(fixtureReader({ principal: () => actor, authorizedIds: () => grants }))
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client(info)
  t.after(async () => { await client.close(); await server.close() })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  assert.equal((await tool(client, 'relay_list_scope')).isError, true)
  actor = 'demo-reader'
  assert.equal((await tool(client, 'relay_get_pr_evidence', { repositoryId: 21, number: 1 })).isError, true)
  const scope = (await tool(client, 'relay_list_scope')).structuredContent
  assert.deepEqual(scope.repositories.map(item => item.id), [11, 12, 13, 14])
  assert.deepEqual(scope.products.map(product => product.id), ['service-operations', 'shared-tooling'])
  grants = [11, 13, 14, 21]
  assert.equal((await tool(client, 'relay_get_pr_evidence', { repositoryId: 12, number: 8 })).isError, true)
  const revoked = (await tool(client, 'relay_list_scope')).structuredContent
  assert.deepEqual(revoked.products.find(product => product.id === 'shared-tooling').repositoryIds, [13])
  actor = 'other-reader'
  assert.equal((await tool(client, 'relay_product_summary', { productId: 'service-operations' })).isError, true)
  const own = (await tool(client, 'relay_list_scope')).structuredContent
  assert.deepEqual(own.repositories.map(item => item.id), [21])
  for (const args of [{ limit: 51 }, { offset: -1 }, { userId: 'demo-reader' }]) {
    const invalid = await tool(client, 'relay_list_work', args).catch(() => ({ isError: true }))
    assert.equal(invalid.isError, true)
  }
  const write = await tool(client, 'relay_merge_pull', {}).catch(() => ({ isError: true }))
  assert.equal(write.isError, true)
})

test('the local process requires explicit demo mode', () => {
  const processResult = spawnSync(process.execPath, ['./server/index.mjs'], { cwd: root, encoding: 'utf8', timeout: 5000 })
  assert.equal(processResult.status, 1)
  assert.equal(processResult.stdout, '')
  assert.match(processResult.stderr, /explicit fictional --demo mode/)
})
