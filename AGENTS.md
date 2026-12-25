# Relay working agreement

Use strict TypeScript, the existing UI tokens, and Node 24. Keep GitHub and database access on the server. Treat all browser IDs and input as untrusted. Derive the workspace from the verified session, then independently authorize the GitHub installation and repositories. Keep synthetic content separate from real records. Preserve read-only GitHub access and keep public demo routes free of credentials.

Run lint, type checking, unit and browser tests, and production build before publishing. Record incomplete checks and limitations in docs/delivery.md. Use externally controlled credentials only through the provider's account and secret settings.

Follow the [QA, sign-off and release workflow](docs/qa-workflow.md). An implementer sets `status:pending-qa` with exact head and base evidence. The independent QA agent owns QA transitions, Dot owns sign-off, and Release Operations owns coordination of approved releases. Preserve unrelated labels and requeue revisions when prior evidence is stale.
