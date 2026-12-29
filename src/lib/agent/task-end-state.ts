const PR_PATTERN =
  /\bPRs?\b|pull requests?|풀\s*리퀘스트|PR이\s*열|PR을\s*열|PR을\s*올려/i;
const CODE_CHANGE_PATTERN =
  /\b(readme|edit|update|document|implement|patch|commit|changelog)\b|문서화|수정|추가|작성|변경|고쳐|올려|PR/i;

export type SandboxTaskText = {
  intention: string;
  endState: string;
  steps: string[];
};

export type SandboxTaskRequirements = {
  requiresPullRequest: boolean;
  requiresCodeChange: boolean;
};

function taskText(input: SandboxTaskText): string {
  return [input.intention, input.endState, ...input.steps].join("\n");
}

export function sandboxTaskRequirements(
  input: SandboxTaskText,
): SandboxTaskRequirements {
  const text = taskText(input);
  const requiresPullRequest = PR_PATTERN.test(text);
  return {
    requiresPullRequest,
    requiresCodeChange: requiresPullRequest || CODE_CHANGE_PATTERN.test(text),
  };
}

export function unmetSandboxEndState(input: SandboxTaskText & {
  changedFiles: string[];
  prUrl: string | null;
  prNote?: string | null;
}): string | null {
  const requirements = sandboxTaskRequirements(input);
  if (requirements.requiresCodeChange && input.changedFiles.length === 0) {
    return [
      "The task end state was not met: the worker changed no files.",
      `Expected: ${input.endState}`,
    ].join(" ");
  }
  if (requirements.requiresPullRequest && !input.prUrl) {
    const note = input.prNote?.trim();
    return [
      "The task end state was not met: no pull request was opened.",
      `Expected: ${input.endState}.`,
      note || null,
    ]
      .filter(Boolean)
      .join(" ");
  }
  return null;
}
