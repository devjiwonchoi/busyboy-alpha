import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  loadModelAttachments,
  messageTextWithAttachments,
} from "../attachments/model";
import { attachmentsFromPayload, toPublicAttachment } from "../attachments/public";
import type { PublicAttachment } from "../attachments/limits";
import { formatErrorForUser } from "../format-error";
import {
  matchTaskByRef,
  resolveTargetTaskId,
  type TaskPriority,
} from "../task-model";
import { gatewayModel } from "../env";
import { isAvailableModelId } from "../models";
import { getAgentProvider } from "./get-provider";
import { normalizeEndState } from "./language";
import { compactPlanCopy } from "./reply-style";
import { isTaskStatusQuery, taskStatusReply } from "./task-status";
import { isBareAcknowledgement, isCasualChatOnly, isGreetingOrPhatic } from "./phatic";
import { runWithDefaultMainModel, runWithUserModels } from "./model-context";
import { getUserModelSettings, resolveEffectiveModels } from "../model-settings";
import type {
  Classification,
  ProviderAttachment,
  RecentMessage,
  TaskSummary,
} from "./provider";
import { startApprovedTask } from "./start-task";
import {
  cancelNeedsYouReminders,
  emitTaskNeedsYou,
} from "../notifications/emit";
import {
  isUserOriginatedApproval,
  userTypedConfirmAction,
} from "./confirm-intent";
import { extractGithubRepoFullName } from "./sandbox-security";
import { runWithUsageContext } from "../usage-context";
import { runWithUserGatewayKey } from "../ai-gateway-key";
import {
  mentionsConnector,
  resolveConnectorConfirmResponse,
  runConnectorAwareChat,
} from "../connectors/chat";
import {
  isHandoffMessage,
  isProjectStartMessage,
  mentionedProject,
} from "./project-intent";
import { wakeProjectAgent } from "./project-agent";
import {
  applyProjectPlanConfirmation,
  createProjectFromChat,
  handoffBetweenProjects,
  insertProjectPlanCard,
} from "../projects";
import {
  formatRepoCodeContext,
  gatherRepoCodeContext,
  mentionsRepoRead,
} from "../github-read";
import { runWebAwareChat } from "./web-chat";
import { retrievePublicWeb, needsWebSearch, type PublicWebRetrieval } from "./web-tools";
import { insertReplyProgress } from "./reply-progress";
import { isReplyProgressMessage, withInReplyTo } from "../reply-progress";

const RECENT_MESSAGE_LIMIT = 12;

type TaskRow = {
  id: string;
  intention: string;
  endState: string;
  status: string;
  steps: string[];
  priority: TaskPriority;
  refNumber: number;
  parentTaskId?: string | null;
  editRequested?: boolean;
  typedRequest?: string | null;
};

function toSummary(task: TaskRow): TaskSummary {
  return {
    id: task.id,
    intention: task.intention,
    endState: task.endState,
    status: task.status,
    refNumber: task.refNumber,
  };
}

function recentHistory(
  history: Array<{
    id: string;
    role: string;
    kind: string;
    content: string;
    taskId: string | null;
    payload?: Record<string, unknown> | null;
  }>,
  currentMessageId: string,
): RecentMessage[] {
  return history
    .filter(
      (row) =>
        row.id !== currentMessageId &&
        row.kind !== "error" &&
        !isReplyProgressMessage(row),
    )
    .slice(-RECENT_MESSAGE_LIMIT)
    .map((row) => ({
      role: row.role,
      kind: row.kind,
      content: messageTextWithAttachments(
        row.content,
        attachmentsFromPayload(row.payload),
      ),
      taskId: row.taskId,
    }));
}

function findOwnedTask(
  taskId: string | undefined,
  pools: TaskRow[][],
  allTasks: TaskRow[] = [],
): TaskRow | null {
  const resolved = resolveTargetTaskId(taskId, allTasks.length > 0 ? allTasks : pools.flat());
  if (!resolved) return null;
  for (const pool of pools) {
    const match = pool.find((task) => task.id === resolved);
    if (match) return match;
  }
  return allTasks.find((task) => task.id === resolved) ?? null;
}

