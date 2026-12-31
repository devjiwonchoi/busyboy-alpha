import "server-only";

import { tool } from "ai";
import { z } from "zod";
import {
  readGithubFailedCiLogs,
  readGithubIssue,
  readGithubPullRequestChecks,
  readGithubPullRequestHead,
  readGithubPullRequestReviews,
  readGithubPullRequestStatus,
  type GithubReadContext,
} from "../github-read";
import { truncateSandboxText } from "./sandbox-security";

export const GITHUB_READ_TOOL_NAMES = [
  "github_pr_head",
  "github_pr_status",
  "github_pr_checks",
  "github_ci_logs",
  "github_pr_reviews",
  "github_issue",
] as const;

export type GithubReadToolName = (typeof GITHUB_READ_TOOL_NAMES)[number];

function publicToolResult(value: unknown): unknown {
  const text = truncateSandboxText(JSON.stringify(value), 6_000);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { text };
  }
}

function toolError(error: unknown) {
  const message =
    error instanceof Error && error.message.trim()
      ? error.message
      : "GitHub read failed.";
  return publicToolResult({ error: truncateSandboxText(message, 500) });
}

export function createGithubReadTools(ctx: GithubReadContext | null) {
  const unavailable = () =>
    publicToolResult({
      error: "GitHub read access is not available for this task repository.",
    });

  return {
    github_pr_head: tool({
      description:
        "Read the head branch of a pull request in this task repository. Use this before pushing to an existing PR.",
      inputSchema: z.object({
        prNumber: z.number().int().positive(),
      }),
      execute: async ({ prNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(await readGithubPullRequestHead({ ...ctx, prNumber }));
        } catch (error) {
          return toolError(error);
        }
      },
    }),
    github_pr_status: tool({
      description:
        "Read pull request state, draft flag, head branch, and CI state for this task repository.",
      inputSchema: z.object({
        prNumber: z.number().int().positive(),
      }),
      execute: async ({ prNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(
            await readGithubPullRequestStatus({ ...ctx, prNumber }),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
    github_pr_checks: tool({
      description: "Read check runs for a pull request in this task repository.",
      inputSchema: z.object({
        prNumber: z.number().int().positive(),
      }),
      execute: async ({ prNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(
            await readGithubPullRequestChecks({ ...ctx, prNumber }),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
    github_ci_logs: tool({
      description:
        "Read failing CI check logs for a pull request in this task repository.",
      inputSchema: z.object({
        prNumber: z.number().int().positive(),
      }),
      execute: async ({ prNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(await readGithubFailedCiLogs({ ...ctx, prNumber }));
        } catch (error) {
          return toolError(error);
        }
      },
    }),
    github_pr_reviews: tool({
      description:
        "Read pull request reviews, review comments, and review threads for this task repository.",
      inputSchema: z.object({
        prNumber: z.number().int().positive(),
      }),
      execute: async ({ prNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(
            await readGithubPullRequestReviews({ ...ctx, prNumber }),
          );
        } catch (error) {
          return toolError(error);
        }
      },
    }),
    github_issue: tool({
      description:
        "Read an issue referenced by this task, including title, body, and comments.",
      inputSchema: z.object({
        issueNumber: z.number().int().positive(),
      }),
      execute: async ({ issueNumber }) => {
        if (!ctx) return unavailable();
        try {
          return publicToolResult(await readGithubIssue({ ...ctx, issueNumber }));
        } catch (error) {
          return toolError(error);
        }
      },
    }),
  };
}
