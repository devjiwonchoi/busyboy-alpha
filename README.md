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

## Connectors

Settings > Connections can link Notion and Slack. Tokens stay on the server, encrypted with the same AES-256-GCM settings pattern used for the AI Gateway key. Main chat can read connected workspaces inline. Writes that leave BusyBoy wait for a Needs You approval card that shows the destination and the full proposed content. Only the card's Approve button can send that write. Reconnecting or disconnecting a connector expires any pending write from the previous connection. Sandbox and mock workers do not receive connector tools. Task-scoped worker access is a follow-up.

### Notion

Notion uses the official remote MCP server at `https://mcp.notion.com/mcp` with OAuth, PKCE, and dynamic client registration. No extra BusyBoy environment variables are required. The callback URL is `https://<deploy-domain>/api/connectors/notion/callback`.

### Slack

Slack uses the official remote MCP server at `https://mcp.slack.com/mcp`. Slack does not support dynamic client registration, so create an internal or Marketplace Slack app first:

1. Create an internal or Marketplace Slack app and enable **Slack Model Context Protocol (MCP) Server** under Agents.
2. Add user token scopes: `search:read.public`, `search:read.private`, `search:read.mpim`, `search:read.im`, `search:read.files`, `search:read.users`, `channels:history`, `groups:history`, `mpim:history`, `im:history`, `channels:read`, `groups:read`, `im:read`, `mpim:read`, `chat:write`, `users:read`.
3. Add redirect URL `https://busyboy-alpha.vercel.app/api/connectors/slack/callback` (and `http://localhost:3000/api/connectors/slack/callback` for local dev).
4. Enable PKCE on the Slack app under OAuth & Permissions. BusyBoy sends a PKCE S256 challenge on every connect.
5. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` on the BusyBoy deployment.

Until those env vars are set, Settings shows Slack as **Not configured**.

## Notifications

BusyBoy is an installable PWA. Settings has a Notifications toggle. On iPhone Safari, that toggle explains Add to Home Screen first; in the installed app or other browsers it asks for permission and can send a test notification. Generate VAPID keys with `pnpm exec web-push generate-vapid-keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` on the deployment. If those values are missing in production, the server logs the gap and the push APIs return 503.

## MacBook local runner

Install the official Claude Code and Codex CLIs on the Mac, then pair the daemon with BusyBoy.

1. Sign in to BusyBoy, open **Settings**, and click **Create pairing code**.
2. On the Mac, from this repository:

```bash
pnpm install
pnpm runner -- --url https://busyboy-alpha.vercel.app --code PAIRING_CODE --name MacBook
```

Use `http://localhost:3000` instead of the production URL when pairing against a local server. The daemon stores its token in `~/.busyboy/runner.json`. Leave the process running. It heartbeats every 15 seconds, runs leased task steps with the CLI the model chooses, and pushes the task branch. Each step stores the Claude or Codex session id, the thread, and any screenshots or generated files. Resume a local session on the Mac with `claude --resume <id>` or `codex resume <id>`. If the Claude or Codex subscription limit is hit, BusyBoy waits and Settings shows the reset time. If the Mac goes offline, new steps run in the cloud.

To restart later without a new code:

```bash
pnpm runner -- --url https://busyboy-alpha.vercel.app
```

## CI

`quality` is the aggregate merge gate. It waits for static checks, the production build, four unit shards, four mobile E2E shards, the attachments E2E job, and the auth E2E job. The full suite still runs on every pull request, on pushes to `main`, and on `workflow_dispatch`, and stays secret-free. Branch pushes do not start a second copy of CI once a pull request exists. Real Vercel Sandbox integration runs only in `sandbox-integration`, and only on `push` to `main` or `workflow_dispatch` from `main`.

Create a GitHub environment named `vercel-integration` with:

- deployment branches restricted to `main`
- a required reviewer

Store `VERCEL_OIDC_TOKEN`, or `VERCEL_TOKEN` plus `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID`, on that environment. If those secrets are absent, `sandbox-integration` fails with a visible error instead of reporting success. Task branches such as `busyboy/task-*` never enter this job.
