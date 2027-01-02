import { SignInForm } from "@/components/sign-in-form";
import { Stack, Text } from "@/ui/layout";

export default function SignInPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-ui-4 text-foreground">
      <Stack gap={4} className="w-full max-w-md">
        <Text variant="title">BusyBoy</Text>
        <Text variant="body">Sign in with an allowlisted email.</Text>
        <SignInForm />
      </Stack>
    </main>
  );
}
