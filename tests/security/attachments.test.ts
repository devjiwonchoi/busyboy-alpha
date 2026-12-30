import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { POST as postAttachment } from "@/app/api/attachments/route";
import { GET as getAttachment } from "@/app/api/attachments/[id]/route";
import { POST as postMessages } from "@/app/api/messages/route";
import { resetDbForTests } from "@/lib/db/client";
import { authedRequest } from "../helpers";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

function uploadRequest(userId: string, file: File) {
  const form = new FormData();
  form.set("file", file);
  return authedRequest("http://localhost/api/attachments", {
    method: "POST",
    userId,
    body: form,
  });
}

describe("attachment security", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("returns 401 for unauthenticated upload and download", async () => {
    const form = new FormData();
    form.set("file", new File([PNG], "shot.png", { type: "image/png" }));
    const upload = await postAttachment(
      new Request("http://localhost/api/attachments", { method: "POST", body: form }),
    );
    const download = await getAttachment(new Request("http://localhost/api/attachments/abc"), {
      params: Promise.resolve({ id: "abc" }),
    });
    expect(upload.status).toBe(401);
    expect(download.status).toBe(401);
  });

  it("lets the owner read a private attachment and hides it from others", async () => {
    const uploaded = await postAttachment(
      uploadRequest("alice", new File([PNG], "shot.png", { type: "image/png" })),
    );
    expect(uploaded.status).toBe(201);
    const body = (await uploaded.json()) as { attachment: { id: string } };
    const id = body.attachment.id;

    const alice = await getAttachment(
      authedRequest(`http://localhost/api/attachments/${id}`, { userId: "alice" }),
      { params: Promise.resolve({ id }) },
    );
    expect(alice.status).toBe(200);
    expect(alice.headers.get("x-content-type-options")).toBe("nosniff");
    expect(alice.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await alice.arrayBuffer()).equals(PNG)).toBe(true);

    const bob = await getAttachment(
      authedRequest(`http://localhost/api/attachments/${id}`, { userId: "bob" }),
      { params: Promise.resolve({ id }) },
    );
    expect(bob.status).toBe(404);
  });

  it("rejects another user's attachment id on send", async () => {
    const uploaded = await postAttachment(
      uploadRequest("alice", new File([PNG], "shot.png", { type: "image/png" })),
    );
    const body = (await uploaded.json()) as { attachment: { id: string } };
    const response = await postMessages(
      authedRequest("http://localhost/api/messages", {
        method: "POST",
        userId: "bob",
        body: JSON.stringify({ content: "look", attachmentIds: [body.attachment.id] }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("rejects oversized uploads on the server", async () => {
    const bytes = Buffer.alloc(10 * 1024 * 1024 + 8, 7);
    const response = await postAttachment(
      uploadRequest("tester", new File([bytes], "huge.txt", { type: "text/plain" })),
    );
    expect(response.status).toBe(413);
    expect(((await response.json()) as { error: string }).error).toMatch(/too large/i);
  });

  it("rejects cross-origin uploads", async () => {
    const form = new FormData();
    form.set("file", new File([PNG], "shot.png", { type: "image/png" }));
    const response = await postAttachment(
      authedRequest("http://localhost/api/attachments", {
        method: "POST",
        userId: "tester",
        headers: { origin: "https://evil.example" },
        body: form,
      }),
    );
    expect(response.status).toBe(403);
  });

  it("rejects html uploads and serves owned files with nosniff", async () => {
    const html = await postAttachment(
      uploadRequest(
        "tester",
        new File(["<html><script>alert(1)</script></html>"], "page.html", {
          type: "text/html",
        }),
      ),
    );
    expect(html.status).toBe(400);

    const uploaded = await postAttachment(
      uploadRequest("tester", new File([PNG], "shot.png", { type: "image/png" })),
    );
    const body = (await uploaded.json()) as { attachment: { id: string } };
    const download = await getAttachment(
      authedRequest(`http://localhost/api/attachments/${body.attachment.id}`, {
        userId: "tester",
      }),
      { params: Promise.resolve({ id: body.attachment.id }) },
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("content-security-policy")).toContain("sandbox");
    expect(download.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });
});
