"use client";

import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
import {
  CLIENT_GET_TIMEOUT_MS,
  clientFetch,
  friendlyClientError,
} from "@/lib/client-api";
import {
  taskContractCheckTappable,
  taskContractChecks,
  taskContractHref,
  taskContractSteps,
  type TaskCheckProgress,
  type TaskContractTask,
  type TaskStepProgress,
} from "@/lib/task-contract";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type { TaskCheckProgress, TaskContractTask, TaskStepProgress };

function stepIcon(status: string): StatusIconKind {
  if (status === "done") return "done";
  if (status === "failed") return "failed";
  if (status === "stalled") return "stalled";
  if (status === "running") return "running";
  return "pending";
}

function checkIcon(status: string): StatusIconKind {
  if (status === "pass") return "done";
  if (status === "fail") return "failed";
  return "pending";
}

function stepState(status: string): "pending" | "running" | "complete" {
  if (status === "done") return "complete";
  if (status === "running") return "running";
  return "pending";
}

function endStateMark(status: string): "pending" | "complete" {
  return status === "pass" ? "complete" : "pending";
}

function markLabel(mark: "pending" | "running" | "complete"): string {
  if (mark === "complete") return "Complete";
  if (mark === "running") return "In progress";
  return "Pending";
}

function mergeLiveTask(
  current: TaskContractTask,
  incoming: TaskContractTask,
): TaskContractTask {
  return {
    ...current,
    ...incoming,
    stepProgress: incoming.stepProgress ?? current.stepProgress,
    checks: incoming.checks ?? current.checks,
    needsYouAction: incoming.needsYouAction ?? current.needsYouAction,
    recovering: incoming.recovering ?? current.recovering,
  };
}

export function TaskContract({
  task,
  live = true,
  linked = true,
}: {
  task: TaskContractTask;
  live?: boolean;
  linked?: boolean;
}) {
  const [liveTask, setLiveTask] = useState(task);
  const [error, setError] = useState<string | null>(null);
  const fetchedLive = useRef(false);

  useEffect(() => {
    setLiveTask((current) => {
      if (current.id !== task.id) {
        fetchedLive.current = false;
        return task;
      }
      if (live && fetchedLive.current) return current;
      return mergeLiveTask(current, task);
    });
  }, [live, task]);

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const taskId = task.id;

    async function refresh() {
      try {
        const response = await clientFetch(
          `/api/tasks/${encodeURIComponent(taskId)}`,
          { timeoutMs: CLIENT_GET_TIMEOUT_MS },
        );
        if (cancelled) return;
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          setError(body?.error ?? "Could not load task.");
          return;
        }
        const data = (await response.json()) as { task?: TaskContractTask };
        if (cancelled || !data.task) return;
        fetchedLive.current = true;
        setLiveTask((current) =>
          current.id === data.task!.id
            ? mergeLiveTask(current, data.task!)
            : data.task!,
        );
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setError(friendlyClientError(caught, "Could not load task."));
      }
    }

    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 4000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live, task.id]);

  const steps = taskContractSteps(liveTask);
  const checks = taskContractChecks(liveTask);

  return (
    <div
      data-testid="task-contract"
      className="flex flex-col gap-6"
    >
      {error ? (
        <p
          data-testid="task-contract-error"
          role="alert"
          className="text-[15px] leading-5 text-[var(--ui-destructive)]"
        >
          {error}
        </p>
      ) : null}

      <section>
        <h2 className="mb-2 text-[17px] leading-6 font-bold">Intention</h2>
        <p
          data-testid="plan-card-intention"
          className="text-[16px] leading-[22px]"
        >
          {liveTask.intention}
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-[17px] leading-6 font-bold">End state</h2>
        <ul data-testid="plan-card-end-state" className="flex flex-col">
          {checks.map((check) => {
            const tappable = linked && taskContractCheckTappable(liveTask, check);
            const inner = (
              <>
                <StatusIcon kind={checkIcon(check.status)} />
                <span className="min-w-0 flex-1 text-[15px] leading-5 md:text-[17px]">
                  {check.criterion}
                </span>
              </>
            );
            const mark = endStateMark(check.status);
            return (
              <li
                key={check.id}
                data-end-state={mark}
                className="min-h-[30px]"
              >
                {!tappable ? (
                  <div className="flex min-h-[30px] items-center gap-3">
                    {inner}
                    <span className="sr-only">{markLabel(mark)}</span>
                  </div>
                ) : (
                  <Link
                    href={taskContractHref(liveTask, `/checks/${check.id}`)}
                    data-testid="task-check-row"
                    className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
                  >
                    {inner}
                    <span className="sr-only">{markLabel(mark)}</span>
                    <RowChevron />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-[17px] leading-6 font-bold">Steps</h2>
        <ol
          data-testid={linked ? "task-steps" : "plan-card-steps"}
          className="flex flex-col"
        >
          {steps.map((step) => {
            const pending = !linked || step.status === "pending";
            const running = step.status === "running";
            const mark = stepState(step.status);
            const inner = (
              <>
                <StatusIcon kind={stepIcon(step.status)} />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-[16px] leading-5 md:text-[17px] ${
                      running || step.status === "failed" || step.status === "stalled"
                        ? "font-semibold text-[var(--ui-foreground)]"
                        : step.status === "done"
                          ? "text-[var(--ui-muted-foreground)]"
                          : "text-[var(--ui-foreground)]"
                    }`}
                  >
                    {step.title}
                  </span>
                  {step.recoveryNote ? (
                    <span className="mt-0.5 block text-[13px] leading-[18px] font-normal text-[var(--ui-muted-foreground)]">
                      {step.recoveryNote}
                    </span>
                  ) : null}
                </span>
              </>
            );
            return (
              <li
                key={step.id}
                data-step-state={mark}
                className="min-h-[30px]"
              >
                {pending ? (
                  <div className="flex min-h-[30px] items-center gap-3">
                    {inner}
                    <span className="sr-only">{markLabel(mark)}</span>
                  </div>
                ) : (
                  <Link
                    href={taskContractHref(liveTask, `/steps/${step.sortOrder}`)}
                    data-testid="task-step-row"
                    className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
                  >
                    {inner}
                    <span className="sr-only">{markLabel(mark)}</span>
                    <RowChevron />
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
