import { handleSandboxNpmProxy } from "@/lib/agent/sandbox-npm-proxy";
import { defineSandboxProxy } from "@vercel/sandbox/proxy";

export const runtime = "nodejs";
export const maxDuration = 60;

const proxy = defineSandboxProxy((request) => handleSandboxNpmProxy(request));

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
