export const WRONG_PASSWORD_ERROR = "Wrong password for this email.";

export function serverSignInError(status: number): string {
  return `Server error while signing in (${status}). Try again or check the deploy.`;
}

export type AuthClientError = {
  message?: string | null;
  status?: number | null;
  code?: string | null;
  error?: {
    message?: string | null;
    code?: string | null;
  } | null;
};

function readCode(error: AuthClientError | null | undefined): string {
  return (error?.code ?? error?.error?.code ?? "").trim().toUpperCase();
}

function readMessage(error: AuthClientError | null | undefined): string {
  return (error?.message ?? error?.error?.message ?? "").trim();
}

export function isInvalidCredentialsError(
  error: AuthClientError | null | undefined,
): boolean {
  if (!error) return false;
  const code = readCode(error);
  const message = readMessage(error).toLowerCase();
  return (
    error.status === 401 ||
    code === "INVALID_EMAIL_OR_PASSWORD" ||
    message.includes("invalid email or password")
  );
}

export function messageForFailedSignIn(
  signInError: AuthClientError | null | undefined,
): string {
  if (isInvalidCredentialsError(signInError)) {
    return WRONG_PASSWORD_ERROR;
  }
  const status = signInError?.status;
  if (typeof status === "number" && status >= 500) {
    return serverSignInError(status);
  }
  const signInMessage = readMessage(signInError);
  if (signInMessage) return signInMessage;
  if (typeof status === "number" && status > 0) {
    return serverSignInError(status);
  }
  return "Could not sign in. Try again or check the deploy.";
}
