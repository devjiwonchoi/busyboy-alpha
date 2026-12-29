import { getAuth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

function isSignUpPath(request: Request): boolean {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  return pathname === "/api/auth/sign-up/email" || pathname.endsWith("/sign-up/email");
}

async function handler(request: Request) {
  if (request.method === "POST" && isSignUpPath(request)) {
    return Response.json(
      { error: "Email and password sign up is not enabled" },
      { status: 400 },
    );
  }
  const auth = await getAuth();
  const next = toNextJsHandler(auth);
  if (request.method === "GET") return next.GET(request);
  return next.POST(request);
}

export const GET = handler;
export const POST = handler;
