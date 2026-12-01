"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isDemoMode } from "@/lib/supabase/env";

export interface LoginState {
  step: "email" | "code";
  email?: string;
  error?: string;
}

const emailSchema = z.string().trim().toLowerCase().email();
const codeSchema = z.string().trim().regex(/^\d{6}$/);

/**
 * Steg 1: skicka engångskod. shouldCreateUser: false gör att bara inbjudna
 * konton kan logga in. Svaret är detsamma oavsett om adressen finns, så att
 * ingen kan ta reda på vilka som har konto.
 */
export async function requestCode(_: LoginState, form: FormData): Promise<LoginState> {
  const email = emailSchema.safeParse(form.get("email"));
  if (!email.success) return { step: "email", error: "Ange en giltig e-postadress." };
  if (isDemoMode()) return { step: "code", email: email.data };

  const supabase = await createClient();
  await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: false } });
  return { step: "code", email: email.data };
}

/** Steg 2: verifiera koden. */
export async function verifyCode(state: LoginState, form: FormData): Promise<LoginState> {
  const code = codeSchema.safeParse(form.get("code"));
  if (!state.email || !code.success) return { ...state, error: "Koden består av sex siffror." };
  if (isDemoMode()) redirect("/");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: state.email, token: code.data, type: "email" });
  if (error) return { ...state, error: "Koden stämmer inte eller har gått ut." };
  redirect("/");
}