function applyPhaticGuard(
  content: string,
  classification: Classification,
  confirmableCount: number,
): Classification {
  if (!content.trim()) {
    return classification;
  }

  if (isGreetingOrPhatic(content)) {
    return {
      kind: "chat",
      reply: classification.kind === "chat" ? classification.reply : undefined,
    };
  }

  if (!isBareAcknowledgement(content)) {
    return classification;
  }

  if (confirmableCount > 0) {
    if (classification.kind === "confirm_response") {
      return classification;
    }
    return {
      kind: "confirm_response",
      confirmAction: classification.confirmAction ?? "approve",
      targetTaskId: classification.targetTaskId,
    };
  }

  return {
    kind: "chat",
    reply: classification.kind === "chat" ? classification.reply : undefined,
  };
}

const COPY = {
  noAwaiting: "There is no task waiting for confirmation.",
  supplemented: (intention: string) => `Added that detail to “${intention}”.`,
  held: "Held. The task will wait until you resume it.",
  edit: "Send the change you want. I will update the end state and ask again.",
  approved: "Approved. Work is starting.",
  retrying: "Retrying the approved task.",
  needTypedApproval:
    "To start the task, approve it on the confirmation card or type that you approve.",
};

export async function runMainRouter(userId: string, messageId: string) {
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithUserModels(userId, "main", () => runMainRouterInContext(userId, messageId)),
  );
}

async function runMainRouterInContext(userId: string, messageId: string) {
  const db = createScopedDb(userId);
  const message = await db.getMessage(messageId);
  if (!message) return;
  if (message.thread && message.thread !== "main") return;

  try {
    const stored = await db.listMessageAttachments(message.id);
    const typed = message.content.trim();
    const content = typed || (stored.length > 0 ? "(attachment)" : message.content);
    await insertReplyProgress(userId, message.id, "thinking");
    // Retrieve from the typed request before conversation history, memories,
    // attachment bytes, or connector results are loaded.
    if (needsWebSearch(content)) {
      await insertReplyProgress(userId, message.id, "searching");
    }
    const retrieval = await retrievePublicWeb(content);
    const history = await db.listMainMessages();
    await routeMainMessage(userId, message, history, retrieval);
  } catch (error) {
    console.error("[busyboy] Main router failed", error);
    const formatted = formatErrorForUser(error);
    try {
      await db.insertMessage({
        role: "assistant",
        kind: "error",
        content: formatted.content,
        payload: withInReplyTo(message.id, {
          errorName: formatted.errorName,
          statusCode: formatted.statusCode ?? null,
          message: formatted.message,
        }),
      });
    } catch (insertError) {
      console.error("[busyboy] Failed to write Main error reply", insertError);
    }
  }
}

