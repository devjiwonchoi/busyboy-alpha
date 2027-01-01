"use client";

import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { useState } from "react";
import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import { PasswordInput } from "@/components/password-input";
import { authClient } from "@/lib/auth-client";

const MIN_PASSWORD_LENGTH = 8;

type AuthClientError = {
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

export function messageForFailedPasswordChange(
  error: AuthClientError | null | undefined,
): string {
  const code = readCode(error);
  const message = readMessage(error);
  const lower = message.toLowerCase();
  if (code === "INVALID_PASSWORD" || lower === "invalid password") {
    return "Wrong current password.";
  }
  if (code === "PASSWORD_TOO_SHORT" || lower.includes("password too short")) {
    return "Password must be at least 8 characters.";
  }
  if (code === "PASSWORD_TOO_LONG" || lower.includes("password too long")) {
    return "Password is too long.";
  }
  if (message) return message;
  const status = error?.status;
  if (typeof status === "number" && status > 0) {
    return `Could not change password. (${status})`;
  }
  return "Could not change password.";
}

export function ChangePasswordView() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <div
      data-testid="password-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block">
        <PageBackLink
          href="/settings"
          label="Settings"
          testId="password-settings-back"
        />
      </div>
      <div className="mx-auto min-h-0 w-full max-w-[720px] flex-1 overflow-y-auto px-5 pb-10 pt-2 md:px-10 md:pt-6">
        <h1 className="mb-6 text-[34px] leading-[1.15] font-semibold tracking-[-0.035em] md:text-[40px]">
          Password
        </h1>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setError("");
            setSuccess("");
            if (newPassword !== confirmPassword) {
              setError("New passwords do not match.");
              return;
            }
            if (newPassword.length < MIN_PASSWORD_LENGTH) {
              setError("Password must be at least 8 characters.");
              return;
            }
            setSaving(true);
            const changed = await authClient
              .changePassword({
                currentPassword,
                newPassword,
                revokeOtherSessions: true,
              })
              .catch(() => null);
            setSaving(false);
            if (!changed) {
              setError("Could not change password.");
              return;
            }
            if (changed.error) {
              setError(messageForFailedPasswordChange(changed.error));
              return;
            }
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setSuccess("Password changed.");
          }}
        >
          <Field name="current-password">
            <FieldLabel>Current password</FieldLabel>
            <PasswordInput
              value={currentPassword}
              onValueChange={setCurrentPassword}
              autoComplete="current-password"
              required
              showLabel="Show current password"
              hideLabel="Hide current password"
              data-testid="change-password-current"
            />
          </Field>
          <Field name="new-password">
            <FieldLabel>New password</FieldLabel>
            <PasswordInput
              value={newPassword}
              onValueChange={setNewPassword}
              autoComplete="new-password"
              required
              showLabel="Show new password"
              hideLabel="Hide new password"
              data-testid="change-password-new"
            />
          </Field>
          <Field name="confirm-password">
            <FieldLabel>Confirm new password</FieldLabel>
            <PasswordInput
              value={confirmPassword}
              onValueChange={setConfirmPassword}
              autoComplete="new-password"
              required
              showLabel="Show confirm new password"
              hideLabel="Hide confirm new password"
              data-testid="change-password-confirm"
            />
          </Field>
          {error ? (
            <FormError data-testid="change-password-error">{error}</FormError>
          ) : null}
          {success ? (
            <p
              data-testid="change-password-success"
              className="text-sm text-[var(--ui-muted-foreground)]"
            >
              {success}
            </p>
          ) : null}
          <Button
            type="submit"
            className="min-h-11"
            disabled={saving}
            data-testid="change-password-save"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      </div>
    </div>
  );
}
