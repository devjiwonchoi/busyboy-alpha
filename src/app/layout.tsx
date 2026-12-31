import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { SessionPushGuard } from "@/components/session-push-guard";
import "./globals.css";

export const metadata: Metadata = {
  title: "BusyBoy",
  description: "Align on the end state, then receive the result.",
  applicationName: "BusyBoy",
  appleWebApp: {
    capable: true,
    title: "BusyBoy",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#111827",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-dvh overflow-x-hidden">
        <ServiceWorkerRegister />
        <SessionPushGuard />
        {children}
      </body>
    </html>
  );
}
