import { createClient } from "@supabase/supabase-js"
import { showcase, showcaseFetch } from "@/ops/lib/showcase"

// Read before the client consumes the URL hash: invite and reset links land here with
// #...&type=invite or type=recovery, and those visitors need to set a password first.
export const linkType = new URLSearchParams(window.location.hash.slice(1)).get("type")

/** While the owner is viewing the app as someone else, nothing may be saved. */
export const preview = { on: false }
const WRITE_FUNCTIONS = ["money-sync", "money-ai"]
const WRITE_RPC = ["ops_log_photo_changes"]
const guardedFetch: typeof fetch = (input, init) => {
  if (preview.on) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
    const isAuth = url.includes("/auth/v1/")
    const rpc = url.match(/\/rest\/v1\/rpc\/([a-z_]+)/)?.[1]
    const fn = url.match(/\/functions\/v1\/([a-z-]+)/)?.[1]
    const write = !isAuth && (
      (url.includes("/rest/v1/") && !rpc && !["GET", "HEAD"].includes(method)) ||
      (rpc && WRITE_RPC.includes(rpc)) ||
      (fn && WRITE_FUNCTIONS.includes(fn)) ||
      (url.includes("/storage/v1/") && !["GET", "HEAD"].includes(method) && !url.includes("/object/sign/")))
    if (write) return Promise.reject(new Error("Preview only: nothing is saved while you're viewing as someone else."))
  }
  // Showcase mode: only sign-in reaches Supabase. Everything else gets made-up rows.
  if (showcase.on && !new URL(input instanceof Request ? input.url : String(input)).pathname.startsWith("/auth/v1/")) return showcaseFetch(input, init)
  return fetch(input, init)
}

// Publishable key only. Row level security in Supabase decides what each person sees.
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "boogies-ops-auth" },
  global: { fetch: guardedFetch },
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
