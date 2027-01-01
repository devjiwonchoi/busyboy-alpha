import { SignInForm } from "@/components/sign-in-form";
import { Stack, Text } from "@/ui/layout";
import { AppShell, PageHeader } from "@/ui/shell";

export default function SignInPage() {
  return (
    <AppShell screen="sign-in">
      <PageHeader title="BusyBoy" />
      <main className="flex min-h-0 flex-1 items-center justify-center bg-background text-foreground">
        <Stack gap={4} className="column">
          <Text variant="body">Sign in with an allowlisted email.</Text>
          <SignInForm />
        </Stack>
      </main>
    </AppShell>
  );
}
