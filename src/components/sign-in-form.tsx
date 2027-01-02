"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { FormError } from "@/components/form-error";
import { PasswordInput } from "@/components/password-input";
import { authClient } from "@/lib/auth-client";
import { messageForFailedSignIn } from "@/lib/sign-in-flow";
import { Button, Stack } from "@/ui/layout";

export function SignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  return (
    <form
      method="post"
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        const signedIn = await authClient.signIn.email({ email, password });
        if (signedIn.error) {
          setError(messageForFailedSignIn(signedIn.error));
          return;
        }
        router.push("/");
      }}
    >
      <Stack gap={3}>
        <Field name="email">
          <FieldLabel>Email</FieldLabel>
          <Input
            type="email"
            className="min-h-tap"
            value={email}
            onValueChange={setEmail}
            autoComplete="email"
            required
          />
        </Field>
        <Field name="password">
          <FieldLabel>Password</FieldLabel>
          <PasswordInput
            value={password}
            onValueChange={setPassword}
            autoComplete="current-password"
            required
          />
        </Field>
        {error ? <FormError data-testid="sign-in-error">{error}</FormError> : null}
        <Button type="submit" disabled={!hydrated}>
          Continue
        </Button>
      </Stack>
    </form>
  );
}
