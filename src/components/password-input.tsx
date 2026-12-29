"use client";

import {
  PasswordInput as UiPasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input";

type PasswordInputProps = {
  value: string;
  onValueChange: (value: string) => void;
  autoComplete?: "current-password" | "new-password" | "off" | (string & {});
  required?: boolean;
  placeholder?: string;
  showLabel?: string;
  hideLabel?: string;
  "aria-label"?: string;
  "data-testid"?: string;
};

function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a3 3 0 0 0 4.2 4.2" />
      <path d="M9.9 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a18.4 18.4 0 0 1-3.2 4.4" />
      <path d="M6.1 6.1C3.8 7.8 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.2-.8" />
    </svg>
  );
}

export function PasswordInput({
  value,
  onValueChange,
  autoComplete,
  required,
  placeholder,
  showLabel = "Show password",
  hideLabel = "Hide password",
  "aria-label": ariaLabel,
  "data-testid": testId,
}: PasswordInputProps) {
  return (
    <UiPasswordInput
      value={value}
      onValueChange={onValueChange}
      autoComplete={autoComplete}
      required={required}
      className="w-full"
      style={{ minHeight: 44 }}
    >
      <PasswordInputControl
        aria-label={ariaLabel}
        placeholder={placeholder}
        data-testid={testId}
      />
      <PasswordInputToggle
        render={(props, state) => (
          <button
            {...props}
            aria-label={state.visible ? hideLabel : showLabel}
            style={{ ...props.style, minWidth: 44, minHeight: 44 }}
          >
            {state.visible ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
      />
    </UiPasswordInput>
  );
}
