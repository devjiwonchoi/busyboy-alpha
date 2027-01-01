"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
import {
  CLIENT_GET_TIMEOUT_MS,
  clientFetch,
  friendlyClientError,
} from "@/lib/client-api";
import {
  taskContractChecks,
  taskContractSteps,
  type TaskContractCheck,
  type TaskContractSource,
  type TaskContractStep,
} from "@/lib/task-contract-view";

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

function stepState(status: string): string {
  if (status === "done") return "complete";
  if (status === "running") return "running";
  return "pending";
}

function endState(status: string): string {
  if (status === "pass") return "complete";
  return "pending";
}

function mergeLiveTask(
  current: TaskContractSource,
  incoming: TaskContractSource,
): TaskContractSource {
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
  interactive = false,
  showAlign = false,
  taskHref,
  live = true,
}: {
  task: TaskContractSource;
  interactive?: boolean;
  showAlign?: boolean;
  taskHref?: (suffix: string) => string;
  live?: boolean;
}) {
  const [fetched, setFetched] = useState<TaskContractSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const liveTask =
    fetched && fetched.id === task.id ? mergeLiveTask(fetched, task) : task;
  const liveStatus = liveTask.status;
  const recovering = Boolean(liveTask.recovering);

  useEffect(() => {
    if (!live || !task.id) return;
    let cancelled = false;
    const taskId = task.id;
    const active = liveStatus === "in_progress" || recovering;

    async function refresh() {
      const root = rootRef.current;
      if (document.visibilityState !== "visible") return;
      if (root && root.offsetParent === null) return;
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
        const data = (await response.json()) as { task?: TaskContractSource };
        if (cancelled || !data.task) return;
        setFetched(data.task);
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setError(friendlyClientError(caught, "Could not load task."));
      }
    }

    void refresh();
    if (!active) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => {
      void refresh();
    }, 4000);
    const onVisible = () => {
      void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live, liveStatus, recovering, task.id]);

  const checks = taskContractChecks(liveTask);
  const steps = taskContractSteps(liveTask);

  return (
    <div ref={rootRef} data-testid="task-contract" className="flex flex-col gap-6">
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
        <p data-testid="task-contract-intention" className="text-[16px] leading-[22px]">
          {liveTask.intention}
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-[17px] leading-6 font-bold">End state</h2>
        <ul data-testid="task-contract-end-state" className="flex flex-col">
          {checks.map((check) => (
            <CheckRow
              key={check.id}
              check={check}
              interactive={
                interactive &&
                !showAlign &&
                (check.status !== "pending" || check.checker === "human")
              }
              href={taskHref?.(`/checks/${check.id}`)}
            />
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-[17px] leading-6 font-bold">Steps</h2>
        <ol data-testid="task-steps" className="flex flex-col">
          {steps.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              interactive={interactive}
              href={taskHref?.(`/steps/${step.sortOrder}`)}
            />
          ))}
        </ol>
      </section>
    </div>
  );
}

function CheckRow({
  check,
  interactive,
  href,
}: {
  check: TaskContractCheck;
  interactive: boolean;
  href?: string;
}) {
  const inner = (
    <>
      <StatusIcon kind={checkIcon(check.status)} />
      <span className="min-w-0 flex-1 text-[15px] leading-5 md:text-[17px]">
        {check.criterion}
      </span>
    </>
  );
  return (
    <li data-end-state={endState(check.status)} className="min-h-[30px]">
      {!interactive || !href ? (
        <div className="flex min-h-[30px] items-center gap-3">{inner}</div>
      ) : (
        <Link
          href={href}
          data-testid="task-check-row"
          className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
        >
          {inner}
          <RowChevron />
        </Link>
      )}
    </li>
  );
}

function StepRow({
  step,
  interactive,
  href,
}: {
  step: TaskContractStep;
  interactive: boolean;
  href?: string;
}) {
  const pending = step.status === "pending";
  const running = step.status === "running";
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
    <li data-step-state={stepState(step.status)} className="min-h-[30px]">
      {!interactive || pending || !href ? (
        <div className="flex min-h-[30px] items-center gap-3">{inner}</div>
      ) : (
        <Link
          href={href}
          data-testid="task-step-row"
          className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
        >
          {inner}
          <RowChevron />
        </Link>
      )}
    </li>
  );
}
