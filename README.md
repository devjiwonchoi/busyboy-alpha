# busyboy-alpha

Mobile-first BusyBoy v0: chat stays open while Main routes work, confirmation cards gate execution, and approved tasks run in parallel.

See `AGENTS.md` for architecture, UI SDK usage, and test guardrails.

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

Settings > Connections can link Notion and Slack. Tokens stay on the server, encrypted with the same AES-256-GCM settings pattern used for the AI Gateway key. Reads can run inline in chat. Writes that leave BusyBoy wait for a Needs You approval card.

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

## CI

`quality` runs on every push and pull request and stays secret-free. Real Vercel Sandbox integration runs only in `sandbox-integration`, and only on `push` to `main` or `workflow_dispatch` from `main`.

Create a GitHub environment named `vercel-integration` with:

- deployment branches restricted to `main`
- a required reviewer

Store `VERCEL_OIDC_TOKEN`, or `VERCEL_TOKEN` plus `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID`, on that environment. If those secrets are absent, the job skips cleanly. Task branches such as `busyboy/task-*` never enter this job.
