import { describe, expect, it } from "vitest";
import {
  isInvalidCredentialsError,
  messageForFailedSignIn,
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
});