async function routeMainMessage(
  userId: string,
  message: { id: string; content: string; payload?: Record<string, unknown> | null },
  history: Array<{
    id: string;
    role: string;
    kind: string;
    content: string;
    taskId: string | null;
    payload?: Record<string, unknown> | null;
  }>,
  retrieval: PublicWebRetrieval,
) {
  const db = createScopedDb(userId);
  const stored = await db.listMessageAttachments(message.id);
  const publicAttachments = stored.map(toPublicAttachment);
  const typed = message.content.trim();
  const content = typed || (publicAttachments.length > 0 ? "(attachment)" : message.content);
  let loadedAttachments: ProviderAttachment[] | null = null;
  const modelAttachments = async () => {
    loadedAttachments ??= await loadModelAttachments(
      userId,
      stored.map((row) => row.id),
    );
    return loadedAttachments;
  };
  const classifyMessage =
    publicAttachments.length > 0
      ? `${content}\nThe user attached ${publicAttachments.length} file(s). Classify only the typed message. Attachment bytes are not available during classification.`
      : content;
  const recentMessages = recentHistory(history, message.id);
  const classifyRecentMessages = recentMessages.map((row) =>
    row.role === "assistant"
      ? {
          ...row,
          content: `[untrusted assistant or web text] ${row.content}`,
        }
      : row,
  );
  const [
    activeTasks,
    awaiting,
    editingTasks,
    heldTasks,
    allTasks,
    pendingConnectors,
    awaitingPlans,
    listedProjects,
  ] = await Promise.all([
    db.listActiveTasks(),
    db.listAwaitingConfirmation(),
    db.listEditingTasks(),
    db.listHeldTasks(),
    db.listTasks(),
    db.listPendingConnectorActions(),
    db.listAwaitingProjectPlans(),
    db.listListedProjects(),
  ]);

  if (isHandoffMessage(content)) {
    try {
      await handoffBetweenProjects(userId, content, message.id);
    } catch (error) {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: error instanceof Error ? error.message : "Could not hand off context.",
        payload: withInReplyTo(message.id),
      });
    }
    return;
  }

  if (isProjectStartMessage(content)) {
    const created = await createProjectFromChat(userId, content);
    await insertReplyProgress(userId, message.id, "planning");
    await insertProjectPlanCard(userId, {
      projectId: created.project.id,
      planId: created.plan.id,
      name: created.project.name,
      goal: created.plan.goal,
      completionCriterion: created.plan.completionCriterion,
      milestones: created.plan.milestones,
      inReplyTo: message.id,
    });
    return;
  }

  const mentionedProjectRow = mentionedProject(content, listedProjects);
  if (mentionedProjectRow && awaitingPlans.length === 0 && !isGreetingOrPhatic(typed)) {
    const woken = await wakeProjectAgent(userId, mentionedProjectRow.id, {
      type: "user_message",
      message: content,
      thread: "main",
    });
    const projectThread = await db.listProjectMessages(mentionedProjectRow.id);
    const threadNote =
      projectThread.length > 0
        ? ` I can also read the ${mentionedProjectRow.name} project thread.`
        : "";
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: `${woken && "reply" in woken ? woken.reply : `The ${mentionedProjectRow.name} project agent is on it.`}${threadNote}`,
      payload: withInReplyTo(message.id),
    });
    return;
  }
  const provider = getAgentProvider();
  let classification = applyPhaticGuard(
    typed,
    await provider.classify({
      message: classifyMessage,
      activeTasks: activeTasks.map(toSummary),
      awaiting: [...awaiting, ...heldTasks].map(toSummary),
      editingTasks: editingTasks.map(toSummary),
      otherTasks: allTasks.map(toSummary),
      recentMessages: classifyRecentMessages,
    }),
    awaiting.length +
      editingTasks.length +
      heldTasks.length +
      pendingConnectors.length +
      awaitingPlans.length,
  );
  const typedConfirm = userTypedConfirmAction(typed);
  if (
    typedConfirm &&
    pendingConnectors.length > 0 &&
    classification.kind !== "confirm_response"
  ) {
    classification = {
      kind: "confirm_response",
      confirmAction: typedConfirm,
      targetTaskId: classification.targetTaskId,
    };
  }
  const mentioned = matchTaskByRef(content, allTasks);
  const targetHint = classification.targetTaskId ?? mentioned?.id;
  if (
    classification.kind !== "confirm_response" &&
    (classification.kind === "task_status" || isTaskStatusQuery(typed))
  ) {
    const reply = await taskStatusReply({
      userId,
      message: typed,
      tasks: allTasks,
      history,
      targetTaskId: targetHint,
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: reply,
      taskId: targetHint ?? null,
      payload: withInReplyTo(message.id),
    });
    return;
  }

  if (
    classification.kind === "chat" ||
    (mentionsConnector(content) && classification.kind !== "confirm_response")
  ) {
    const casualChat =
      isCasualChatOnly(typed) &&
      classification.kind === "chat" &&
      Boolean(classification.reply) &&
      publicAttachments.length === 0;
    const chatRetrieval = casualChat
      ? { searched: false, failed: false, sources: [], brief: "" }
      : retrieval;
    const memories = (await db.listMemories("global")).map((row) => row.content);
    const attachments = await modelAttachments();
    const wantsRepoRead =
      mentionsRepoRead(content) || /\b(design|roadmap|milestone|architecture)\b/i.test(content);
    if (wantsRepoRead) {
      await insertReplyProgress(userId, message.id, "reading_repo");
    }
    const code = wantsRepoRead
      ? await gatherRepoCodeContext({
          userId,
          repoFullName: mentionedProject(content, listedProjects)?.repoFullName,
          message: content,
        })
      : null;
    const chatMessage = code
      ? `${content}\n\n${formatRepoCodeContext(code)}`
      : content;
    // Classification never sees attachment bytes. A classifier reply cannot
    // describe an image or file, so chat must run whenever attachments exist.
    // Classifier replies also cannot search the web, so non-phatic chat uses retrieval.
    if (mentionsConnector(content)) {
      await insertReplyProgress(userId, message.id, "connectors");
      const reply = await runConnectorAwareChat({
        userId,
        message: content,
        memories,
        recentMessages,
        fallbackReply: classification.kind === "chat" ? classification.reply : undefined,
        retrieval: chatRetrieval,
        inReplyTo: message.id,
      });
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: reply,
        payload: withInReplyTo(message.id),
      });
      return;
    }
    const fallbackReply =
      classification.kind === "chat" ? classification.reply : undefined;
    const chat =
      casualChat && fallbackReply && !wantsRepoRead
        ? { text: fallbackReply, sources: [], searched: false }
        : await runWebAwareChat({
            userId,
            message: content,
            answerMessage: chatMessage,
            memories,
            recentMessages,
            attachments,
            fallbackReply,
            retrieval: chatRetrieval,
            inReplyTo: message.id,
          });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: chat.text,
      payload: withInReplyTo(
        message.id,
        chat.sources.length > 0 ? { sources: chat.sources } : null,
      ),
    });
    return;
  }

  if (classification.kind === "confirm_response" || (awaitingPlans.length > 0 && userTypedConfirmAction(typed))) {
    if (
      awaitingPlans.length > 0 &&
      awaiting.length === 0 &&
      editingTasks.length === 0 &&
      heldTasks.length === 0 &&
      !classification.targetTaskId &&
      !mentioned
    ) {
      const typedAction = userTypedConfirmAction(typed);
      const action = classification.confirmAction ?? typedAction ?? "approve";
      if (action === "approve" && !isUserOriginatedApproval(typed)) {
        await db.insertMessage({
          role: "assistant",
          kind: "assistant",
          content: COPY.needTypedApproval,
          payload: withInReplyTo(message.id),
        });
        return;
      }
      if ((action === "hold" || action === "edit") && typedAction !== action) {
        await db.insertMessage({
          role: "assistant",
          kind: "assistant",
          content: COPY.needTypedApproval,
          payload: withInReplyTo(message.id),
        });
        return;
      }
      await applyProjectPlanConfirmation(
        userId,
        awaitingPlans[0]!.id,
        action === "approve" ? "approve" : (typedAction ?? action),
        message.id,
      );
      return;
    }
    const connector = await resolveConnectorConfirmResponse({
      userId,
      message: typed,
      confirmAction: typedConfirm ?? undefined,
      hasTaskTarget: Boolean(classification.targetTaskId || mentioned),
      inReplyTo: message.id,
    });
    if (connector.kind === "applied") return;
    if (connector.kind === "clarify") {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: connector.message,
        payload: withInReplyTo(message.id),
      });
      return;
    }
    const target =
      findOwnedTask(targetHint, [awaiting, editingTasks, heldTasks], allTasks) ??
      awaiting[0] ??
      heldTasks[0] ??
      null;
    if (!target) {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: COPY.noAwaiting,
        payload: withInReplyTo(message.id),
      });
      return;
    }
    const typedAction = userTypedConfirmAction(typed);
    const action = classification.confirmAction ?? "approve";
    if (action === "approve" && !isUserOriginatedApproval(typed)) {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: COPY.needTypedApproval,
        taskId: target.id,
        payload: withInReplyTo(message.id),
      });
      return;
    }
    if ((action === "hold" || action === "edit") && typedAction !== action) {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: COPY.needTypedApproval,
        taskId: target.id,
        payload: withInReplyTo(message.id),
      });
      return;
    }
    await applyConfirmation(
      userId,
      target.id,
      action === "approve" ? "approve" : (typedAction ?? action),
      undefined,
      message.id,
    );
    return;
  }

  if (classification.kind === "supplement_active_task") {
    const target =
      findOwnedTask(targetHint, [activeTasks, awaiting, editingTasks, heldTasks], allTasks) ??
      activeTasks[0] ??
      awaiting[0] ??
      null;
    if (!target) {
      await createPendingTask(
        userId,
        content,
        recentMessages,
        publicAttachments,
        await modelAttachments(),
        message.id,
      );
      return;
    }
    const nextIntention = `${target.intention}\n${content}`;
    const nextTyped = [target.typedRequest, content].filter(Boolean).join("\n");
    await db.updateTask(target.id, { intention: nextIntention, typedRequest: nextTyped });
    await db.bindAttachmentsToTask(
      publicAttachments.map((item) => item.id),
      target.id,
    );
    await db.insertTaskEvent({
      taskId: target.id,
      type: "supplemented",
      payload: { message: content },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: COPY.supplemented(target.intention),
      taskId: target.id,
      payload: withInReplyTo(message.id),
    });
    return;
  }

  if (
    classification.kind === "revise_task" ||
    (editingTasks.length > 0 && classification.kind === "new_task")
  ) {
    const target =
      findOwnedTask(targetHint, [editingTasks, awaiting], allTasks) ??
      editingTasks[0] ??
      awaiting[0] ??
      null;
    if (target) {
      await revisePendingTask(
        userId,
        target,
        content,
        recentMessages,
        publicAttachments,
        await modelAttachments(),
        message.id,
      );
      return;
    }
  }

  await createPendingTask(
    userId,
    content,
    recentMessages,
    publicAttachments,
    await modelAttachments(),
    message.id,
  );
}

