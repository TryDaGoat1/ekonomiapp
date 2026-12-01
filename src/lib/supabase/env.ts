/**
 * Supabase-inställningar. Bara den publika URL:en och den publika
 * (anon/publishable) nyckeln används här; de skyddas av RLS.
 * Tjänstenyckeln får aldrig importeras i klientkod.
 */
export function supabaseEnv(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/** Utan Supabase körs appen i demoläge med fiktiv data och utan inloggning. */
export function isDemoMode(): boolean {
  if (supabaseEnv()) return false;
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_MODE !== "true") {
    throw new Error("Supabase saknas i produktion. Sätt NEXT_PUBLIC_SUPABASE_URL och NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return true;
}
