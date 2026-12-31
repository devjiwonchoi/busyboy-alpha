import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";

const generateTextMock = vi.hoisted(() => vi.fn());
const blobPutMock = vi.hoisted(() => vi.fn());
const blobGetMock = vi.hoisted(() => vi.fn());

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    generateText: (...args: unknown[]) => generateTextMock(...args),
  };
});

vi.mock("@vercel/blob", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vercel/blob")>();
  return {
    ...actual,
    put: (...args: unknown[]) => blobPutMock(...args),
    get: (...args: unknown[]) => blobGetMock(...args),
  };
});

import { POST as postAttachment } from "@/app/api/attachments/route";
import { POST as postMessages } from "@/app/api/messages/route";
import { runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { runMainRouter } from "@/lib/agent/main";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { authedRequest } from "../helpers";

const PNG_400x200 = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000190000000c80802000000497720b5000002054944415478daedd4310d00000804b1778244b4e208150c244daae0864bf500bc100900c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c803b0b54bb90955ffcbe6d0000000049454e44ae426082",
  "hex",
);

const CLASSIFY_BLIND_REPLY = "첨부된 이미지가 보이지 않아요";
const CHAT_SEES_IMAGE = "I can see a 400 by 200 image.";

type GenerateTextCall = {
  prompt?: unknown;
  messages?: Array<{
    role: string;
    content: Array<{
      type: string;
      text?: string;
      mediaType?: string;
      data?: Uint8Array;
      filename?: string;
    }>;
  }>;
};

function usage() {
  return { inputTokens: 8, outputTokens: 8, totalTokens: 16 };
}

function blobStream(bytes: Buffer) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
}

function oidcRequest(
  url: string,
  init: RequestInit & { userId?: string } = {},
) {
  const headers = new Headers(init.headers);
  headers.set("x-vercel-oidc-token", "oidc-test-token");
  return authedRequest(url, { ...init, headers });
}

async function uploadPng(useOidc: boolean) {
  const form = new FormData();
  form.set("file", new File([PNG_400x200], "shot-400x200.png", { type: "image/png" }));
  const request = (useOidc ? oidcRequest : authedRequest)(
    "http://localhost/api/attachments",
    {
      method: "POST",
      userId: "tester",
      body: form,
    },
  );
  const uploaded = await postAttachment(request);
  expect(uploaded.status).toBe(201);
  return ((await uploaded.json()) as { attachment: { id: string } }).attachment.id;
}

async function sendImageMessage(attachmentId: string, useOidc: boolean) {
  const request = (useOidc ? oidcRequest : authedRequest)(
    "http://localhost/api/messages",
    {
      method: "POST",
      userId: "tester",
      body: JSON.stringify({
        content: "이 이미지에 뭐가 보여?",
        attachmentIds: [attachmentId],
      }),
    },
  );
  const posted = await postMessages(request);
  expect(posted.status).toBe(202);
  const body = (await posted.json()) as { id: string };
  const db = createScopedDb("tester");
  await vi.waitFor(async () => {
    const rows = await db.listMessages();
    expect(
      rows.some(
        (row) =>
          (row.role === "assistant" && row.kind !== "status") || row.kind === "error",
      ),
    ).toBe(true);
  });
  const rows = await db.listMessages();
  if (!rows.some((row) => row.role === "assistant" && row.kind !== "status")) {
    await runWithCapturedGatewayAuth("oidc-test-token", () =>
      runMainRouter("tester", body.id),
    );
  }
  return { db, messageId: body.id };
}

function chatCalls(): GenerateTextCall[] {
  return generateTextMock.mock.calls
    .map((call) => call[0] as GenerateTextCall)
    .filter((input) => Array.isArray(input.messages));
}

function fileParts(call: GenerateTextCall) {
  return (call.messages ?? []).flatMap((message) =>
    (message.content ?? []).filter((part) => part.type === "file"),
  );
}

