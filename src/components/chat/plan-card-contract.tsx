"use client";

export type PlanCardMark = "pending" | "running" | "complete";

export type PlanCardContractModel = {
  intention: string;
  endState: string;
  steps: string[];
  currentStep: number;
  status: string;
};

export function planCardEndStateLines(endState: string): string[] {
  const lines = endState
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 0) return lines;
  const trimmed = endState.trim();
  return trimmed ? [trimmed] : [];
}

export function planCardSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.filter((step): step is string => typeof step === "string" && step.trim().length > 0);
}

export function planCardEndStateMark(status: string): PlanCardMark {
  if (status === "done" || status === "ready_for_review") return "complete";
  return "pending";
}

export function planCardStepMark(
  index: number,
  currentStep: number,
  status: string,
  stepCount: number,
): PlanCardMark {
  if (status === "done" || status === "ready_for_review") return "complete";
  if (index < currentStep) return "complete";
  if (status === "in_progress" && index === currentStep && currentStep < stepCount) {
    return "running";
  }
  return "pending";
}

export function planCardContractFromTask(
  task: Partial<PlanCardContractModel> | null | undefined,
  fallback: PlanCardContractModel,
): PlanCardContractModel {
  const intention = task?.intention?.trim() ? task.intention : fallback.intention;
  const endState = task?.endState?.trim() ? task.endState : fallback.endState;
  const steps = task?.steps?.length ? task.steps : fallback.steps;
  return {
    intention,
    endState,
    steps,
    currentStep:
      typeof task?.currentStep === "number" ? task.currentStep : fallback.currentStep,
    status: task?.status?.trim() ? task.status : fallback.status,
  };
}

function Mark({ mark }: { mark: PlanCardMark }) {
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

function markLabel(mark: PlanCardMark): string {
  if (mark === "complete") return "Complete";
  if (mark === "running") return "In progress";
  return "Pending";
}

/** Chat-only contract block until PR #86's detail contract component can be imported. */
export function PlanCardContract({ task }: { task: PlanCardContractModel }) {
  const endLines = planCardEndStateLines(task.endState);
  const steps = planCardSteps(task.steps);
  const endMark = planCardEndStateMark(task.status);

  return (
    <div data-testid="plan-card-contract" className="flex flex-col gap-4">
      <section>
        <h2 className="text-[15px] font-semibold text-[var(--ui-foreground)]">Intention</h2>
        <p
          data-testid="plan-card-intention"
          className="mt-1 text-[15px] leading-[1.45] text-[var(--ui-foreground)]"
        >
          {task.intention}
        </p>
      </section>
      <section>
        <h2 className="text-[15px] font-semibold text-[var(--ui-foreground)]">End state</h2>
        <ul data-testid="plan-card-end-state" className="mt-1 flex flex-col gap-1.5">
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
        <ol data-testid="plan-card-steps" className="mt-1 flex flex-col gap-1.5">
          {steps.map((step, index) => {
            const mark = planCardStepMark(index, task.currentStep, task.status, steps.length);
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
