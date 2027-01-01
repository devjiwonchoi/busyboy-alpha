/**
 * Git identities allowed to land in this repository.
 * Exact emails and `*` globs (for GitHub noreply prefixes) live in this one list.
 */
export const ALLOWED_COMMIT_EMAILS = [
  "devjiwonchoi@users.noreply.github.com",
  "*+devjiwonchoi@users.noreply.github.com",
  "374463677+busyboy-alpha-devjiwonchoi[bot]@users.noreply.github.com",
  "cursoragent@cursor.com",
  "noreply@github.com",
  "*+github-actions[bot]@users.noreply.github.com",
  "github-actions[bot]@users.noreply.github.com",
  // Current owner commit email on main; squash/merge commits use this address.
  "devjiwonchoi@gmail.com",
] as const;

/** GitHub App bot identity used for sandbox worker commits. */
export const SANDBOX_GIT_AUTHOR = {
  name: "busyboy-alpha-devjiwonchoi[bot]",
  email: "374463677+busyboy-alpha-devjiwonchoi[bot]@users.noreply.github.com",
} as const;

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^@\\s]+");
  return new RegExp(`^${escaped}$`, "i");
}

const ALLOWED_COMMIT_EMAIL_MATCHERS = ALLOWED_COMMIT_EMAILS.map(globToRegExp);

export function normalizeCommitEmail(email: string): string {
  return email.trim().replace(/^<|>$/g, "").toLowerCase();
}

export function isAllowedCommitEmail(email: string): boolean {
  const normalized = normalizeCommitEmail(email);
  if (!normalized) return false;
  return ALLOWED_COMMIT_EMAIL_MATCHERS.some((matcher) => matcher.test(normalized));
}
