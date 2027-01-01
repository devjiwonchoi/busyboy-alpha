"use client";

import Link from "next/link";
import { RowChevron, StatusIcon, type StatusIconKind } from "@/components/status-icon";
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

export function TaskContract({
  task,
  interactive = false,
  showAlign = false,
  taskHref,
}: {
  task: TaskContractSource;
  interactive?: boolean;
  showAlign?: boolean;
  taskHref?: (suffix: string) => string;
}) {
  const checks = taskContractChecks(task);
  const steps = taskContractSteps(task);

  return (
    <div data-testid="task-contract" className="flex flex-col gap-6">
      <section>
        <h2 className="mb-2 text-[17px] leading-ui-body font-ui-strong">Intention</h2>
        <p data-testid="task-contract-intention" className="text-[16px] leading-[22px]">
          {task.intention}
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-[17px] leading-ui-body font-ui-strong">End state</h2>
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
        <h2 className="mb-2 text-[17px] leading-ui-body font-ui-strong">Steps</h2>
        <ol data-testid="task-steps" className="flex flex-col">
          {steps.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              interactive={interactive}
              href={taskHref?.(`/steps/${step.id}`)}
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
      <span className="min-w-0 flex-1 text-[15px] leading-ui-body md:text-[17px]">
        {check.criterion}
      </span>
    </>
  );
  return (
    <li
      data-end-state={endState(check.status)}
      data-check-status={check.status}
      className="min-h-[30px]"
    >
      {!interactive || !href ? (
        <div className="flex min-h-[30px] items-center gap-3">{inner}</div>
      ) : (
        <Link
          href={href}
          data-testid="task-check-row"
          className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-ui-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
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
          className={`block text-[16px] leading-ui-body md:text-[17px] ${
            running || step.status === "failed" || step.status === "stalled"
              ? "font-ui-strong text-[var(--ui-foreground)]"
              : step.status === "done"
                ? "text-[var(--ui-muted-foreground)]"
                : "text-[var(--ui-foreground)]"
          }`}
        >
          {step.title}
        </span>
        {step.recoveryNote ? (
          <span className="mt-1 block text-[13px] leading-[18px] font-normal text-[var(--ui-muted-foreground)]">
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
          className="tap-row -mx-2 flex min-h-[30px] items-center gap-3 rounded-ui-lg px-2 no-underline hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
        >
          {inner}
          <RowChevron />
        </Link>
      )}
    </li>
  );
}
