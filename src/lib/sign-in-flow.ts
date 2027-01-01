export const WRONG_PASSWORD_ERROR = "Wrong password for this email.";
export const EMAIL_NOT_INVITED_ERROR =
  "This email isn't invited yet. Ask for an invite.";
export const EMAIL_NOT_INVITED_CODE = "EMAIL_NOT_INVITED";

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

export function isEmailNotInvitedError(
  error: AuthClientError | null | undefined,
): boolean {
  if (!error) return false;
  const code = readCode(error);
  const message = readMessage(error);
  return (
    code === EMAIL_NOT_INVITED_CODE ||
    message === EMAIL_NOT_INVITED_ERROR
  );
}

export function messageForFailedSignIn(
  signInError: AuthClientError | null | undefined,
): string {
  if (isEmailNotInvitedError(signInError)) {
    return EMAIL_NOT_INVITED_ERROR;
  }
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
