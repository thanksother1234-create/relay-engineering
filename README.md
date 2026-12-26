# Relay · Engineering Operations

Relay is a portfolio control center for engineering delivery, quality evidence and AI-agent activity. The anonymous demo uses the fictional Northstar Engineering workspace and works without sign-in or infrastructure secrets.

- [Public source](https://github.com/thanksother1234-create/relay-engineering)
- [Product page](https://relay-engineering.vercel.app)
- [Interactive demo](https://relay-engineering.vercel.app/demo)
- [Private workspace sign-in](https://relay.rileygr.dev/integrations)
- [Architecture, risk register and architecture decisions](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Requirements, backlog and verification](docs/delivery.md)

## Local development

Use Node 24 and npm. Start the demo with `npm ci` and `npm run dev`. Use `npx vercel dev` for the server routes. Copy [.env.example](.env.example) to a local ignored environment file for the private workspace. Browser variables use the `VITE_` prefix. Only the Clerk publishable key belongs there. The Vercel Marketplace integration also sets `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, which Relay recognizes by name in builds and server authentication.

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

## Register the GitHub App

The [Relay GitHub App](https://github.com/settings/apps/agentic-ai-relay-engineering) is registered for the portfolio owner. To register a separate copy, open **Settings → Developer settings → GitHub Apps → New GitHub App**. The public demo stays on the Vercel alias. GitHub authorization, Clerk sign-in and the workspace API use the separate workspace origin. For a separate deployment, update these three integration URLs and `APP_ORIGIN` to its exact HTTPS workspace origin.

| Setting | Value |
| --- | --- |
| Homepage | `https://relay-engineering.vercel.app` |
| Authorization callback URL | `https://relay.rileygr.dev/api/github-callback` with exact matching |
| Setup URL | `https://relay.rileygr.dev/integrations` |
| Webhook URL | `https://relay.rileygr.dev/api/github-webhook` |
| Expire user authorization tokens | Enabled |
| Request user authorization during installation | Disabled. Relay starts its own PKCE flow. |
| Redirect on repository changes | Optional. Relay independently verifies current access. |
| Repository permissions | **Read-only** Metadata, Issues, Pull requests, Contents, Checks, Deployments, and Actions |
| Account and organization permissions | None |
| Installation scope | Own account for initial rehearsal. Choose any account when external installation is intended. |

Generate a client secret and a private key in the GitHub App settings. Base64-encode the original PEM as a single value for `GITHUB_APP_PRIVATE_KEY_BASE64`. Create a separate random 32-byte base64 encryption key. Keep server values in the Vercel environment settings and use matching URLs in Clerk's production configuration.

Create a Clerk application and a Neon database. Run [the schema](server/schema.sql) and [the product migration](server/migrations/001-products.sql) on a disposable branch with a migration-role connection. Use a pooled connection for the runtime and grant its database role only the table access it needs. Follow the [products rollout checklist](docs/products.md) before migrating a live database. The demo deployment works without private workspace configuration.

1. Open **Integrations** and sign in. Select **Install GitHub App** and choose only the repositories Relay should read.
2. Select **Connect GitHub** and finish authorization. Relay verifies the linked user and their current installation permissions using GitHub.
3. Search or select repositories up to the workspace limit (25 by default), then choose **Save selection and sync**. Relay imports one repository at a time while the workspace is open. Integrations shows progress and repositories awaiting retry. **Sync now** requests the next eligible repository within the server cooldown and rate limit.
4. Select **Disconnect GitHub** to clear imported data, local notes, product memberships and Relay's access grant. Product names and descriptions are retained for the workspace owner. GitHub installation control remains in GitHub settings. Reauthorization is required after the short-lived user grant expires.

Open **Manage products** in the sidebar workspace card to create a group from selected repositories. A repository can belong to several products. Use **Product** beside **Repository** in the header to scope the workspace to a product or to **Unassigned**. Product membership is stored in Relay and requires no GitHub write permissions.

Start with polling. After verifying the HTTPS webhook endpoint, set `GITHUB_WEBHOOK_SECRET`, set `GITHUB_WEBHOOK_ENABLED=true`, and activate the webhook in GitHub. Subscribe to installation/repository changes, issues, pull requests, pull request reviews, checks, deployments, and pushes. The route verifies the raw body signature, records the delivery once, and marks repositories due for polling. The next authorized poll still checks user and repository access. Treat incoming events as invalidation signals. They do not write data to GitHub or count as delivery evidence.

## CI and agent evidence

**Relay CI** runs lint, strict type checking, unit and component tests, the production build, and Playwright. The workflow token has read-only repository access. It publishes a run summary with verifiable checks and keeps browser results for failed runs.

**CI evidence assistant** is an optional manual workflow on `main`. It records conclusions for a completed Relay CI run. To add an OpenAI-assisted assessment, set the repository variable `RELAY_CI_ASSISTANT_ENABLED=true` and the Actions secret `RELAY_CI_OPENAI_API_KEY` on an approved account. Only step numbers and conclusion values go to the optional model. Job logs, patches, issue bodies and repository data are excluded from its prompt. The report is advisory and cannot approve, merge, deploy or comment. The default run uses deterministic evidence and does not call a model.

For verified Codex work, prefix new commit subjects with `agent:codex: ` and label the pull request `agent:codex`. For verified Dot work, use `agent:dot: ` and `agent:dot`. The subject prefix records the convention in Git history. Relay recognizes the GitHub label on the synchronized work item, including eligible issues, and keeps the original GitHub author visible. Supported labels take precedence over recognized GitHub bot accounts. Workspace users can also record a local attribution note in the work details and see it in the audit history.

An empty **AI agent activity** view means the selected repositories have no synchronized items with attribution evidence. Select **All repositories** to check the wider workspace. After labeling a verified GitHub pull request, open **Integrations** and choose **Sync now**. Commit subjects are displayed as commit observations and do not assign authorship to issues or pull requests. Relay reads attribution from authorized GitHub data and local notes.

An inferred issue link cites its closing reference. Earliest submitted review time, bounded snapshots, unavailable evidence and production deployment matching are documented in [the architecture notes](docs/architecture.md).
