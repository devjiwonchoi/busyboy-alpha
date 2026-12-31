import {
  githubWebhookSecret,
  handleGithubWebhookEvent,
  verifyGithubWebhookSignature,
} from "@/lib/github-webhook";

export async function POST(request: Request) {
  const secret = githubWebhookSecret();
  if (!secret) {
    return Response.json(
      { error: "GitHub webhook secret is not configured." },
      { status: 503 },
    );
  }
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyGithubWebhookSignature({ rawBody, signatureHeader: signature, secret })) {
    return Response.json({ error: "Invalid GitHub webhook signature." }, { status: 401 });
  }
  const event = request.headers.get("x-github-event") ?? "";
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return Response.json({ error: "Webhook body must be JSON." }, { status: 400 });
  }
  const result = await handleGithubWebhookEvent({
    event,
    payload: payload as Parameters<typeof handleGithubWebhookEvent>[0]["payload"],
  });
  return Response.json({ ok: true, ...result });
}
