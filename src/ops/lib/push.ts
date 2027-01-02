import { callFunction, supabase } from "@/ops/lib/supabase"
import { OPS_HOST } from "@/ops/lib/paths"

// Phone alerts on this device. The switches are kept per device, in ops_push_devices.
// The sending side is supabase/functions/_shared/push.ts; the kinds must match.
export const ALERT_KINDS = [
  { when: "Right away", items: [
    { kind: "refund", label: "Refunds and overcharges", sub: "A customer asks for money back" },
    { kind: "problem", label: "Machine problems", sub: "A customer reports a broken machine" },
    { kind: "trip", label: "New trips", sub: "Jacob or Abbey logs a trip" },
    { kind: "low", label: "Storage running low", sub: "Someone flags an item on a trip" },
    { kind: "edit", label: "Trip edits and machine notes", sub: "A saved trip or note changes" },
  ] },
  { when: "Through the day", items: [
    { kind: "sales", label: "Sales totals", sub: "10 AM, 1, 4, 7 and 10 PM, then a summary at 11:55 PM. Shows dollars." },
  ] },
  { when: "Every morning at 8", items: [
    { kind: "exp", label: "Expiring stock", sub: "30, 14, 7 and 0 days before the date" },
    { kind: "todo", label: "To do and account reminders", sub: "Anything due that day" },
    { kind: "bill", label: "Bills due soon", sub: "The bill's name, never the amount" },
  ] },
  { when: "Every night at 9", items: [
    { kind: "prod", label: "Product requests", sub: "One alert with the day's count" },
  ] },
] as const

const supported = () => OPS_HOST && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
export const isIphone = /iPhone|iPad/.test(navigator.userAgent)

export type PushState = { status: "unsupported" | "blocked" | "off" } | { status: "on"; endpoint: string; off: string[] }

const current = async () => (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null

export async function pushState(): Promise<PushState> {
  if (!supported()) return { status: "unsupported" }
  if (Notification.permission === "denied") return { status: "blocked" }
  const sub = await current()
  if (!sub) return { status: "off" }
  const { data, error } = await supabase.from("ops_push_devices").select("off_kinds").eq("endpoint", sub.endpoint).maybeSingle()
  if (error) throw error
  return data ? { status: "on", endpoint: sub.endpoint, off: data.off_kinds } : { status: "off" }
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

/** Call straight from a tap: the iPhone only shows its Allow question then. */
export async function turnOn(): Promise<PushState> {
  if (await Notification.requestPermission() !== "granted") return pushState()
  await navigator.serviceWorker.register("/ops-sw.js")
  const reg = await navigator.serviceWorker.ready
  const { key } = await callFunction<{ key: string }>("push", { mode: "key" })
  // Start clean: a leftover subscription made with another key can't be reused.
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
  const { keys } = sub.toJSON()
  const { error } = await supabase.from("ops_push_devices").insert({ endpoint: sub.endpoint, p256dh: keys?.p256dh, auth: keys?.auth })
  if (error) { await sub.unsubscribe(); throw new Error(error.message) }
  return pushState()
}

export async function turnOff() {
  if (!supported()) return
  const sub = await current()
  if (!sub) return
  // If the row can't be deleted, the next alert finds the address gone and deletes it.
  await Promise.resolve(supabase.from("ops_push_devices").delete().eq("endpoint", sub.endpoint)).catch(() => {})
  await sub.unsubscribe()
}

/** Signing out stops alerts on this device. Never holds up the sign-out. */
export const turnOffQuietly = () => Promise.race([turnOff().catch(() => {}), new Promise<void>((done) => setTimeout(done, 3000))])

export async function setKinds(endpoint: string, off: string[]) {
  const { error } = await supabase.from("ops_push_devices").update({ off_kinds: off }).eq("endpoint", endpoint)
  if (error) throw new Error(error.message)
}

export const sendTest = (endpoint: string) => callFunction("push", { mode: "test", endpoint })
