import { getAuth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

function isSignUpPath(request: Request): boolean {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  return pathname === "/api/auth/sign-up/email" || pathname.endsWith("/sign-up/email");
}

function isSignInPath(request: Request): boolean {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  return pathname === "/api/auth/sign-in/email" || pathname.endsWith("/sign-in/email");
}

function signInServerError(status: number): Response {
  return Response.json(
    {
      message: `Server error while signing in (${status}). Try again or check the deploy.`,
    },
    { status },
  );
}

async function readResponseBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

async function handler(request: Request) {
  if (request.method === "POST" && isSignUpPath(request)) {
    return Response.json(
      { error: "Email and password sign up is not enabled" },
      { status: 400 },
    );
  }
  try {
    const auth = await getAuth();
    const next = toNextJsHandler(auth);
    const response =
      request.method === "GET" ? await next.GET(request) : await next.POST(request);
    if (request.method === "POST" && isSignInPath(request) && response.status >= 500) {
      const body = await readResponseBody(response);
      console.error("[busyboy] Sign-in failed", {
        status: response.status,
        body: body || "(empty)",
      });
      if (!body.trim()) return signInServerError(response.status);
      return new Response(body, {
        status: response.status,
        headers: response.headers,
      });
    }
    return response;
  } catch (error) {
    console.error("[busyboy] Auth request failed", error);
    if (request.method === "POST" && isSignInPath(request)) {
      return signInServerError(500);
    }
    return Response.json(
      { message: "Server error during authentication (500). Try again or check the deploy." },
      { status: 500 },
    );
  }
}

export const GET = handler;
export const POST = handler;
