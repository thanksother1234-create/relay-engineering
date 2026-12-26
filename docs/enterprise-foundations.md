# Enterprise Foundations

[Issue #19](https://github.com/thanksother1234-create/relay-engineering/issues/19) tracks the staged rollout. GitHub is the source for work items and conversations. Relay presents observed evidence and keeps its private access decisions server-side.

## Phase 1 · Read-only issue workspace

Opening an issue from Backlog or Delivery board uses the existing accessible drawer and adds an issue key to the current URL. A saved link resolves only after the signed-in workspace loads and only inside its current product and repository scope. A missing or out-of-scope issue shows an unavailable state. Issue details show the synchronized description, labels, human assignee, teammate owner, and links to matching pull requests from the current snapshot. CI and audit evidence stay in their existing sections. [PR #12](https://github.com/thanksother1234-create/relay-engineering/pull/12) owns structured QA and release evidence.

Activity loads on open, with 20 entries per page and up to 20 pages through the existing authenticated, same-origin workspace endpoint. The server checks that the issue exists in the current user's selected snapshot, revalidates the exact repository and installation against their GitHub App grant, and uses that user's expiring token for a single read of the [GitHub issue timeline](https://docs.github.com/en/rest/issues/timeline?apiVersion=2022-11-28). The server checks the grant and selected repository generation again before returning the page. Installation IDs, repository paths, links, and pagination metadata supplied by the browser cannot direct upstream access.

Comments and events share a chronology, retain GitHub's author or actor and UTC timestamp, and are visibly distinguished. Comment links target the original GitHub comment. Events without a dedicated source link use the issue timeline. The renderer skips raw HTML and does not fetch embedded images. A comment longer than 16,000 characters has a source link to the full text. Records that lack a usable timestamp are omitted. Page-number pagination follows GitHub's ordering and can shift as records change. Refresh restarts at the first page and duplicate IDs are collapsed across loaded pages.

Activity responses are private and non-cacheable by HTTP. Loaded pages live only in the open drawer’s query cache. The drawer shows prior pages after a source outage only when the current request independently verifies the same issue and workspace scope. An unverified or changed scope hides prior pages. Refresh starts a new read at page one. The synchronized issue description and linked work may be older than the timeline. The public demo loads fictional entries from its separate bundle with no workspace request.

Acceptance covers keyboard and mobile drawer behavior, direct links and scope, empty/loading/stale/denied states, server-side tenant and repository checks, concurrent disconnect, bounds, safe Markdown, and zero demo API traffic. Aegis reviews the access path and Sentinel verifies the exact revision with disposable fixtures. Real provider behavior remains a release acceptance step. The first phase requires no migration or permission change. Rollback restores the previous application revision.

## Phase 2 · Organization, tenant authorization, and audit

Current state is a verified Clerk user and session, a per-user GitHub grant, and selected repositories with independently verified installation access. Product grouping is scope for navigation and metrics. Review Clerk and GitHub capabilities before choosing a tenant model. Define a server-owned workspace record with Owner, Administrator, and Viewer roles, explicit membership and invitation lifecycle, and a repository grant model. Every route would derive the tenant and role from the verified session, intersect tenant repository grants with current GitHub access, and deny by default. Use tenant keys in database queries, uniqueness constraints, job payloads, and cache keys.

Specify append-only audit records for membership, role, repository selection, and access-affecting changes. Record actor, tenant, operation, target, time, and outcome, with a retention policy and no comment content or credentials. Test forged tenant and repository IDs, cross-tenant queries, expired or changed roles, GitHub revocation, concurrent membership changes, and least-privilege runtime roles in disposable fixtures. Present the design and migration, recovery, and rollback plan for separate approval before activation. Consider GitHub replies only after these controls and an explicit permission decision. Require attributable identity and safe retry semantics for any future write.

## Later phases

| Phase | Scope and review gate |
| --- | --- |
| Release evidence | Build on #12. Trace technical CI, independent QA, sign-off, and observed deployment back to their source revisions. Review stale and missing evidence before adding release or audit views. |
| Product analytics and roadmap | Define lead time, cycle time, blockers, QA wait, and release frequency with denominators and known coverage. Validate deduplicated multi-repository rollups and show incomplete and unsynced states. |
| Reliability | Extend the existing #5–#7 integration tracks. Measure API calls and rate-limit behavior, set retention and retry budgets, and preserve polling as fallback. Review workload and current provider limits before changing persistence or background execution. |
