const deployUrl = (process.env.DEPLOY_URL ?? "").trim().replace(/\/+$/, "");

async function readBody(response) {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

async function main() {
  if (!deployUrl) {
    throw new Error("DEPLOY_URL is required for the production smoke check");
  }

  const signIn = await fetch(`${deployUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "smoke-nobody@example.com",
      password: "wrong-password-value",
    }),
  });
  const signInBody = await readBody(signIn);
  console.log(`POST /api/auth/sign-in/email -> ${signIn.status}`);
  if (signIn.status !== 401) {
    throw new Error(
      `Production sign-in smoke expected 401, got ${signIn.status}. Body: ${signInBody || "(empty)"}`,
    );
  }

  const health = await fetch(`${deployUrl}/api/health`);
  const healthBody = await readBody(health);
  console.log(`GET /api/health -> ${health.status}`);
  if (health.status !== 200) {
    throw new Error(
      `Production health smoke expected 200, got ${health.status}. Body: ${healthBody || "(empty)"}`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(healthBody);
  } catch {
    throw new Error(`Production health smoke returned non-JSON: ${healthBody || "(empty)"}`);
  }
  if (!parsed || parsed.ok !== true) {
    throw new Error(`Production health smoke expected { ok: true }, got ${healthBody}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
