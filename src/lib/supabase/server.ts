import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseEnv } from "./env";

/** Supabase-klient för serverkomponenter och server actions, som inloggad användare. */
export async function createClient() {
  const env = supabaseEnv();
  if (!env) throw new Error("Supabase är inte konfigurerat");
  const store = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Anropat från en serverkomponent; middleware förnyar sessionen.
        }
      },
    },
  });
}
