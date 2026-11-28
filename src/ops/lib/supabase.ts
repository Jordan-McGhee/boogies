import { createClient } from "@supabase/supabase-js"

// Read before the client consumes the URL hash: invite and reset links land here with
// #...&type=invite or type=recovery, and those visitors need to set a password first.
export const linkType = new URLSearchParams(window.location.hash.slice(1)).get("type")

// Publishable key only. Row level security in Supabase decides what each person sees.
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "boogies-ops-auth" },
})

export const PHOTO_BUCKET = "ops-photos"

/** Calls one of our Edge Functions with the signed-in user's token. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    let msg = error.message
    try {
      const j = await (error as { context?: Response }).context?.json()
      if (j?.error) msg = j.error
    } catch { /* keep the generic message */ }
    throw new Error(msg)
  }
  return data as T
}
