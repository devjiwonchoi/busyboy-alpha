import { describe, expect, it } from "vitest";
import {
  collectRunnerSecrets,
  parseDotEnvSecrets,
  redactArtifactBytes,
  redactSessionText,
  redactSessionThread,
} from "@/lib/runner/redact-session";

describe("session secret redaction", () => {
  it("redacts known secret patterns before a session is stored", () => {
    const text = [
      "Authorization: Bearer abc.def.ghi",
      "key sk-liveSecretValue123",
      "gateway vck_liveSecretValue123",
      "github ghp_secretvalue123",
      "pat github_pat_secretvalue123",
      "runner bbr_secretvalue123456",
    ].join(" | ");
    const redacted = redactSessionText(text);
    expect(redacted).toContain("[redacted]");
    expect(redacted).not.toContain("sk-liveSecretValue123");
    expect(redacted).not.toContain("vck_liveSecretValue123");
    expect(redacted).not.toContain("ghp_secretvalue123");
    expect(redacted).not.toContain("github_pat_secretvalue123");
    expect(redacted).not.toContain("bbr_secretvalue123456");
    expect(redacted).not.toContain("Bearer abc.def.ghi");
    expect(redactSessionText("Authorization: Token super-secret-header")).not.toContain(
      "super-secret-header",
    );
    expect(redactSessionText("VERCEL_TOKEN=vercel_live_token_value")).not.toContain(
      "vercel_live_token_value",
    );
    expect(redactSessionText("AI_GATEWAY_API_KEY=gateway-secret-value")).not.toContain(
      "gateway-secret-value",
    );
  });

  it("redacts the runner env values and .env contents from the thread and artifacts", () => {
    const env = {
      PATH: "/usr/bin",
      GITHUB_TOKEN: "ghp_runnerEnvSecret99",
      AI_GATEWAY_API_KEY: "vck_runnerGatewayKey99",
      CUSTOM_WORKER_TOKEN: "worker-env-secret-value",
    };
    const dotenv = parseDotEnvSecrets(
      "OPENAI_API_KEY=sk-dotenvSecretValue\nCUSTOM_NOTE=plain-dotenv-secret\nSAFE=ok\n",
    );
    const secrets = collectRunnerSecrets(env, dotenv);
    expect(secrets).toEqual(
      expect.arrayContaining([
        "ghp_runnerEnvSecret99",
        "vck_runnerGatewayKey99",
        "worker-env-secret-value",
        "sk-dotenvSecretValue",
        "plain-dotenv-secret",
      ]),
    );
    expect(secrets).not.toContain("/usr/bin");

    const thread = redactSessionThread(
      {
        messages: [
          {
            role: "assistant",
            content:
              "used ghp_runnerEnvSecret99 and sk-dotenvSecretValue and plain-dotenv-secret",
          },
        ],
        toolCalls: [
          {
            name: "run_shell",
            input: { command: "echo vck_runnerGatewayKey99" },
            output: { stdout: "worker-env-secret-value" },
          },
        ],
        commands: [
          {
            command: "printenv GITHUB_TOKEN",
            output: "ghp_runnerEnvSecret99",
            exitCode: 0,
          },
        ],
        fileEdits: [{ path: "README.md", action: "update" }],
        commitSha: "abc",
      },
      secrets,
    );
    const stored = JSON.stringify(thread);
    expect(stored).not.toContain("ghp_runnerEnvSecret99");
    expect(stored).not.toContain("vck_runnerGatewayKey99");
    expect(stored).not.toContain("worker-env-secret-value");
    expect(stored).not.toContain("sk-dotenvSecretValue");
    expect(stored).not.toContain("plain-dotenv-secret");
    expect(stored).toContain("[redacted]");

    const artifact = redactArtifactBytes(
      Buffer.from("token=ghp_runnerEnvSecret99\n", "utf8"),
      "text/plain",
      secrets,
    ).toString("utf8");
    expect(artifact).not.toContain("ghp_runnerEnvSecret99");
    expect(artifact).toContain("[redacted]");
  });
});
