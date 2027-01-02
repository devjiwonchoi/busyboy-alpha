import { isClientDisconnectError } from "@/lib/client-disconnect";
import { createScopedDb } from "@/lib/db/scoped";
import {
  SSE_CLOSE_BEFORE_MS,
  SSE_HEARTBEAT_MS,
  SSE_STALE_CHECK_MS,
  ssePaddingComment,
  ssePollDelayMs,
} from "@/lib/sse-poll";
import { withAuth } from "@/lib/with-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function parseLastEventId(request: Request): number {
  const header = request.headers.get("last-event-id");
  const url = new URL(request.url);
  const raw = header || url.searchParams.get("lastEventId") || "0";
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const db = createScopedDb(user.id);
    let lastSeq = parseLastEventId(request);
    const encoder = new TextEncoder();
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let lifetime: ReturnType<typeof setTimeout> | undefined;
    let lastStaleCheck = Date.now();
    let lastEventAt = Date.now();
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;

    const stop = () => {
      if (closed) return;
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      if (poll) clearTimeout(poll);
      if (lifetime) clearTimeout(lifetime);
      heartbeat = undefined;
      poll = undefined;
      lifetime = undefined;
      try {
        controllerRef?.close();
      } catch {
        // The client already cancelled the stream.
      }
    };

    const stream = new ReadableStream({
      async start(controller) {
        controllerRef = controller;

        const safeEnqueue = (chunk: string) => {
          if (closed || request.signal.aborted) {
            stop();
            return;
          }
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            stop();
          }
        };

        const send = (seq: number, event: string, data: unknown) => {
          safeEnqueue(`id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        const flush = async () => {
          if (closed || request.signal.aborted) {
            stop();
            return;
          }
          try {
            if (Date.now() - lastStaleCheck >= SSE_STALE_CHECK_MS) {
              lastStaleCheck = Date.now();
              const { resolveStalePendingReplies } = await import("@/lib/stale-replies");
              await resolveStalePendingReplies(user.id);
            }
            const maxSeq = await db.maxUserStreamSeq();
            if (maxSeq <= lastSeq) {
              return;
            }
            const events = await db.listEventsAfter(lastSeq);
            if (closed || request.signal.aborted) {
              stop();
              return;
            }
            for (const item of events) {
              send(item.seq, item.type, item.data);
              lastSeq = item.seq;
              lastEventAt = Date.now();
            }
            if (events.length > 0) {
              safeEnqueue(ssePaddingComment());
            }
          } catch (error) {
            if (isClientDisconnectError(error) || request.signal.aborted) {
              stop();
              return;
            }
            throw error;
          }
        };

        const schedulePoll = () => {
          if (closed || request.signal.aborted) {
            stop();
            return;
          }
          poll = setTimeout(() => {
            void flush()
              .catch((error) => {
                if (isClientDisconnectError(error) || request.signal.aborted) {
                  stop();
                  return;
                }
                console.error("[busyboy] SSE flush failed", error);
                stop();
              })
              .finally(() => {
                schedulePoll();
              });
          }, ssePollDelayMs(Date.now() - lastEventAt));
        };

        request.signal.addEventListener("abort", stop, { once: true });
        if (request.signal.aborted) {
          stop();
          return;
        }

        // First bytes must leave before DB work so EventSource opens immediately.
        safeEnqueue(`retry: 800\n: connected\n\n${ssePaddingComment()}`);
        safeEnqueue(`event: heartbeat\ndata: {}\n\n`);
        lifetime = setTimeout(() => {
          safeEnqueue(`: reconnect\n\n`);
          stop();
        }, SSE_CLOSE_BEFORE_MS);
        heartbeat = setInterval(() => {
          safeEnqueue(`event: heartbeat\ndata: {}\n\n`);
        }, SSE_HEARTBEAT_MS);

        await flush();
        if (closed) return;
        schedulePoll();
      },
      cancel() {
        stop();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  });
}