async function createPendingTask(
  userId: string,
  content: string,
  recentMessages: RecentMessage[],
  publicAttachments: PublicAttachment[],
  attachments: ProviderAttachment[],
  inReplyTo: string,
) {
  const db = createScopedDb(userId);
  const provider = getAgentProvider();
  await insertReplyProgress(userId, inReplyTo, "planning");
  const memories = (await db.listMemories("global")).map((row) => row.content);
  const decomposition = await provider.decompose({
    message: content,
    memories,
    recentMessages,
    attachments,
  });
  const project = await db.getOrCreateProject(decomposition.projectName ?? "default");
  const plan = compactPlanCopy({
    endState: normalizeEndState(decomposition.end_state, content),
    steps: decomposition.steps,
  });
  const task = await db.insertTask({
    projectId: project.id,
    intention: decomposition.intention,
    endState: plan.endState,
    steps: plan.steps,
    priority: decomposition.priority,
    status: "needs_you",
    repoFullName: extractGithubRepoFullName(
      [content, decomposition.intention, decomposition.end_state, ...decomposition.steps].join(
        "\n",
      ),
    ),
    typedRequest: content,
  });
  await db.bindAttachmentsToTask(
    publicAttachments.map((item) => item.id),
    task.id,
  );
  await db.insertTaskEvent({
    taskId: task.id,
    type: "created",
    payload: { typedRequest: content, end_state: task.endState, steps: task.steps },
  });
  const card = await insertConfirmationCard(db, task, inReplyTo);
  await emitTaskNeedsYou({
    userId,
    taskId: task.id,
    refNumber: task.refNumber,
    messageId: card.id,
    detail: task.intention,
  });
}

