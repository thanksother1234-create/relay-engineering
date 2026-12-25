# QA, sign-off and release workflow

Use one workflow label on a pull request at a time. Preserve attribution, priority and unrelated labels. The record of a transition belongs on the GitHub PR with its exact head and relevant base, acceptance criteria, checks, fixtures and source evidence. A changed head or materially relevant base invalidates earlier QA and sign-off. Remove the stale workflow label and return the revised draft to `status:pending-qa` after it meets the implementation checks.

| Label | Owner and evidence |
| --- | --- |
| `status:in-progress` | Implementer while work is active |
| `status:pending-qa` | Implementer with a reviewable head, base and test evidence |
| `status:qa-in-progress` | Independent QA agent when it claims the revision |
| `status:pending-sign-off` | Independent QA agent after passing that revision |
| `status:changes-requested` | Independent QA agent with observed regressions and reproduction details |
| `status:qa-blocked` | Independent QA agent with the specific blocker |
| `status:ready-for-release` | Dot after signing off current QA evidence. Release Operations then coordinates the explicitly approved release. |

## What Relay displays

The delivery board and quality queue read these exact labels from GitHub. The QA count uses the current product and repository scope. Work details show the label, review contact and evidence links when available. Conflicting workflow labels produce a quality warning. A current CI result is technical evidence. Independent review and release approval remain separate.

Relay can verify structured evidence using the GitHub reviews it already imports. When the authorized QA reviewer passes the revision, their submitted GitHub approval may include one line in this format, substituting the actual 40-character SHAs:

```text
<!-- relay-qa head=HEAD_SHA base=BASE_SHA -->
```

The authorized sign-off reviewer can then include one line in a separate submitted approval, using the GitHub review ID of that QA approval:

```text
<!-- relay-signoff head=HEAD_SHA base=BASE_SHA qa=QA_REVIEW_ID -->
```

The optional server allowlists `RELAY_QA_REVIEWERS` and `RELAY_SIGNOFF_REVIEWERS` are comma-separated GitHub logins. Relay verifies distinct reviewer accounts, excludes the PR author, and requires the latest decisive reviews from those accounts to be approvals on the observed head commit. The marker base must match the base SHA in the current GitHub pull response. The two accounts must be separately attributable. Shared-account approvals leave release readiness unverified.

A `status:ready-for-release` label yields a Ready for release column entry only with this evidence, passing observed CI and no active review blocker. Missing metadata, missing allowlists, drafts, conflicting labels, stale evidence or known failed/due synchronization keep readiness unverified. Readiness is an observation at the last successful sync, bounded by the current GitHub evidence and sync cadence. Merged and Deployed take precedence from GitHub merge and production deployment evidence. Relay sends no PR labels, reviews, approvals, or releases to GitHub.

## Review and rollout

The QA visibility draft is stacked on product grouping because the QA counts follow the product scope. Review the draft against the exact product base recorded in its PR. The production release needs independent QA on the integrated revision and explicit approval. Before configuring the optional reviewer allowlists, verify the chosen identities and evidence flow with a disposable repository. With the allowlists empty, labeled statuses remain visible and Ready for release remains unverified. Roll back by reverting the QA visibility PR. Its implementation adds no migration beyond the product dependency.
