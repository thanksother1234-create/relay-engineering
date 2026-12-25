# Architecture

```mermaid
flowchart LR
  A[React workspace] -->|Clerk session token| B[Vercel Node API]
  A --> D[Synthetic demo fixtures]
  B -->|User-scoped queries| N[Neon PostgreSQL]
  B -->|PKCE and user access verification| G[GitHub App]
  G -->|Signed delivery| W[Vercel webhook]
  W -->|Delivery ID and invalidation| N
  B -->|Repository-scoped read token| R[GitHub evidence]
```

## Decisions

- **ADR 001 · Demo and private workspace isolation.** The demo has a versioned in-bundle snapshot and a separate browser storage key for local attribution. Live snapshots and overrides use a Clerk user ID as the workspace owner. GitHub repositories are verified through the user token before the API returns stored data or obtains an installation token. Cross-user workspace sharing is outside this model.
- **ADR 002 · GitHub App access.** Use S256 PKCE, a random one-time state bound to an HttpOnly cookie and server attempt, and a same-session completion step. Expiring user access tokens are encrypted with an application key and per-workspace associated data. The service stores no refresh token. Installation tokens are limited to one server-verified repository and are held in memory for that sync only.
- **ADR 003 · Bounded snapshot synchronization.** Cache a successful repository snapshot and update with a revision and generation compare-and-swap. Incremental pulls overlap the last successful sync. Every run revisits open PRs, and imports merged PRs from an initial 90-day lookback. Commit activity follows the default branch. GitHub rate limits defer sync and a capped page count avoids unbounded requests. A synced snapshot is atomically replaced per repository, with per-repository failure boundaries.
- **ADR 004 · Provider-managed runtime.** Vite builds the client and Vercel hosts HTTPS functions. Clerk handles sign-in, Neon hosts PostgreSQL. TanStack Query refreshes the authorized snapshot. React Router holds filters, Lucide supplies interface icons, and Tailwind provides a base stylesheet. The server uses `pg` with `@vercel/functions` pool handling. Vitest, Testing Library, jsdom, PGlite, Playwright and ESLint verify the implementation without adding browser runtime dependencies.
- **GitHub Markdown.** Issue and pull request bodies and repository descriptions use a shared, lazy-loaded `react-markdown` renderer with `remark-gfm` for GitHub-flavored Markdown. It skips raw HTML and turns image references into links so opening a description does not fetch remote images.
- **ADR 005 · Evidence boundaries.** A matching successful production deployment at the merge commit is required for the Deployed stage. Average and median metrics operate on observed events. Rapid review is an observation, and missing permissions are shown separately from failing checks. Humans retain approval and decision authority.

## Metrics

Open work KPIs report snapshot counts. Lead time starts at PR creation and ends at merge. Review time starts at PR creation and ends at the first submitted review. Cycle time uses explicit work-start evidence and is unavailable when absent. CI failure rate uses the latest decisive result for each PR updated in the selected period. Backlog age is measured from issue creation to snapshot. A dash indicates no qualifying sample. The combined throughput series distinguishes explicit agent attribution from other and unattributed PRs.

## Risk register

| Risk | Control | Residual exposure |
| --- | --- | --- |
| GitHub user loses repository access | Live installation and repository revalidation on private reads and sync | A previously visible screen can remain open until its next refresh |
| Expired or revoked OAuth grant | Hide cached private records when access verification fails | User must reconnect after expiration |
| GitHub API throttling | Rate-limit classification, capped pagination, read retries only for transient failures, bounded sync cadence | Large repositories may need a durable queue or a narrower import policy |
| Replayed webhook or parallel sync | Signature verification and delivery primary key, scope checks before reread, optimistic revisions | Event retention and background workers need sizing for higher traffic |
| Ambiguous agent authorship | Allowlisted bot accounts, explicit labels, or auditable manual evidence | A repository maintainer can add an incorrect label |
| Incorrect review or deployment interpretation | Show source evidence, use minimum observed approval counts, require production commit match | Branch policy can require specialized reviewers or conditions beyond the approval count |
| Provider outage | Preserve durable snapshots and show authorization/availability errors | Private view is suspended while GitHub cannot reverify permissions |
