"use client";

import { useState } from "react";
import { FormError } from "@/components/form-error";
import { authClient } from "@/lib/auth-client";
import { PageHeader } from "@/ui/shell";
import { ScrollArea } from "@/ui/scroll-area";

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
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid="password-screen">
      <PageHeader
        title="Password"
        backHref="/settings"
        backLabel="Settings"
        backTestId="password-back"
      />
      <ScrollArea>
        <div className="column page-pad sections">
          <form
            className="stack stack-4"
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
            <label className="field">
              <span className="t-body strong">Current password</span>
              <input
                className="input"
                data-testid="change-password-current"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="t-body strong">New password</span>
              <input
                className="input"
                data-testid="change-password-new"
                type="password"
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="t-body strong">Confirm new password</span>
              <input
                className="input"
                data-testid="change-password-confirm"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </label>
            {error ? (
              <FormError data-testid="change-password-error">{error}</FormError>
            ) : null}
            {success ? (
              <p data-testid="change-password-success" className="t-meta muted">
                {success}
              </p>
            ) : null}
            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={saving}
              data-testid="change-password-save"
            >
              {saving ? "Saving…" : "Save password"}
            </button>
          </form>
        </div>
      </ScrollArea>
    </div>
  );
}
