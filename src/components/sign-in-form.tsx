"use client";

import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PasswordInput } from "@/components/password-input";
import { authClient } from "@/lib/auth-client";
import {
  messageForFailedSignIn,
  shouldFallbackToSignUp,
} from "@/lib/sign-in-flow";

export function SignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        const signedIn = await authClient.signIn.email({ email, password });
        if (signedIn.error) {
          if (!shouldFallbackToSignUp(signedIn.error)) {
            setError(messageForFailedSignIn(signedIn.error));
            return;
          }
          const created = await authClient.signUp.email({
            email,
            password,
            name: email.split("@")[0] ?? "user",
          });
          if (created.error) {
            setError(messageForFailedSignIn(signedIn.error, created.error));
            return;
          }
        }
        router.push("/");
      }}
    >
      <Field name="email">
        <FieldLabel>Email</FieldLabel>
        <Input
          type="email"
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
      {error ? (
        <section
          data-testid="sign-in-error"
          role="alert"
          className="rounded-2xl border border-red-600 bg-red-50 px-3.5 py-2.5 text-sm text-red-950"
        >
          <strong className="inline-flex items-center rounded-md bg-red-600 px-2 py-0.5 text-xs font-semibold tracking-wide text-white uppercase">
            Error
          </strong>
          <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed [overflow-wrap:anywhere]">
            {error}
          </p>
        </section>
      ) : null}
      <Button type="submit" className="min-h-11">
        Continue
      </Button>
    </form>
  );
}
