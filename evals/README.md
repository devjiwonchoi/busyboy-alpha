# Evals

CI does not run these. It holds no model API keys, and unit plus E2E tests use fakes that still exercise the real harness.

Real-model checks live here and run locally with your own `AI_GATEWAY_API_KEY`.

## Web search

```bash
# Put AI_GATEWAY_API_KEY in the repo-root .env, or export it in your shell.
pnpm eval:web-search
```

The eval drives Main's real tool loop with natural messages such as `오늘 한국 주요 뉴스 3개` and `Next.js 최신 안정 버전?`. It fails if the model skips `web_search`, if result URLs are missing, duplicated, or still contain `#1` fragments, if the reply does not use the current date, or if the reply has no inline markdown link whose URL came from the search results.

A missing key or a provider error exits non-zero and prints the real error. Never commit a key.

## README project

```bash
pnpm eval:readme-project
```

This eval sends the dogfood request that adds a Local development section to README.md. It fails if the roadmap uses research milestones such as reading files, or if the work does not produce one pull request that edits README.md.

## Browser

```bash
pnpm eval:browser
```

This check opens `https://example.com` in headless Chromium, reads the page, and captures a screenshot. It does not run in CI. Production preview verification still needs a reachable preview URL, and Vercel-protected previews stay blocked unless a deployment-protection bypass is already configured.
