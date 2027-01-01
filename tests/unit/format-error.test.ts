import { describe, expect, it } from "vitest";
import "../helpers";
import {
  formatErrorForUser,
  isGatewayInsufficientFundsError,
  isGatewayInsufficientFundsText,
} from "@/lib/format-error";

describe("formatErrorForUser", () => {
  it("includes the error name, status, message, and cause", () => {
    const error = new Error("No authentication provided");
    error.name = "GatewayAuthenticationError";
    (error as Error & { statusCode: number }).statusCode = 401;
    error.cause = new Error("The 'x-vercel-oidc-token' header is missing from the request.");

    const formatted = formatErrorForUser(error);
    expect(formatted.errorName).toBe("GatewayAuthenticationError");
    expect(formatted.statusCode).toBe(401);
    expect(formatted.content).toContain("GatewayAuthenticationError");
    expect(formatted.content).toContain("401");
    expect(formatted.content).toContain("No authentication provided");
    expect(formatted.content).toContain("x-vercel-oidc-token");
  });

  it("redacts bearer tokens, API keys, JWTs, and connection strings", () => {
    const error = new Error(
      [
        "Authorization Bearer abc.def.ghi",
        "key sk-liveSecretValue123",
        "gateway vck_liveSecretValue123",
        "jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature",
        "db postgres://user:password@db.example.com:5432/busyboy",
        "github ghp_secretvalue123",
      ].join(" | "),
    );
    error.name = "APICallError";
    (error as Error & { statusCode: number }).statusCode = 401;

    const formatted = formatErrorForUser(error);
    expect(formatted.content).toContain("APICallError");
    expect(formatted.content).toContain("[redacted]");
    expect(formatted.content).not.toContain("sk-liveSecretValue123");
    expect(formatted.content).not.toContain("vck_liveSecretValue123");
    expect(formatted.content).not.toContain("Bearer abc.def.ghi");
    expect(formatted.content).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");
    expect(formatted.content).not.toContain("postgres://user:password@");
    expect(formatted.content).not.toContain("ghp_secretvalue123");
    expect(formatted.message).not.toContain("sk-liveSecretValue123");
  });

  it("hints Settings or a free-tier model for gateway free-tier 403s", () => {
    const error = new Error("No providers available: no_providers_available");
    error.name = "RestrictedModelsError";
    (error as Error & { statusCode: number }).statusCode = 403;

    const formatted = formatErrorForUser(error);
    expect(formatted.content).toContain("RestrictedModelsError");
    expect(formatted.content).toContain("403");
    expect(formatted.content).toContain("no_providers_available");
    expect(formatted.content).toContain(
      "Add your AI Gateway key in Settings or pick a free-tier model.",
    );
  });

  it("detects Gateway 402 insufficient_funds as a structured error", () => {
    const error = new Error(
      "AI Gateway requires a positive credit balance for all requests (including BYOK requests).",
    );
    error.name = "GatewayInternalServerError";
    (error as Error & { statusCode: number; type: string }).statusCode = 402;
    (error as Error & { statusCode: number; type: string }).type = "insufficient_funds";

    const formatted = formatErrorForUser(error);
    expect(formatted.statusCode).toBe(402);
    expect(isGatewayInsufficientFundsError(error, formatted)).toBe(true);
    expect(isGatewayInsufficientFundsText(formatted.content)).toBe(true);
  });
});
