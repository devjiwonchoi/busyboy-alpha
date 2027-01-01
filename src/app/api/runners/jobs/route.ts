import { createScopedDb } from "@/lib/db/scoped";
import { parseGithubRepoFullName } from "@/lib/agent/sandbox-security";
import { resolveSandboxGithubToken } from "@/lib/github-app";
import { bearerToken, runnerFromToken } from "@/lib/runner/pairing";
import { renewTaskLease } from "@/lib/runner/lease";

export async function GET(request: Request) {
  const runner = await runnerFromToken(bearerToken(request));
  if (!runner) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = createScopedDb(runner.userId);
  const job = await db.claimRunnerJob(runner.id);
  if (!job) return Response.json({ job: null });
  const task = await db.getTask(job.taskId);
  if (task?.leasedBy === runner.id) {
    await renewTaskLease({
      userId: runner.userId,
      taskId: job.taskId,
      runnerId: runner.id,
      attempt: task.attempt,
    });
  }
  let githubToken: string | null = null;
  const fullName = job.input.repoFullName?.trim();
  if (fullName) {
    try {
      const repo = parseGithubRepoFullName(fullName);
      githubToken = await resolveSandboxGithubToken({
        userId: runner.userId,
        owner: repo.owner,
        repo: repo.repo,
      });
    } catch {
      githubToken = null;
    }
  }
  return Response.json({
    job: {
      id: job.id,
      taskId: job.taskId,
      attempt: job.attempt,
      input: { ...job.input, githubToken },
    },
  });
}
