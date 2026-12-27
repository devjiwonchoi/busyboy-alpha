import { createScopedDb } from "@/lib/db/scoped";
import { withAuth } from "@/lib/with-auth";

export const dynamic = "force-dynamic";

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

    const stream = new ReadableStream({
      async start(controller) {
        const safeEnqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };

        const send = (seq: number, event: string, data: unknown) => {
          safeEnqueue(`id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        const flush = async () => {
          if (closed) return;
          const events = await db.listEventsAfter(lastSeq);
          for (const item of events) {
            send(item.seq, item.type, item.data);
            lastSeq = item.seq;
          }
        };

        await flush();
        const heartbeat = setInterval(() => {
          safeEnqueue(`: ping\n\n`);
        }, 15000);
        const poll = setInterval(() => {
          void flush();
        }, 400);

        const close = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          clearInterval(poll);
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        request.signal.addEventListener("abort", close);
      },
      cancel() {
        closed = true;
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  });
}
