import type { Metadata } from "next";

import { AuthCard } from "../../components/auth/auth-card";
import { ResetConfirmForm, ResetRequestForm } from "../../components/auth/reset-forms";

export const metadata: Metadata = { title: "Redefinir senha — plugga-os" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <AuthCard variant="single">
      {token ? <ResetConfirmForm token={token} /> : <ResetRequestForm />}
    </AuthCard>
  );
}
