import { getAuth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

async function handler(request: Request) {
  const auth = await getAuth();
  const next = toNextJsHandler(auth);
  if (request.method === "GET") return next.GET(request);
  return next.POST(request);
}

export const GET = handler;
export const POST = handler;
