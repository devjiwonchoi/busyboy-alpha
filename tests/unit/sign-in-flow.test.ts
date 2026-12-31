import { describe, expect, it } from "vitest";
import {
  isInvalidCredentialsError,
  messageForFailedSignIn,
  serverSignInError,
  WRONG_PASSWORD_ERROR,
} from "@/lib/sign-in-flow";

describe("sign-in errors", () => {
  it("maps invalid credentials to the wrong-password message", () => {
    expect(
      isInvalidCredentialsError({
        status: 401,
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      }),
    ).toBe(true);
    expect(
      messageForFailedSignIn({
        status: 401,
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      }),
    ).toBe(WRONG_PASSWORD_ERROR);
    expect(
      messageForFailedSignIn({
        status: 400,
        message: "Invalid email",
      }),
    ).toBe("Invalid email");
  });

  it("shows a specific server error when sign-in fails with HTTP 500", () => {
    expect(serverSignInError(500)).toBe(
      "Server error while signing in (500). Try again or check the deploy.",
    );
    expect(
      messageForFailedSignIn({
        status: 500,
        message: "",
      }),
    ).toBe("Server error while signing in (500). Try again or check the deploy.");
    expect(
      messageForFailedSignIn({
        status: 500,
      }),
    ).toBe("Server error while signing in (500). Try again or check the deploy.");
    expect(
      messageForFailedSignIn({
        status: 503,
        message: "Internal Server Error",
      }),
    ).toBe("Server error while signing in (503). Try again or check the deploy.");
    expect(messageForFailedSignIn({})).toBe(
      "Could not sign in. Try again or check the deploy.",
    );
  });
});
