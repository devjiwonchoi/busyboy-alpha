import { SignInForm } from "@/components/sign-in-form";

export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 p-4">
      <h1 className="text-xl font-semibold">BusyBoy</h1>
      <p>Sign in with an allowlisted email.</p>
      <SignInForm />
    </main>
  );
}
