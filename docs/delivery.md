# Requirements and delivery backlog

| Priority | Workstream | Scope |
| --- | --- | --- |
| P0 | Anonymous portfolio demo | Responsive shell, overview, issues, board, PRs, agent activity, quality, analytics, activity and guided tour |
| P0 | Private integration | Clerk sign-in, GitHub App installation and OAuth, user-verified repository selection, sync, disconnect |
| P0 | Evidence CI | Static checks, domain and integration contracts, browser checks, production build |
| P1 | Registered integration rehearsal | Configure Clerk, Neon and GitHub App for real authorized accounts and validate the complete connected flow |
| P1 | Signed events | Activate signed HTTPS events after the connected integration rehearsal |
| P1 | Agentic CI assistance | Run the manual evidence-summary workflow on a verified CI run. Enable the optional model step only with an approved API key |
| P2 | Higher volume | Background sync jobs, webhook retention, runtime database role hardening, and coverage for larger repository histories |

The hosted demo ships with fake data. Provider credentials and live workspace validation are tracked independently of demo readiness.

## Local verification

Passed lint, strict TypeScript, 9 Vitest tests, production build, and 8 Playwright tests. Browser verification exercised 320, 390, 768, 1024, 1440, and 1920 pixel layouts plus keyboard search, mobile navigation, and theme persistence. The disposable database tests exercised forged repository selections, OAuth state and replay, wrong-session completion, workspace isolation, disconnect, attribution history, and signed webhook deduplication. Live provider credentials are still required for the hosted connection rehearsal.

## Production integration checks

Clerk Hobby and a dedicated Neon Free database serve the private workspace. The public Vercel alias remains an anonymous demo entry. The private workspace uses `https://relay.rileygr.dev` for Clerk, GitHub OAuth and signed webhook requests. The old alias cannot consume pending OAuth state.

The GitHub App is installed only on `thanksother1234-create/relay-engineering`. A live repository-scoped installation token returned exactly that repository. Initial and incremental read-only synchronization completed without permission warnings.

A separate live read of the public Relay repository found three closed issues in GitHub and zero retained by the current board mapping. Incremental sync returned no duplicate work keys. The closed-issue behavior is tracked in [issue #1](https://github.com/thanksother1234-create/relay-engineering/issues/1).

## Product and workspace separation

The public product page offers the interactive demo at /demo. Northstar fixtures are loaded only on demo routes. Signed-in users enter /workspace or an existing workspace route. The repository filter and health panel share the authorized GitHub snapshot. An unavailable connection displays a setup or retry state.

Verification covers a signed-in backlog, repository filtering and health from a GitHub-backed test snapshot, expired authorization, and signed-out routes. Browser coverage includes the product and demo at all six supported widths.

The header filter review uses fictional browser data and disposable signed-in fixtures. It covers keeping an assigned teammate filter active when a product change clears an incompatible repository. Live signed-in smoke verification is part of the release handoff.

## QA workflow evidence

Local verification uses disposable workspaces and synthetic GitHub approvals. The real reviewer accounts and provider evidence flow remain unverified. The optional reviewer allowlists stay blank until the evidence flow and the release are approved.

## Read-only issue workspace

Phase 1 verification uses a disposable database and synthetic GitHub timeline responses, with fictional data in the public demo. Real GitHub App issue timeline delivery and provider rate-limit behavior remain for authorized release acceptance. See [Enterprise Foundations](enterprise-foundations.md).