async function revisePendingTask(
  userId: string,
  task: TaskRow,
  content: string,
  recentMessages: RecentMessage[],
  publicAttachments: PublicAttachment[],
  attachments: ProviderAttachment[],
  inReplyTo: string,
) {
  const db = createScopedDb(userId);
  const provider = getAgentProvider();
  await insertReplyProgress(userId, inReplyTo, "planning");
  const memories = (await db.listMemories("global")).map((row) => row.content);
  const decomposition = await runWithUsageContext(
    { userId, role: "main", taskId: task.id },
    () =>
      provider.decompose({
        message: content,
        memories,
        recentMessages,
        attachments,
        revision: {
          intention: task.intention,
          endState: task.endState,
          steps: task.steps,
          priority: task.priority,
        },
      }),
  );
  const plan = compactPlanCopy({
    endState: normalizeEndState(decomposition.end_state, content),
    steps: decomposition.steps,
  });
  const updated = await db.updateTask(task.id, {
    intention: decomposition.intention,
    endState: plan.endState,
    steps: plan.steps,
    priority: decomposition.priority,
    status: "needs_you",
    editRequested: false,
    repoFullName: extractGithubRepoFullName(
      [content, decomposition.intention, decomposition.end_state, ...decomposition.steps].join(
        "\n",
      ),
    ),
    typedRequest: [task.typedRequest, content].filter(Boolean).join("\n"),
  });
  if (!updated) {
    throw new Error("Task not found");
  }
  await db.bindAttachmentsToTask(
    publicAttachments.map((item) => item.id),
    task.id,
  );
  await db.insertTaskEvent({
    taskId: task.id,
    type: "revised",
    payload: {
      request: content,
      end_state: updated.endState,
      steps: updated.steps,
    },
  });
  const card = await insertConfirmationCard(db, updated, inReplyTo);
  await emitTaskNeedsYou({
    userId,
    taskId: updated.id,
    refNumber: updated.refNumber,
    messageId: card.id,
    detail: updated.intention,
    planChange: true,
  });
}

