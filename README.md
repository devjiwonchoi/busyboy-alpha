# busyboy-alpha

Mobile-first BusyBoy v0: chat stays open while Main routes work, confirmation cards gate execution, and approved tasks run in parallel.

See `AGENTS.md` for architecture, UI SDK usage, and test guardrails.

## Chat attachments

Create a **private** Vercel Blob store and connect it to the BusyBoy project. Set `BLOB_READ_WRITE_TOKEN`, or `BLOB_STORE_ID` with OIDC on Vercel (`BLOB_WEBHOOK_PUBLIC_KEY` is added with the store connection). Production and preview both use that store. Local and CI use on-disk storage when those values are unset. Files stay private and are served only through authenticated `/api/attachments/[id]` routes.

## GitHub App setup

Set these environment variables on the BusyBoy deployment using values from your GitHub App:

- `GITHUB_APP_ID`: The App ID used as the issuer when authenticating as the GitHub App.
- `GITHUB_APP_SLUG`: The slug in the app's `github.com/apps/<slug>` URL, used to build the installation link.
- `GITHUB_APP_CLIENT_ID`: The OAuth client ID used to exchange a GitHub authorization code for a user access token.
- `GITHUB_APP_CLIENT_SECRET`: The OAuth client secret used to authenticate that token exchange.
- `GITHUB_APP_PRIVATE_KEY`: The GitHub App's generated PEM private key, used to sign app authentication JWTs; accepts real line breaks or literal `\n` sequences.

Keep the client secret and private key in the deployment's server-side environment settings; do not commit them.

In your GitHub App settings, set **Callback URL** to `https://<배포-도메인>/api/github/callback`, replacing `<배포-도메인>` with your deployment domain. Enable **Request user authorization (OAuth) during installation** so the callback receives an authorization code.

## CI

`quality` runs on every push and pull request and stays secret-free. Real Vercel Sandbox integration runs only in `sandbox-integration`, and only on `push` to `main` or `workflow_dispatch` from `main`.

Create a GitHub environment named `vercel-integration` with:

- deployment branches restricted to `main`
- a required reviewer

Store `VERCEL_OIDC_TOKEN`, or `VERCEL_TOKEN` plus `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID`, on that environment. If those secrets are absent, the job skips cleanly. Task branches such as `busyboy/task-*` never enter this job.
