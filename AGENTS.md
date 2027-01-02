# BusyBoy alpha

BusyBoy is a harness. The connected model makes every decision. Main gives the model tools, memory, and a project methodology, then runs one tool-calling loop.

## Architecture

- UI: Next.js App Router, React 19, Tailwind v4 layout utilities, Vercel Labs UI SDK (`@ui-sdk/react`, `@ui-sdk/core`).
- Chat: one always-enabled composer, optimistic sends, SSE at `GET /api/events` with `Last-Event-ID` replay. Users can attach images and files; uploads go to private storage and are read only through authenticated routes.
- `POST /api/messages` persists the user message, schedules Main, returns `202`.
- Main runs one model-driven tool loop (`toolChoice: auto`). The model chooses search, repo reads, tasks, projects, handoff, status, memory, and connectors. The harness does not classify intent.
- Main tools include `web_search`, `read_web_page`, repo reads, `start_project`, `start_task`, handoff, `task_status`, memory read/write, agent threads, and connector tools. Irreversible tools (`merge_to_main`, `delete_memory`, connector writes) queue a Needs You card and wait for explicit user approval. Everything else runs without asking.
- The system prompt is assembled from BusyBoy methodology, the current date/time and user timezone (settings if set, otherwise Asia/Seoul), global memories, project/agent memories, and learned lessons. The model must not deny a capability it has tools for, must show real tool errors, and must ask only before irreversible actions. `web_search` exposes optional `after`, `before`, and `count` so the model can request recency. The model cites sources inline as markdown links; chat does not render a separate Sources block.
- Attachment turns send the typed request and attachment bytes to the model without earlier conversation history. Untrusted web, repo, connector, and attachment content cannot approve irreversible actions. Trusted sandbox setup installs Playwright before the model gets shell. After that, workers keep read-only package and OS egress only, with no shared cloud-storage hosts, and cannot send traffic to arbitrary hosts. Preview verification runs in a separate sandbox with no attachments, memories, history, connector data, or tokens. That sandbox may reach only the pull request preview origin. Main and worker toolsets have no browser tools, and the local runtime has no browser.
- Tasks store `{ intention, end_state, steps[], priority, projectId?, milestoneId? }` in the flat `tasks` table.
- Explicit projects (`kind = project`) get a dedicated project agent, a roadmap plan card, and milestones. Starting a project starts independent milestone tasks. Workspace buckets used by standalone tasks stay off the project list.
- Navigation uses a bottom Chat/Tasks bar under the composer. BusyBoy chat is home. Settings opens from the gear in the top bar; Memory and Usage stay inside Settings. Pushed screens show Back. Pending decisions stay resolvable inline in chat. Chat shows a project plan card. Tasks and project detail show status, milestones, tasks, and a way to message the project agent. Memory can be browsed by Global / Projects / Ephemeral. Keep new UI simple; a later pass will apply the visual mockups.
- Memory layers are `global` (Main), `project` shown as Projects (the project agent), and `temp` shown as Ephemeral (task workers, discarded when the task finishes). One writer per layer. Task retros are ingested by the project agent through `ingestTaskRetro`. Main can promote a cross-project lesson into global memory. Agents can hand context to another agent and read that agent's thread.
- Irreversible cards call `POST /api/irreversible/[id]/confirm` or the connector confirm route. Task hold/retry still uses `POST /api/tasks/[id]/confirm`.
- `start_task` claims the new task and starts the worker loop (align → iterate → CI green → ready for review → retro) through the Workflow SDK (`workflows/run-task.ts`) with an in-process fallback. Workers still refuse to run a task that is not `in_progress`.
- When sandbox execution is enabled, approved tasks run in an ephemeral `@vercel/sandbox` Linux VM (`persistent: false`) with shell/file tools. Local/CI mock mode keeps the deterministic `provider.runStep` path.
- GitHub access prefers a GitHub App installation: each sandbox run mints a 1-hour token scoped to one `owner/repo`. Callback linking requires GitHub user-to-server OAuth so a signed-in user can only attach installations they can access. `GITHUB_TOKEN` may publish the default repo only after the same live collaborator write-permission revalidation; it never bypasses membership.
- Main and project agents read the project's repository through the GitHub API with a `contents:read` installation token (no sandbox). They can list the tree, read a file, and search code. Code search requires that repo-scoped installation token (the server PAT is not used), rejects `repo:`/`org:`/`user:` and other scope qualifiers in the query, confines the GitHub `q` to the authorized `owner/repo`, and drops hits whose repository identity does not match. Reads are limited by size, reject `..` paths, and redact tokens. Roadmap and design chat include that repository context so milestones match the real code.
- Third-party connectors live in `src/lib/connectors`. Notion uses MCP OAuth with dynamic client registration. Slack uses MCP OAuth with `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`. Tokens are AES-256-GCM encrypted per user. Main chat can read connected tools and queues writes behind a Needs You card. Sandbox and mock workers do not receive connector tools; task-scoped worker access is a follow-up. Tokens never enter the sandbox.
- Model access goes through `AgentProvider` so Gateway, subscriptions, or BYOK can swap later.
- Memory scopes: `global`, `project`, `temp`. Concurrent project workers write findings and pull `created_at > last_seen_at` at each step boundary.
- Notifications: `emitUserEvent` in `src/lib/notifications/emit.ts` records meaningful events, writes compact chat cards when needed, and sends Web Push. Re-ping unanswered Needs You items through `/api/cron/notify-reminders`.
- Every app query goes through `createScopedDb(userId)`.
- Auth: Better Auth (Neon Auth / Managed Better Auth compatible) plus `ALLOWED_EMAILS`. Test auth is impossible in production.

