import { createScopedDb } from "@/lib/db/scoped";
import type { RunnerJobResult } from "@/lib/db/schema";
import { bearerToken, runnerFromToken } from "@/lib/runner/pairing";
import { renewTaskLease } from "@/lib/runner/lease";
import {
  collectRunnerSecrets,
  redactSessionText,
  redactSessionThread,
} from "@/lib/runner/redact-session";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const runner = await runnerFromToken(bearerToken(request));
  if (!runner) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as
    | {
        action?: unknown;
        result?: RunnerJobResult;
        error?: unknown;
        limitResetAt?: unknown;
      }
    | null;
  const db = createScopedDb(runner.userId);
  const job = await db.getRunnerJob(id);
  if (!job || job.runnerId !== runner.id) {
    return Response.json({ error: "Job not found" }, { status: 404 });
  }

  if (body?.action === "renew") {
    const task = await db.getTask(job.taskId);
    if (!task || task.leasedBy !== runner.id) {
      return Response.json({ error: "Lease is not held" }, { status: 409 });
    }
    const renewed = await renewTaskLease({
      userId: runner.userId,
      taskId: job.taskId,
      runnerId: runner.id,
      attempt: task.attempt,
    });
    if (!renewed) {
      return Response.json({ error: "Lease is not held" }, { status: 409 });
    }
    return Response.json({ ok: true });
  }

  if (body?.action === "limit") {
    const resetAt =
      typeof body.limitResetAt === "string" ? body.limitResetAt : null;
    await db.heartbeatRunner(runner.id, {
      lastHeartbeatAt: new Date(),
      capabilities: {
        ...(runner.capabilities ?? {}),
        limitHit: true,
        limitResetAt: resetAt,
      },
    });
    const finished = await db.finishRunnerJob({
      jobId: job.id,
      runnerId: runner.id,
      status: "limit",
      error: resetAt
        ? `Waiting for the local runner subscription limit to reset at ${resetAt}.`
        : "The local runner hit a subscription limit.",
    });
    if (!finished) {
      return Response.json({ error: "Job is not running" }, { status: 409 });
    }
    return Response.json({ ok: true });
  }

  if (body?.action === "fail") {
    const finished = await db.finishRunnerJob({
      jobId: job.id,
      runnerId: runner.id,
      status: "failed",
      error: redactSessionText(
        typeof body.error === "string" ? body.error : "The local runner failed.",
        collectRunnerSecrets(process.env),
      ),
    });
    if (!finished) {
      return Response.json({ error: "Job is not running" }, { status: 409 });
    }
    return Response.json({ ok: true });
  }

  if (body?.action === "complete") {
    if (!body.result || typeof body.result.output !== "string") {
      return Response.json({ error: "Result is required" }, { status: 400 });
    }
    const secrets = collectRunnerSecrets(process.env);
    const result = {
      ...body.result,
      output: redactSessionText(body.result.output, secrets),
      detail: redactSessionText(body.result.detail ?? body.result.output, secrets),
      memoryNote: redactSessionText(body.result.memoryNote ?? "", secrets),
      commandsRun: (body.result.commandsRun ?? []).map((command) =>
        redactSessionText(command, secrets),
      ),
      diffStat: redactSessionText(body.result.diffStat ?? "", secrets),
      session: body.result.session
        ? {
            ...body.result.session,
            thread: redactSessionThread(body.result.session.thread, secrets),
          }
        : undefined,
    };
    const finished = await db.finishRunnerJob({
      jobId: job.id,
      runnerId: runner.id,
      status: "done",
      result,
    });
    if (!finished) {
      return Response.json({ error: "Job is not running" }, { status: 409 });
    }
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown action" }, { status: 400 });
}
