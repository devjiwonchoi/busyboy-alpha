export type TaskContract = {
  intention: string;
  endState: string;
  steps: string[];
};

const APPROVAL_WAIT =
  /(?:share|send|write|draft).{0,48}plan.{0,24}(?:for )?approval(?:\s+and\s+wait)?|wait(?:ing)? for (?:approval|confirmation)|for approval and wait|ask(?:ing)? (?:the user )?for approval|pending approval|await(?:ing)? approval|승인.{0,12}(?:기다|대기)|(?:기다|대기).{0,12}승인/i;

const WAIT_FRAGMENT = /^(?:and\s+)?wait[.!?]?$/i;

export function isApprovalWaitText(value: string): boolean {
  const text = value.trim();
  return APPROVAL_WAIT.test(text) || WAIT_FRAGMENT.test(text);
}

function stripApprovalWaitSentences(value: string): string {
  const kept = value
    .split(/(?<=[.!?。？！])\s+/)
    .map((part) => part.trim())
    .filter((part) => part && !isApprovalWaitText(part));
  return kept.join(" ").trim();
}

function executableText(value: string): string {
  const stripped = stripApprovalWaitSentences(value);
  if (stripped && !isApprovalWaitText(stripped)) return stripped;
  const replaced = value
    .replace(new RegExp(APPROVAL_WAIT.source, "gi"), " ")
    .replace(/\s+/g, " ")
    .replace(/^[,;:\-–—.\s]+|[,;:\-–—.\s]+$/g, "")
    .trim();
  if (replaced && !isApprovalWaitText(replaced)) return replaced;
  return "";
}

export function executionContract(input: TaskContract): TaskContract {
  const steps = input.steps
    .map((step) => step.trim())
    .filter((step) => step && !isApprovalWaitText(step));
  const intention =
    executableText(input.intention) ||
    steps[0] ||
    executableText(input.endState) ||
    "Complete the approved work.";
  const endState =
    executableText(input.endState) ||
    intention ||
    "The approved deliverable is complete.";
  return {
    intention,
    endState,
    steps: steps.length > 0 ? steps : [`Carry out the approved work for: ${endState}`],
  };
}
