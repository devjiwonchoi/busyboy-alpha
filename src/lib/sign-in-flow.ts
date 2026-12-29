export const WRONG_PASSWORD_ERROR = "Wrong password for this email.";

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

export function isExistingUserSignUpError(
  error: AuthClientError | null | undefined,
): boolean {
  if (!error) return false;
  const code = readCode(error);
  const message = readMessage(error).toLowerCase();
  return (
    code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
    code === "USER_ALREADY_EXISTS" ||
    message.includes("user already exists")
  );
}

export function shouldFallbackToSignUp(
  signInError: AuthClientError | null | undefined,
): boolean {
  // Better Auth returns the same 401 for a missing account and a wrong password,
  // so sign-up is the only way to tell a first-time allowlisted user apart.
  return isInvalidCredentialsError(signInError);
}

export function messageForFailedSignIn(
  signInError: AuthClientError | null | undefined,
  signUpError?: AuthClientError | null,
): string {
  if (isExistingUserSignUpError(signUpError)) {
    return WRONG_PASSWORD_ERROR;
  }
  const signUpMessage = readMessage(signUpError);
  if (signUpMessage) return signUpMessage;
  const signInMessage = readMessage(signInError);
  if (signInMessage) return signInMessage;
  return "Could not sign in";
}
