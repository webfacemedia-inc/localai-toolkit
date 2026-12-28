# LocalAI Toolkit

Read README.md for product and setup context. This extension is a classic developer-controlled companion, not an autonomous agent.

## Build
- `npm ci`, `npm test`, `npm run lint`, `npm run package`
- Zero runtime dependencies; model HTTP stays on configured private endpoints.
- Extension identity stays `webfacemedia.localai-toolkit`.

## Invariants
- Use official VS Code InlineCompletionItemProvider and native SCM/input APIs.
- Never mutate files automatically or stage/commit, execute shell commands, fetch external webpages or fall back to cloud models.
- Only machine/user settings select private routes and models; no workspace endpoint redirects.
- Keys in SecretStorage or explicit owner-only Unix key file. Never commit sensitive host/config details or read raw credentials into logs.
- Inline requests use an independently selected warm model, debounce and cancel old requests, limit context/tokens, exclude sensitive files and discard stale results.
- Explicit coding help previews results; applying code requires user action and unchanged selection.
- Git draft uses staged diff, preserves original input on errors and doesn't overwrite concurrent edits.
- Keep tests synthetic; do not send real project source to a test service. No new model loads or paid services in tests.