describe("production image attachments reach the chat model", () => {
  const originalEnv = {
    provider: process.env.BUSYBOY_AGENT_PROVIDER,
    store: process.env.BUSYBOY_ATTACHMENT_STORE,
    blobStoreId: process.env.BLOB_STORE_ID,
    blobToken: process.env.BLOB_READ_WRITE_TOKEN,
    vercel: process.env.VERCEL,
    oidc: process.env.VERCEL_OIDC_TOKEN,
  };

  beforeEach(async () => {
    await resetDbForTests();
    generateTextMock.mockReset();
    blobPutMock.mockReset();
    blobGetMock.mockReset();
    process.env.BUSYBOY_AGENT_PROVIDER = "gateway";
    generateTextMock.mockImplementation(async (input: GenerateTextCall) => {
      if (Array.isArray(input.messages)) {
        return { text: CHAT_SEES_IMAGE, usage: usage() };
      }
      if (
        typeof input.prompt === "string" &&
        (input.prompt.includes("Awaiting confirmation") ||
          input.prompt.includes("Recent conversation:"))
      ) {
        if (input.prompt.includes("Awaiting confirmation")) {
          return {
            output: {
              kind: "chat",
              confirmAction: null,
              reply: CLASSIFY_BLIND_REPLY,
              targetTaskId: null,
            },
            usage: usage(),
          };
        }
        return { text: CHAT_SEES_IMAGE, usage: usage() };
      }
      return {
        output: {
          kind: "chat",
          confirmAction: null,
          reply: CLASSIFY_BLIND_REPLY,
          targetTaskId: null,
        },
        text: CHAT_SEES_IMAGE,
        usage: usage(),
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.BUSYBOY_AGENT_PROVIDER = originalEnv.provider;
    process.env.BUSYBOY_ATTACHMENT_STORE = originalEnv.store;
    if (originalEnv.blobStoreId === undefined) delete process.env.BLOB_STORE_ID;
    else process.env.BLOB_STORE_ID = originalEnv.blobStoreId;
    if (originalEnv.blobToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = originalEnv.blobToken;
    if (originalEnv.vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalEnv.vercel;
    if (originalEnv.oidc === undefined) delete process.env.VERCEL_OIDC_TOKEN;
    else process.env.VERCEL_OIDC_TOKEN = originalEnv.oidc;
  });

  it("sends uploaded image bytes to gateway chat even when classify replies first", async () => {
    const attachmentId = await uploadPng(false);
    const { db } = await sendImageMessage(attachmentId, false);

    const classify = generateTextMock.mock.calls
      .map((call) => call[0] as GenerateTextCall)
      .find((input) => typeof input.prompt === "string");
    expect(classify?.prompt).toEqual(expect.stringContaining("이 이미지에 뭐가 보여?"));
    expect(classify?.messages).toBeUndefined();

    const chats = chatCalls();
    expect(chats.length).toBeGreaterThan(0);
    const imageChat = chats.find((call) => fileParts(call).length > 0);
    expect(imageChat).toBeTruthy();
    const isolatedPrompt = JSON.stringify(imageChat);
    expect(isolatedPrompt).not.toContain("Memories:");
    expect(isolatedPrompt).not.toContain("Recent conversation:");
    const parts = fileParts(imageChat!);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.mediaType).toBe("image/png");
    expect(parts[0]?.filename).toBe("shot-400x200.png");
    expect(Buffer.from(parts[0]!.data!).equals(PNG_400x200)).toBe(true);

    const replies = (await db.listMessages()).filter(
      (row) => row.role === "assistant" && row.kind !== "status",
    );
    expect(replies.at(-1)?.content).toBe(CHAT_SEES_IMAGE);
    expect(replies.at(-1)?.content).not.toBe(CLASSIFY_BLIND_REPLY);
  });

  it("reads a private Blob image through BLOB_STORE_ID and OIDC before building chat parts", async () => {
    process.env.BUSYBOY_ATTACHMENT_STORE = "blob";
    process.env.BLOB_STORE_ID = "store_testblob";
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.VERCEL = "1";

    blobPutMock.mockResolvedValue({
      url: "https://store_testblob.private.blob.vercel-storage.com/users/tester/id",
      pathname: "users/tester/id",
    });
    blobGetMock.mockImplementation(async () => ({
      statusCode: 200,
      stream: blobStream(PNG_400x200),
      headers: new Headers(),
      blob: {
        url: "https://store_testblob.private.blob.vercel-storage.com/users/tester/id",
        downloadUrl:
          "https://store_testblob.private.blob.vercel-storage.com/users/tester/id",
        pathname: "users/tester/id",
        contentType: "image/png",
        size: PNG_400x200.byteLength,
        uploadedAt: new Date(),
        contentDisposition: "inline",
        cacheControl: "private",
        etag: "etag",
      },
    }));

    const attachmentId = await uploadPng(true);
    expect(blobPutMock).toHaveBeenCalled();
    const putOptions = blobPutMock.mock.calls[0]?.[2] as {
      access?: string;
      storeId?: string;
      oidcToken?: string;
    };
    expect(putOptions.access).toBe("private");
    expect(putOptions.storeId).toBe("store_testblob");
    expect(putOptions.oidcToken).toBe("oidc-test-token");

    const { db } = await sendImageMessage(attachmentId, true);
    expect(blobGetMock).toHaveBeenCalled();
    const getOptions = blobGetMock.mock.calls.at(-1)?.[1] as {
      access?: string;
      storeId?: string;
      oidcToken?: string;
    };
    expect(getOptions.access).toBe("private");
    expect(getOptions.storeId).toBe("store_testblob");
    expect(getOptions.oidcToken).toBe("oidc-test-token");

    const imageChat = chatCalls().find((call) => fileParts(call).length > 0);
    const parts = fileParts(imageChat!);
    expect(parts).toHaveLength(1);
    expect(Buffer.from(parts[0]!.data!).equals(PNG_400x200)).toBe(true);
    expect(JSON.stringify(imageChat)).not.toContain("Memories:");
    expect(JSON.stringify(imageChat)).not.toContain("Recent conversation:");
    const replies = (await db.listMessages()).filter(
      (row) => row.role === "assistant" && row.kind !== "status",
    );
    expect(replies.at(-1)?.content).toBe(CHAT_SEES_IMAGE);
  });
});
