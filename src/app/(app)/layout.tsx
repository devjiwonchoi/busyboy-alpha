import { Suspense, type ReactNode } from "react";
import { ChatApp } from "@/components/chat-app";
import { isTestAuthEnabled } from "@/lib/env";
import { getSessionUser } from "@/lib/session";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user && !isTestAuthEnabled()) {
    redirect("/sign-in");
  }
  return (
    <>
      <Suspense fallback={null}>
        <ChatApp
          testAuth={isTestAuthEnabled()}
          testUserId={isTestAuthEnabled() ? (user?.id ?? "tester") : undefined}
          userId={user?.id ?? null}
        />
      </Suspense>
      {children}
    </>
  );
}
