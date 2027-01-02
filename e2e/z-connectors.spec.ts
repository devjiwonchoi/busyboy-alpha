import { expect, test } from "./fixtures";
import { openSettings } from "./nav";

test.describe("connectors 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("rejects unauthenticated connector requests", async ({ playwright, baseURL }) => {
    for (const path of [
      "/api/connectors",
      "/api/connectors/notion/connect",
      "/api/connectors/slack/connect",
    ]) {
      const request = await playwright.request.newContext({ baseURL });
      const response = await request.get(path);
      expect(response.status()).toBe(401);
      await request.dispose();
    }
  });

  test("settings lists Notion connect and Slack not configured", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings$/);
    const connections = page.getByTestId("settings-connections");
    await expect(connections).toBeVisible();
    await expect(connections.getByRole("heading", { name: "Connections" })).toBeVisible();
    await expect(page.getByTestId("settings-connector-notion-connect")).toHaveAttribute(
      "href",
      "/api/connectors/notion/connect",
    );
    await expect(page.getByTestId("settings-connector-slack-unconfigured")).toHaveText(
      "Not configured",
    );
    await expect(page.getByTestId("settings-connector-slack-connect")).toHaveCount(0);
  });

  test("Notion connect redirects to the provider authorization URL", async ({
    request,
  }) => {
    const response = await request.get("/api/connectors/notion/connect", {
      headers: { "Cache-Control": "no-cache" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(302);
    const location = response.headers().location ?? "";
    expect(location).toMatch(/^https:\/\/(mcp\.notion\.com|api\.notion\.com|www\.notion\.so)\//);
    expect(location).toContain("code_challenge");
    expect(location).toContain("code_challenge_method=S256");
    expect(location).toContain("state=");
    const cookie = response.headers()["set-cookie"] ?? "";
    expect(cookie).toContain("busyboy_connector_oauth_state");
    expect(cookie.toLowerCase()).toContain("httponly");
  });

  test("Slack write stays gated behind a Needs You approval card", async ({ page }) => {
    const headers = { "Cache-Control": "no-cache" };
    const seed = await page.request.post("/api/connectors/test-seed", {
      headers,
      data: { connectorId: "slack", accountName: "acme-slack" },
    });
    expect(seed.status()).toBe(200);

    await page.goto("/");
    await page.getByLabel("Message").fill("post to slack #general: hello from e2e");
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByTestId("connector-confirm-destination")).toHaveText(
      "Destination: Slack #general",
    );
    await expect(card.getByTestId("connector-confirm-body")).toHaveText("hello from e2e");
    await expect(card.getByText("hello from e2e")).toHaveCount(1);
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible();
    await expect(card.getByTestId("connector-confirm-edit")).toBeVisible();
    await expect(
      page.getByTestId("result-card").filter({ hasText: "Posted to Slack" }),
    ).toHaveCount(0);

    await card.getByTestId("connector-confirm-edit").click();
    await expect(card.getByTestId("connector-confirm-approve")).toHaveCount(0);
    await expect(card.getByTestId("connector-confirm-decided")).toHaveText("Edit requested");
    await expect(
      page.getByTestId("result-card").filter({ hasText: "Posted to Slack" }),
    ).toHaveCount(0);

    await page.getByLabel("Message").fill("post to slack #general: ship it");
    await page.getByRole("button", { name: "Send" }).click();
    const nextCard = page.getByTestId("connector-confirmation-card").last();
    await expect(nextCard.getByTestId("connector-confirm-approve")).toBeVisible({
      timeout: 45_000,
    });
    await expect(nextCard.getByTestId("connector-confirm-destination")).toHaveText(
      "Destination: Slack #general",
    );
    await expect(nextCard.getByTestId("connector-confirm-body")).toHaveText("ship it");
    await nextCard.getByTestId("connector-confirm-approve").click();
    await expect(page.getByTestId("result-card").last()).toContainText("Posted to Slack", {
      timeout: 45_000,
    });
  });

  test("Disconnect removes the stored connection and expires pending actions", async ({
    page,
  }) => {
    const headers = { "Cache-Control": "no-cache" };
    const seed = await page.request.post("/api/connectors/test-seed", {
      headers,
      data: { connectorId: "slack", accountName: "acme-slack" },
    });
    expect(seed.status()).toBe(200);

    await page.goto("/");
    await page.getByLabel("Message").fill("post to slack #general: revoke me");
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByTestId("connector-confirmation-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.getByTestId("connector-confirm-approve")).toBeVisible();
    await openSettings(page);
    await expect(page.getByTestId("settings-connector-slack-status")).toHaveText(
      "acme-slack",
    );
    await page.getByTestId("settings-connector-slack-disconnect").click();
    await expect(page.getByTestId("settings-connector-slack-status")).not.toHaveText(
      "acme-slack",
    );
    await expect(page.getByTestId("settings-connector-slack-disconnect")).toHaveCount(0);

    const listed = await page.request.get("/api/connectors", { headers });
    expect(listed.ok()).toBe(true);
    const body = (await listed.json()) as {
      connectors?: Array<{ id: string; status: string; accountName: string | null }>;
    };
    const slack = body.connectors?.find((row) => row.id === "slack");
    expect(slack?.status).not.toBe("connected");
    expect(slack?.accountName).toBeNull();

    await page.getByTestId("settings-back").click();
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.getByTestId("connector-confirm-approve").click();
    await expect(
      page.getByTestId("result-card").filter({ hasText: "Posted to Slack" }),
    ).toHaveCount(0);
    await expect(page.getByText(/expired because the connection changed/i)).toBeVisible();
  });
});
