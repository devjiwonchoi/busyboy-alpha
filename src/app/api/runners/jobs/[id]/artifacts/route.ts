import { createScopedDb } from "@/lib/db/scoped";
import type { StepSessionArtifactKind, StepSessionThreadRef } from "@/lib/db/schema";
import { attachmentStorageKey, putAttachmentBytes } from "@/lib/attachments/storage";
import { sanitizeAttachmentFilename } from "@/lib/attachments/validate";
import { newId } from "@/lib/ids";
import { bearerToken, runnerFromToken } from "@/lib/runner/pairing";
import { contentTypeFor } from "@/lib/runner/cli-session";
import { MAX_STEP_ARTIFACT_BYTES } from "@/lib/runner/step-session";
import { collectRunnerSecrets, redactArtifactBytes } from "@/lib/runner/redact-session";

const KINDS = new Set(["screenshot", "image", "video", "file"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const runner = await runnerFromToken(bearerToken(request));
  if (!runner) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const db = createScopedDb(runner.userId);
  const job = await db.getRunnerJob(id);
  if (!job || job.runnerId !== runner.id || job.status !== "running") {
    return Response.json({ error: "Job not found" }, { status: 404 });
  }
  const body = (await request.json().catch(() => null)) as
    | {
        name?: unknown;
        contentType?: unknown;
        kind?: unknown;
        threadRef?: StepSessionThreadRef;
        bytesBase64?: unknown;
      }
    | null;
  const name = sanitizeAttachmentFilename(
    typeof body?.name === "string" ? body.name : "",
  );
  const contentType = contentTypeFor(name);
  const kind = typeof body?.kind === "string" ? body.kind : "";
  const bytesBase64 = typeof body?.bytesBase64 === "string" ? body.bytesBase64 : "";
  if (!name || !KINDS.has(kind) || !bytesBase64) {
    return Response.json({ error: "Artifact is required" }, { status: 400 });
  }
  const uploaded = Buffer.from(bytesBase64, "base64");
  if (uploaded.byteLength === 0 || uploaded.byteLength > MAX_STEP_ARTIFACT_BYTES) {
    return Response.json({ error: "Artifact is too large" }, { status: 400 });
  }
  const bytes = redactArtifactBytes(
    uploaded,
    contentType,
    collectRunnerSecrets(process.env),
  );
  const threadRef =
    body?.threadRef &&
    typeof body.threadRef.index === "number" &&
    ["message", "tool", "command", "file"].includes(body.threadRef.kind)
      ? body.threadRef
      : { kind: "file" as const, index: 0 };
  const artifactId = newId();
  const storageKey = attachmentStorageKey(runner.userId, artifactId);
  await putAttachmentBytes(storageKey, bytes, contentType);
  const saved = await db.insertTaskStepArtifact({
    id: artifactId,
    sessionId: null,
    taskId: job.taskId,
    jobId: job.id,
    name: name.slice(0, 180),
    contentType,
    sizeBytes: bytes.byteLength,
    kind: kind as StepSessionArtifactKind,
    threadRef,
    storageKey,
  });
  return Response.json({ id: saved?.id ?? artifactId });
}
