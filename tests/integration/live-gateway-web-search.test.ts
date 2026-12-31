import { describe, expect, it } from "vitest";
import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import { searchPublicWeb } from "@/lib/agent/web-tools";
import { getGatewayModel } from "@/lib/agent/gateway-provider";

const live = process.env.BUSYBOY_LIVE_GATEWAY === "1";

describe("live AI Gateway web search", () => {
  it.skipIf(!live)("runs web_search against the real provider and returns results", async () => {
    if (!process.env.AI_GATEWAY_API_KEY?.trim() && !process.env.VERCEL_OIDC_TOKEN?.trim()) {
      throw new Error(
        "Live Gateway web search did not run. AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN is missing.",
      );
    }
    process.env.BUSYBOY_AGENT_PROVIDER = "gateway";
    const result = await searchPublicWeb("latest stable Next.js version");
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results[0]?.url).toMatch(/^https?:\/\//);

    const loop = await generateText({
      model: getGatewayModel(),
      tools: {
        web_search: tool({
          description: "Search the public web.",
          inputSchema: z.object({ query: z.string().trim().min(1).max(128) }),
          execute: async ({ query }) => searchPublicWeb(query),
        }),
      },
      toolChoice: "auto",
      stopWhen: isStepCount(4),
      prompt: "Search the web for the latest stable Next.js version and cite a source URL.",
    });
    const calledSearch = (loop.toolCalls ?? []).some((call) => call.toolName === "web_search");
    expect(calledSearch).toBe(true);
    const searchOutput = (loop.toolResults ?? []).find((row) => row.toolName === "web_search");
    const output = searchOutput?.output as { results?: Array<{ url?: string }> } | undefined;
    expect(output?.results?.length ?? 0).toBeGreaterThan(0);
  });
});
