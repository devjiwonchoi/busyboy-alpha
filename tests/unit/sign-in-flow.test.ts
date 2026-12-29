import { describe, expect, it } from "vitest";
import {
  isExistingUserSignUpError,
  messageForFailedSignIn,
  shouldFallbackToSignUp,
  WRONG_PASSWORD_ERROR,
} from "@/lib/sign-in-flow";

describe("sign-in fallback", () => {
  it("falls back to sign-up only for invalid credentials", () => {
    expect(
      shouldFallbackToSignUp({
        status: 401,
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      }),
    ).toBe(true);
    expect(
      shouldFallbackToSignUp({
        status: 400,
        message: "Invalid email",
      }),
    ).toBe(false);
    expect(
      shouldFallbackToSignUp({
        status: 500,
        message: "Internal Server Error",
      }),
    ).toBe(false);
  });

  it("maps an existing-account sign-up failure to a wrong-password error", () => {
    const signUpError = {
      status: 422,
      code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
      message: "User already exists. Use another email.",
    };
    expect(isExistingUserSignUpError(signUpError)).toBe(true);
    expect(
      messageForFailedSignIn(
        { status: 401, message: "Invalid email or password" },
        signUpError,
      ),
    ).toBe(WRONG_PASSWORD_ERROR);
  });

  it("keeps allowlist and other sign-up errors visible", () => {
    expect(
      messageForFailedSignIn(
        { status: 401, message: "Invalid email or password" },
        { status: 422, message: "Failed to create user" },
      ),
    ).toBe("Failed to create user");
  });
});
