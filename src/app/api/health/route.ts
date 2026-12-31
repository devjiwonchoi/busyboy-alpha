import { pingDb } from "@/lib/db/client";

export async function GET() {
  try {
    await pingDb();
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[busyboy] Health check failed", error);
    return Response.json({ ok: false }, { status: 500 });
  }
}
