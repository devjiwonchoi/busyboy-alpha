"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons/icon";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { SectionHeader } from "@/ui/layout";
import {
  taskContractChecks,
  taskContractSteps,
  type TaskContractCheck,
  type TaskContractSource,
  type TaskContractStep,
} from "@/lib/task-contract-view";

function stepIcon(status: string): StatusIconKind {
  if (status === "done") return "done";
  if (status === "canceled") return "canceled";
  if (status === "failed") return "failed";
  if (status === "stalled") return "stalled";
  if (status === "running") return "running";
  return "pending";
}

function checkIcon(status: string, checker: string): StatusIconKind {
  if (status === "pass") return "done";
  if (status === "fail") return "failed";
  if (checker === "human") return "human";
  return "pending";
}

function stepState(status: string): string {
  if (status === "done") return "complete";
  if (status === "canceled") return "canceled";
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
  stepsHeading = "Steps",
  endStateAfterSteps = false,
  afterSteps,
}: {
  task: TaskContractSource;
  interactive?: boolean;
  showAlign?: boolean;
  taskHref?: (suffix: string) => string;
  stepsHeading?: string;
  endStateAfterSteps?: boolean;
  afterSteps?: ReactNode;
}) {
  const checks = taskContractChecks(task);
  const steps = taskContractSteps(task);
  const endState = (
    <section className="section">
      <SectionHeader>End state</SectionHeader>
      <ul data-testid="task-contract-end-state" className="stack stack-1">
        {checks.map((check) => (
          <CheckRow
            key={check.id}
            check={check}
            interactive={
              interactive &&
              !showAlign &&
              (check.status === "pass" || check.status === "fail")
            }
            href={taskHref?.(`/checks/${check.id}`)}
          />
        ))}
      </ul>
    </section>
  );
  const stepList = (
    <section className="section" data-subtasks={endStateAfterSteps ? "" : undefined}>
      <SectionHeader>{stepsHeading}</SectionHeader>
      <ol data-testid="task-steps" className="stack stack-1">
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
  );

  return (
    <div data-testid="task-contract" className="contents">
      <section className="section">
        <SectionHeader>Intention</SectionHeader>
        <p data-testid="task-contract-intention" className="t-body">
          {task.intention}
        </p>
      </section>

      {endStateAfterSteps ? (
        <>
          {stepList}
          {afterSteps}
          {endState}
        </>
      ) : (
        <>
          {endState}
          {stepList}
        </>
      )}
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
      <StatusIcon kind={checkIcon(check.status, check.checker)} />
      <span className="t-body grow">{check.criterion}</span>
    </>
  );
  return (
    <li data-end-state={endState(check.status)} data-check-status={check.status}>
      {!interactive || !href ? (
        <div className="check-row is-static">{inner}</div>
      ) : (
        <Link href={href} data-testid="task-check-row" className="check-row">
          {inner}
          <span className="trail">
            <Icon name="caret-right" size={16} />
          </span>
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
  const finished = step.status === "done" || step.status === "canceled";
  const inner = (
    <>
      <StatusIcon kind={stepIcon(step.status)} />
      <span className="grow">
        <span
          className={`t-body${finished ? " muted" : ""}${
            running ? " strong" : ""
          }`}
        >
          {step.title}
        </span>
        {step.recoveryNote ? (
          <span className="t-meta muted step-note">{step.recoveryNote}</span>
        ) : null}
      </span>
    </>
  );
  return (
    <li data-step-state={stepState(step.status)} data-subtask-status={step.status === "canceled" ? "canceled" : step.status}>
      {!interactive || pending || !href ? (
        <div className="check-row is-static">{inner}</div>
      ) : (
        <Link href={href} data-testid="task-step-row" className="check-row">
          {inner}
          <span className="trail">
            <Icon name="caret-right" size={16} />
          </span>
        </Link>
      )}
    </li>
  );
}
