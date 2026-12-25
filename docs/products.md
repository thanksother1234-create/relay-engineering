# Products and repository capacity

## Acceptance

- The private workspace starts with no product assignments. A connected user can create, edit, archive and restore a product with a stable ID, a name, and optional description and color.
- A product can contain multiple currently selected and authorized repositories. A repository can belong to multiple products. All products includes each repository once. Unassigned includes repositories with no active product membership.
- The sidebar workspace card contains the product switcher and management link on desktop and in the mobile navigation drawer. The repository filter shows only the selected product's repositories. Both scopes are URL state and changing product clears an incompatible repository.
- Overview, backlog, delivery board, PRs, repository health, activity and deployments, quality, agent activity, analytics, and global search use the same scoped snapshot. Work and evidence are shown only where the underlying repository has returned a snapshot. Pending and failed syncs retain their own state.
- Integrations supports search, Select all eligible, and a default maximum of 25 repositories per workspace. `RELAY_REPOSITORY_LIMIT` can set a cap from 1 to 25. A lowered cap preserves existing authorized selections until the user removes them. Repo selection and product grouping are local Relay changes.
- GitHub access is reverified for the Clerk user before reading the workspace or changing its products. A product membership uses the stable GitHub repository ID within that user's workspace. Revoked access is excluded from all returned records, membership and counts. Deselecting a repository, changing its verified installation, switching GitHub accounts, or disconnecting removes affected memberships through the existing repository relationship. Product definitions stay with the Clerk user on disconnect.

## Demo review

- [Desktop product overview](product-screenshots/desktop-overview.jpg)
- [Desktop product management, dark theme](product-screenshots/desktop-products-dark.jpg)
- [Mobile workspace switcher, dark theme](product-screenshots/mobile-switcher-dark.jpg)
- [Mobile product editor](product-screenshots/mobile-editor.jpg)

Screenshots show fictional demo data. The browser review covers both themes, 320px through desktop, keyboard focus, the product editor and mobile navigation. The test suite applies the migration to a disposable PGlite database. A live GitHub and Clerk rehearsal remains pending release approval.

## Sync limits

The workspace acquires one database claim at a time. An import gets a 42-second request budget and a 15-second cooldown before another can start; a lost claim expires after 55 seconds. Automatic polling imports pending or due repositories while the workspace is visible. Completed repositories are normally due after 30 minutes, or sooner after a verified webhook invalidation. The app checks workspace state once per minute when idle. A repository failure keeps its previous snapshot and schedules a retry after five minutes. A GitHub rate limit pauses the whole workspace until at least its retry or reset time. Existing page and per-request API bounds still apply.

## Review and release

1. Review the exact PR head with the disposable PGlite tests and demo browser checks. Independently exercise the 25-repository selection and product membership permissions, including a revoked or deselected repository and another Clerk identity. Confirm that the app still has read-only GitHub permissions.
2. Apply [001-products.sql](../server/migrations/001-products.sql) in a disposable database using the base schema. Confirm the migration leaves existing snapshots, selection rows, and attribution notes intact. Review table grants for the runtime role. Follow the independent QA and sign-off gate before any approval to change production.
3. On explicit release approval, back up the live database, apply the additive migration with the existing migration role, verify the runtime role can query and update the new product tables and sync columns, then deploy the reviewed commit. The current app can run against the extended schema while deployment is pending.
4. Verify the public demo. With approval for a live private smoke test, use an authorized workspace to confirm the product selector, shared memberships, and bounded sync progress. Keep this pass separate from closed-issue retention and broader integration acceptance.

To roll back, restore the previous application deployment or revert this PR and leave the additive database changes in place. Retain product records for a later release. Removing the new tables would discard user-created groups and requires a separate decision.
