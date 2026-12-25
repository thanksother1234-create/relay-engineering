import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { fixtureReader } from './fixtures.mjs'
import { createRelayServer } from './relay.mjs'

if (process.argv.length !== 3 || process.argv[2] !== '--demo') {
  console.error('This local Relay plugin requires the explicit fictional --demo mode.')
  process.exitCode = 1
} else {
  serveStdio(() => createRelayServer(fixtureReader({ principal: () => 'demo-reader' })))
}
