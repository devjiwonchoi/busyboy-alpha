"use client";

import {
  PasswordInput as UiPasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input";
import { EyeIcon, EyeSlashIcon } from "@/ui/icons";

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
      className="min-h-tap w-full"
    >
      <PasswordInputControl
        aria-label={ariaLabel}
        placeholder={placeholder}
        data-testid={testId}
        className="min-h-tap"
      />
      <PasswordInputToggle
        render={(props, state) => (
          <button
            {...props}
            className="inline-flex min-h-tap min-w-tap items-center justify-center"
            aria-label={state.visible ? hideLabel : showLabel}
          >
            {state.visible ? <EyeSlashIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        )}
      />
    </UiPasswordInput>
  );
}
