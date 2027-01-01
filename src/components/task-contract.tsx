"use client";

import {
  contractEndStateLines,
  contractSteps,
  endStateMark,
  stepMark,
  type ContractMark,
  type TaskContractModel,
} from "@/lib/task-contract";

function Mark({ mark }: { mark: ContractMark }) {
  if (mark === "complete") {
    return (
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--ui-success)] text-[var(--ui-primary-foreground)]"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M2.5 6.2 4.8 8.5 9.5 3.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  if (mark === "running") {
    return (
      <span
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[var(--ui-border)] border-t-[var(--ui-primary)]"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-[1.5px] border-[var(--ui-muted-foreground)]"
    />
  );
}

function markLabel(mark: ContractMark): string {
  if (mark === "complete") return "Complete";
  if (mark === "running") return "In progress";
  return "Pending";
}

export function TaskContract({ task }: { task: TaskContractModel }) {
  const endLines = contractEndStateLines(task.endState);
  const steps = contractSteps(task.steps);
  const endMark = endStateMark(task.status);

  return (
    <div data-testid="task-contract" className="flex flex-col gap-4">
      <section>
        <h2 className="text-[15px] font-semibold text-[var(--ui-foreground)]">Intention</h2>
        <p
          data-testid="task-contract-intention"
          className="mt-1 text-[15px] leading-[1.45] text-[var(--ui-foreground)]"
        >
          {task.intention}
        </p>
      </section>
      <section>
        <h2 className="text-[15px] font-semibold text-[var(--ui-foreground)]">End state</h2>
        <ul data-testid="task-contract-end-state" className="mt-1 flex flex-col gap-1.5">
          {endLines.map((line) => (
            <li
              key={line}
              data-end-state={endMark}
              className="flex items-start gap-2.5 text-[15px] leading-[1.4] text-[var(--ui-foreground)]"
            >
              <Mark mark={endMark} />
              <span>{line}</span>
              <span className="sr-only">{markLabel(endMark)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-[15px] font-semibold text-[var(--ui-foreground)]">Steps</h2>
        <ol data-testid="task-steps" className="mt-1 flex flex-col gap-1.5">
          {steps.map((step, index) => {
            const mark = stepMark(index, task.currentStep, task.status, steps.length);
            return (
              <li
                key={`${step}-${index}`}
                data-step-state={mark}
                className={`flex items-start gap-2.5 text-[15px] leading-[1.4] ${
                  mark === "running"
                    ? "font-semibold text-[var(--ui-foreground)]"
                    : "text-[var(--ui-foreground)]"
                }`}
              >
                <Mark mark={mark} />
                <span>{step}</span>
                <span className="sr-only">{markLabel(mark)}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
