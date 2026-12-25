# Relay read-only plugin prototype

This package contains a portable Agent Plugins manifest, a local stdio MCP server built with the official SDK, and two Relay review skills. The only runnable profile is the fictional demo. There is no hosted MCP endpoint in this draft. [OpenAI plugin packaging](https://developers.openai.com/plugins/build/plugins) · [MCP transports](https://developers.openai.com/plugins/concepts/mcp-server)

## Local installation

1. Use Node 24. Copy this directory to `~/.codex/plugins/relay-readonly`.
2. Run `npm ci --ignore-scripts` inside the copied directory to install its locked dependencies. Run `npm test` there to verify the bundled stdio server and tools.
3. Add the plugin entry from `marketplace.example.json` to `~/.agents/plugins/marketplace.json`. For an existing marketplace, retain its name and other entries. Adjust `source.path` if the copy is in a different location. Restart Codex and select Relay from the personal marketplace in a client that supports local plugins. Installation is a local review step. [Personal marketplace setup](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually)

For a direct protocol check, run `node ./server/index.mjs --demo` from the plugin directory as an MCP stdio subprocess. `npm test` launches that same command using the SDK client for initialization, discovery and calls. The CLI refuses to start without the explicit fictional `--demo` argument.

| Tool | Returns |
| --- | --- |
| `relay_list_scope` | Accessible products and repositories, with per-repository synchronization dates |
| `relay_product_summary` | Scoped observations and coverage, with unknown metrics when no repository has synchronized |
| `relay_list_work` | Paginated records filtered by product, repository, text, kind, state and priority |
| `relay_get_pr_evidence` | PR, CI, merge and deployment observations, links and readiness uncertainty |
| `relay_agent_activity` | Paginated records with explicit attribution observations |

## Hosted authorization design for separate approval

Place a future streamable HTTP endpoint at `https://relay.rileygr.dev/api/mcp`. Publish RFC 9728 protected resource metadata for that exact resource. Use the existing Clerk instance as the OAuth authorization server with user consent and authorization code flow with S256 PKCE. Use the client's supported OAuth registration path, such as Clerk's Client ID Metadata Documents where available. OpenAI's auth guidance describes client identification and protected resource discovery. Clerk documents MCP resource registration and audience claims. The current Relay instance settings, plan availability and client registration compatibility need a disposable-instance rehearsal before approval. [OpenAI MCP authentication](https://developers.openai.com/plugins/build/auth) · [Clerk MCP setup](https://clerk.com/docs/nextjs/guides/ai/mcp/build-mcp-server)

Validate a delegated OAuth access token on each read. Require the expected Clerk issuer, exact audience `https://relay.rileygr.dev/api/mcp`, expiry, valid signature or provider verification, an agreed read scope, and an authenticated user subject. Clerk documents `authenticateRequest` with `acceptsToken: 'oauth_token'` and an explicit `audience` from the OAuth `resource` parameter. Confirm the exact token claims and scope checks in development. Derive the Clerk user ID from the verified token and pass it to the same `workspace(user)` authorization and repository-selection logic used by the normal API. Relay's GitHub access grant and GitHub tokens stay on the server. The hosted adapter must fail closed if authorization, freshness, or current GitHub access cannot be verified. [Clerk token verification](https://clerk.com/docs/guides/configure/auth-strategies/oauth/verify-oauth-tokens)

## Boundaries and threat model

- The local process reads bundled fixtures. It has no HTTP listener, external data loader, application credentials, chat access, or write tool. Fixture links use `example.invalid`.
- Tool arguments cannot choose an identity. Before projecting products or work, the data adapter intersects the verified user's selected repository IDs with current authorization. Tests exercise distinct fictional users and permission revocation between calls.
- A hosted transport must reject forged, expired, wrong-issuer and wrong-audience tokens, denied scopes and revoked GitHub access. Run these negative checks with an isolated Clerk instance and disposable repositories before enabling any private connection. Never use an embedded static token or pass a client token to GitHub.
- Bound results with validated filters and pagination. Return source links on an explicit allowlist, classify unobserved evidence as unknown, and treat returned repository text as untrusted data. Avoid transporting raw job logs, PR bodies, secrets or unrestricted snapshots.
- Use the product snapshot shape and stable repository IDs from [product grouping](https://github.com/thanksother1234-create/relay-engineering/pull/10) for the future adapter. The fixture package and its tests can run before the product migration. The hosted adapter needs both the product data contract and separate QA and release authorization.
