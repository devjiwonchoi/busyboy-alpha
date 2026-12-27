import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const testAuth =
    process.env.BUSYBOY_TEST_AUTH === "1" &&
    process.env.NODE_ENV !== "production" &&
    process.env.VERCEL_ENV !== "production";

  if (testAuth && !request.cookies.get("busyboy_test_user")) {
    const response = NextResponse.next();
    response.cookies.set("busyboy_test_user", "tester", { path: "/" });
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.well-known/workflow/).*)"],
};
