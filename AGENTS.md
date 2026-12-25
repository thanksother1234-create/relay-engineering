# Relay working agreement

Use strict TypeScript, the existing UI tokens, and Node 24. Keep GitHub and database access on the server. Treat all browser IDs and input as untrusted. Derive the workspace from the verified session, then independently authorize the GitHub installation and repositories. Keep synthetic content separate from real records. Preserve read-only GitHub access and keep public demo routes free of credentials.

Run lint, type checking, unit and browser tests, and production build before publishing. Record incomplete checks and limitations in docs/delivery.md. Use externally controlled credentials only through the provider's account and secret settings.

Prefix new Codex-authored commit subjects with `agent:codex: ` and apply the exact `agent:codex` label to the corresponding GitHub PR. Dot-authored work uses `agent:dot: ` and `agent:dot`. Apply an agent label to an issue only when authorship or attribution is verified. Preserve existing commit history and unrelated labels. Attribute human and automated dependency work to their actual authors.