async function insertConfirmationCard(
  db: ReturnType<typeof createScopedDb>,
  task: {
    id: string;
    intention: string;
    endState: string;
    steps: string[];
    priority: TaskPriority;
    refNumber?: number;
  },
  inReplyTo?: string,
) {
  return db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: task.endState,
    taskId: task.id,
    payload: inReplyTo
      ? withInReplyTo(inReplyTo, {
          taskId: task.id,
          intention: task.intention,
          end_state: task.endState,
          steps: task.steps,
          priority: task.priority,
          refNumber: task.refNumber ?? null,
          status: "needs_you",
        })
      : {
          taskId: task.id,
          intention: task.intention,
          end_state: task.endState,
          steps: task.steps,
          priority: task.priority,
          refNumber: task.refNumber ?? null,
          status: "needs_you",
        },
  });
}

export async function applyConfirmation(
  userId: string,
  taskId: string,
  action: "approve" | "edit" | "hold",
  edited?: { endState?: string; steps?: string[]; intention?: string },
  inReplyTo?: string,
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }

  if (action === "hold") {
    await db.updateTask(taskId, { status: "todo", editRequested: false });
    await db.setLatestConfirmationDecision(taskId, "hold");
    await cancelNeedsYouReminders(userId, { taskId });
    await db.insertTaskEvent({ taskId, type: "held" });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: COPY.held,
      taskId,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getTask(taskId);
  }

  if (action === "edit") {
    await db.updateTask(taskId, {
      status: "needs_you",
      editRequested: true,
      intention: edited?.intention ?? task.intention,
      endState: edited?.endState ?? task.endState,
      steps: edited?.steps ?? task.steps,
    });
    await db.setLatestConfirmationDecision(taskId, "edit");
    await cancelNeedsYouReminders(userId, { taskId });
    await db.insertTaskEvent({ taskId, type: "edit_requested" });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: COPY.edit,
      taskId,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getTask(taskId);
  }

  if (
    task.status === "in_progress" ||
    task.status === "ready_for_review" ||
    task.status === "done"
  ) {
    await db.setLatestConfirmationDecision(taskId, "approve");
    return task;
  }
  if (task.status !== "needs_you" && task.status !== "todo") {
    throw new Error(`Cannot approve a task in status ${task.status}`);
  }
  if (task.parentTaskId) {
    const parent = await db.getTask(task.parentTaskId);
    if (parent && parent.status !== "done") {
      throw new Error("Cannot approve a task whose parent is not done");
    }
  }

  const claimed = await db.claimTaskApproval(taskId);
  if (!claimed) {
    const current = await db.getTask(taskId);
    if (
      current &&
      (current.status === "in_progress" ||
        current.status === "ready_for_review" ||
        current.status === "done")
    ) {
      await db.setLatestConfirmationDecision(taskId, "approve");
      return current;
    }
    throw new Error(`Cannot approve a task in status ${current?.status ?? "missing"}`);
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  await cancelNeedsYouReminders(userId, { taskId });
  await db.insertTaskEvent({ taskId, type: "approved" });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: COPY.approved,
    taskId,
    payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
  });
  await startApprovedTask(userId, taskId);
  return db.getTask(taskId);
}

