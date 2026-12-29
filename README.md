# busyboy-alpha

Mobile-first BusyBoy v0: chat stays open while Main routes work, confirmation cards gate execution, and approved tasks run in parallel.

See `AGENTS.md` for architecture, UI SDK usage, and test guardrails.

## CI

`quality` runs on every push and pull request and stays secret-free. Real Vercel Sandbox integration runs only in `sandbox-integration`, and only on `push` to `main` or `workflow_dispatch` from `main`.

Create a GitHub environment named `vercel-integration` with:

- deployment branches restricted to `main`
- a required reviewer

Store `VERCEL_OIDC_TOKEN`, or `VERCEL_TOKEN` plus `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID`, on that environment. If those secrets are absent, the job skips cleanly. Task branches such as `busyboy/task-*` never enter this job.
