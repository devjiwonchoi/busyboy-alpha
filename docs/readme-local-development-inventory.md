# README Local Development inventory

This maps the relevant files in `devjiwonchoi/busyboy-alpha` before writing the Local Development section. It is an inventory, not a setup guide.

## Tracked root tree

```text
.env.example
.githooks/
.github/
.gitignore
AGENTS.md
README.md
docs/
drizzle.config.ts
e2e/
eslint.config.mjs
evals/
next.config.ts
package.json
playwright.config.ts
pnpm-lock.yaml
pnpm-workspace.yaml
public/
scripts/
src/
tests/
tsconfig.json
vercel.json
vitest.config.ts
vitest.sandbox.config.ts
```

## Next changes

| File | Role | Follow-up |
| --- | --- | --- |
| [`README.md`](../README.md) | The current README covers deployment integrations and CI but has no Local Development section. | Add the section before Chat attachments. Cover prerequisites, local environment, startup and sign-in, and basic verification. Distinguish the minimum setup from optional cloud integrations. |
| [`AGENTS.md`](../AGENTS.md) | Contributor reference for environment variables, checks, and test guardrails. | Verify that the new guide agrees with it. Update only if a cross-link or correction is needed. |
| [`package.json`](../package.json) | Pins `pnpm@10.33.4` and defines `dev`, `lint`, `typecheck`, `test`, `test:e2e`, `build`, and `db:push`. | Verify command names against the manifest; no manifest change is needed for a documentation-only update. |

## Supporting files to verify

| File | What it establishes |
| --- | --- |
| [`.github/actions/setup/action.yml`](../.github/actions/setup/action.yml) | CI uses Node.js 22. The package manifest does not declare a Node.js engine requirement. |
| [`.env.example`](../.env.example) | Environment variable names and examples. Check which settings the minimal local flow needs rather than copying deployment values. |
| [`src/lib/db/client.ts`](../src/lib/db/client.ts) | With no `DATABASE_URL`, the app initializes PGlite automatically, using `.pglite` by default for local persistence. |
| [`drizzle.config.ts`](../drizzle.config.ts), [`scripts/bootstrap-checkout-db.ts`](../scripts/bootstrap-checkout-db.ts) | Drizzle configuration and checkout bootstrap for a configured Postgres database; neither is needed to initialize the default PGlite path. |
| [`src/lib/env.ts`](../src/lib/env.ts), [`src/lib/auth.ts`](../src/lib/auth.ts), [`src/lib/session.ts`](../src/lib/session.ts) | Email allowlisting, Better Auth settings and local defaults, and mock versus gateway provider selection. Verify first-time sign-in before publishing the walkthrough. |
| [`playwright.config.ts`](../playwright.config.ts), [`scripts/run-e2e.mjs`](../scripts/run-e2e.mjs), [`scripts/seed-e2e-user.ts`](../scripts/seed-e2e-user.ts) | E2E entry point, isolated test configuration, and test-user seeding. Keep that setup separate from the normal local sign-in flow. |

Only this inventory is new; the root listing and linked source files were checked against the starting repository tree. Local startup and sign-in are follow-up verification, not part of this inventory.