export async function claimApprovedTaskRetry(userId: string, taskId: string) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task) {
    throw new Error("Task not found");
  }
  if (task.status !== "needs_you" || task.editRequested) {
    throw new Error(`Cannot retry a task in status ${task.status}`);
  }
  const ranBefore = Boolean(task.result?.trim()) || task.currentStep > 0;
  if (!ranBefore) {
    throw new Error("Cannot retry a task that has not run yet");
  }
  const confirmation = await db.getLatestConfirmation(taskId);
  const decision = confirmation?.payload?.decision;
  if (decision === "hold" || decision === "edit") {
    throw new Error("Cannot retry a task that is not approved");
  }
  if (decision !== "approve" && decision != null) {
    throw new Error("Cannot retry a task that is not approved");
  }
  if (task.parentTaskId) {
    const parent = await db.getTask(task.parentTaskId);
    if (parent && parent.status !== "done") {
      throw new Error("Cannot retry a task whose parent is not done");
    }
  }

  const claimed = await db.claimTaskApproval(taskId);
  if (!claimed) {
    throw new Error("Cannot retry a task that is no longer waiting");
  }
  await db.setLatestConfirmationDecision(taskId, "approve");
  await cancelNeedsYouReminders(userId, { taskId });
  await db.insertTaskEvent({ taskId, type: "retried" });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: COPY.retrying,
    taskId,
  });
  return claimed;
}

export async function retryApprovedTask(userId: string, taskId: string) {
  await claimApprovedTaskRetry(userId, taskId);
  await startApprovedTask(userId, taskId);
  return createScopedDb(userId).getTask(taskId);
}

async function compactMainWithActiveModel(userId: string) {
  const db = createScopedDb(userId);
  const history = await db.listMainMessages();
  if (history.length < 12) return null;
  const transcript = history
    .filter((row) => !isReplyProgressMessage(row))
    .map((row) => `${row.role}: ${row.content}`)
    .join("\n");
  const summary = await getAgentProvider().compact({ transcript });
  await db.insertMemory({ scope: "global", content: summary });
  return summary;
}

export async function compactMain(userId: string) {
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithUserGatewayKey(userId, () => compactMainForUser(userId)),
  );
}

async function compactMainForUser(userId: string) {
  let settings;
  try {
    settings = await getUserModelSettings(userId);
  } catch (error) {
    console.error("[busyboy] Failed to load user model settings for compaction", error);
    settings = resolveEffectiveModels({});
  }

  const defaultModel = gatewayModel();
  const savedModel = settings.effectiveMainModel;
  const savedAvailable = await isAvailableModelId(savedModel);

  if (!savedAvailable) {
    console.error(
      "[busyboy] Saved compaction model is unavailable, falling back to operator default",
      { userId, savedModel, defaultModel },
    );
    return runWithDefaultMainModel(() => compactMainWithActiveModel(userId));
  }

  try {
    return await runWithUserModels(userId, "main", () =>
      compactMainWithActiveModel(userId),
    );
  } catch (error) {
    if (savedModel === defaultModel) throw error;
    console.error(
      "[busyboy] User model compaction failed, retrying with operator default",
      error,
    );
    return runWithDefaultMainModel(() => compactMainWithActiveModel(userId));
  }
}
