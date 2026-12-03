import type { Metadata } from "next";
import { AuthPage } from "@/components/auth-page";
import { getSiteOrigin, getSupabaseConfig } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reenviar confirmação", robots: { index: false, follow: false } };

export default async function ResendConfirmationPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  return <AuthPage mode="resend" status={status} ready={!!getSupabaseConfig(process.env) && !!getSiteOrigin(process.env)} />;
}