## UI SDK

Before using ui-sdk, read `node_modules/@ui-sdk/react/docs/llms.txt`. Import components from their own entries (`@ui-sdk/react/button`, `@ui-sdk/react/drawer`, `@ui-sdk/react/textarea`). Global CSS order:

```css
@import "@ui-sdk/core/layer.css";
@import "tailwindcss";
@import "@ui-sdk/core/web.css" layer(components);
```

Use `@ui-sdk/react/agent` (`src/lib/ui-agent.ts`) when verifying UI state from an agent.

Do not add shadcn/ui or a custom theme stylesheet.

## Guardrails

Every PR must keep these green:

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test` (Vitest security + unit)
- `pnpm test:e2e` (Playwright, 390x844)
- `pnpm build`

CI keeps the full suite on `main`. Pull requests still run lint, typecheck, build, the full Playwright suite, and unit tests; unit shards may use Vitest `--changed` against the PR base unless the diff touches lockfiles, CI, scripts, DB schema, or test setup. Jobs run in parallel, unit files and mobile E2E tests are split by measured duration, and the required check remains `quality`. New unit files and E2E tests are picked up automatically; unknown durations go to the currently lightest shard. `pnpm install` sets `core.hooksPath` to `.githooks`, so pre-push runs ESLint on changed JS/TS files and `pnpm typecheck`.

Security regressions that must stay covered: unauthenticated `401` on API/SSE, cross-user isolation, rejection of unapproved execution, worker tool/budget caps, project memory sharing between concurrent tasks, and read-only GitHub access that stays on `contents:read`, allowed repos, size limits, and token redaction. Schema upgrade guards that must stay covered: upgrade-from-base on a live Postgres created by the PR base commit, `SCHEMA_SQL` structure plus double DB init, and the post-deploy production smoke.

## Test isolation

Vitest files must not share process state. `tests/setup.ts` restores the mock/test env after every test, gives each worker its own `.attachments-test/worker-*` directory, waits for `scheduleBackground` work to finish, and closes the in-memory PGlite database after each file. Tests that mutate `process.env` still restore the keys they change. Do not write to a shared attachments path. Background work started by a route must be tracked through `scheduleBackground` so the next file does not inherit an in-flight query.

Playwright mobile, GitHub, connector, project, and attachment suites share one Next server and PGlite directory per job. Each test signs in as its own fresh test-auth user through `e2e/fixtures.ts`, so projects, tasks, and threads never leak across specs. Isolated specs must import `test` from `./fixtures`; `pnpm lint` runs `scripts/check-e2e-isolation.mjs` to ban the shared `tester` user, raw Playwright `test` imports, and shared-user reset helpers. Auth stays serial on its own server and database. The upgrade suite seeds a pre-#37 PGlite database from cf69aba, boots the current app against it, and signs in end to end. The upgrade-from-base CI job initializes a fresh Postgres from the PR base commit, seeds a user and rows, then boots HEAD against that same database for sign-in and a DB-backed page. `SCHEMA_SQL` indexes, constraints, and references must use columns from that table's base `CREATE TABLE`, and DB init must succeed twice in a row. After a successful production deployment, the production smoke workflow checks out `main`, requires the deployment SHA to be on `main`, posts a wrong-password sign-in with the deploy URL `Origin` (expect 401) and `GET /api/health` (expect 200); any 5xx fails the check, and a separate issue job with `issues: write` and no checkout opens or comments on a GitHub issue. New E2E files belong in the suite whose server they need, and they must clean up any durable state they write. Mobile shards use their own port and PGlite directory so they can run as separate CI jobs. The visual suite seeds prototype example data for an isolated e2e user, compares each screen to prototype goldens at 390x844, 768x1024, and 1280x800 in light and dark, and runs the prototype layout checks. It uses its own port and PGlite directory.

## Env

See `.env.example` for `DATABASE_URL`, `AI_GATEWAY_API_KEY`, `ALLOWED_EMAILS`, `CRON_SECRET`, auth secrets, optional `GITHUB_APP_*` / `GITHUB_TOKEN` values, optional `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`, and private Blob settings (`BLOB_READ_WRITE_TOKEN`, or `BLOB_STORE_ID` with OIDC) for chat attachments.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
