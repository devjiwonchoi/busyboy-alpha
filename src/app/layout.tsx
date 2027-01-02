import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { SessionPushGuard } from "@/components/session-push-guard";
import "./globals.css";

const inter = localFont({
  src: "./fonts/Inter-Variable.ttf",
  display: "swap",
  variable: "--font-inter",
  weight: "100 900",
  fallback: [
    "ui-sans-serif",
    "system-ui",
    "-apple-system",
    "Segoe UI",
    "sans-serif",
  ],
});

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
    <html lang="en" className={`${inter.variable} h-dvh overflow-hidden`}>
      <body className="h-dvh overflow-hidden">
        <ServiceWorkerRegister />
        <SessionPushGuard />
        {children}
      </body>
    </html>
  );
}
