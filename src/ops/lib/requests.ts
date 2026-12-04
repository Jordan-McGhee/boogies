import { useEffect, useSyncExternalStore } from "react"
import { supabase } from "@/ops/lib/supabase"

// Customer requests from the QR form (owner only: the database returns nothing to restockers).

export type ReqKind = "product" | "refund" | "overcharge" | "issue"
export type Req = {
  id: string; created_at: string; kind: ReqKind; status: string
  category: string | null; product: string | null; issue: string | null; reason: string | null; details: string | null
  order_date: string | null; order_time: string | null; amount_cents: number | null; card_last4: string | null; email: string | null
  machine: { id: string; venue: string; vertical: string } | null
}

export type Status = { value: string; label: string; tone: string; open: boolean }
const NEW: Status = { value: "new", label: "New", tone: "bg-brand-pink text-[#1d1626]", open: true }
export const SPAM: Status = { value: "spam", label: "Spam", tone: "bg-muted text-muted-foreground", open: false }
const DONE = "bg-emerald-100 text-emerald-900"
const GRAY = "bg-muted text-muted-foreground"
const STATUSES: Record<"product" | "money" | "issue", Status[]> = {
  product: [NEW, { value: "ordered", label: "Ordered", tone: "bg-sky-100 text-sky-900", open: true },
    { value: "stocked", label: "Stocked", tone: DONE, open: false }, { value: "declined", label: "Won't carry", tone: GRAY, open: false }],
  money: [NEW, { value: "refunded", label: "Refunded", tone: DONE, open: false }, { value: "denied", label: "Denied", tone: GRAY, open: false }],
  issue: [NEW, { value: "fixing", label: "Working on it", tone: "bg-amber-100 text-amber-900", open: true },
    { value: "fixed", label: "Fixed", tone: DONE, open: false }],
}
export const statusesFor = (k: ReqKind) => (k === "product" ? STATUSES.product : k === "issue" ? STATUSES.issue : STATUSES.money)
export const statusOf = (k: ReqKind, v: string) => [...statusesFor(k), SPAM].find((s) => s.value === v) ?? SPAM
export const isOpen = (r: Req) => statusOf(r.kind, r.status).open

/** Product text compared without case or extra spaces. */
export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")

export type Group = { key: string; product: string; category: string | null; machine: Req["machine"]; items: Req[]; status: string }

/** Same product at the same machine is one row. Open requests group together; closed ones group by status. */
export function groupProducts(list: Req[]): Group[] {
  const map = new Map<string, Group>()
  for (const r of list) {
    if (r.kind !== "product" || !r.product) continue
    const key = `${norm(r.product)}|${r.machine?.id}|${isOpen(r) ? "open" : r.status}`
    const g = map.get(key) ?? { key, product: r.product.trim(), category: r.category, machine: r.machine, items: [], status: r.status }
    g.items.push(r)
    map.set(key, g)
  }
  return [...map.values()].map((g) => {
    g.items.sort((a, b) => b.created_at.localeCompare(a.created_at))
    g.product = g.items[0].product!.trim()
    g.status = g.items.some((i) => i.status === "ordered") ? "ordered" : g.items[0].status
    return g
  }).sort((a, b) => b.items.length - a.items.length || b.items[0].created_at.localeCompare(a.items[0].created_at))
}

/** What the REQUESTS badge counts: new product groups plus each new refund or problem. */
export const newCount = (list: Req[]) =>
  groupProducts(list.filter((r) => r.status === "new")).length + list.filter((r) => r.kind !== "product" && r.status === "new").length

// One shared list for the nav badge and the Requests page.
let list: Req[] = []
let loaded = false
let error: string | null = null
const subs = new Set<() => void>()
const emit = (next: Req[]) => { list = next; loaded = true; subs.forEach((f) => f()) }

async function refresh() {
  const { data, error: e } = await supabase.from("customer_requests")
    .select("id, created_at, kind, status, category, product, issue, reason, details, order_date, order_time, amount_cents, card_last4, email, machine:machines(id, venue, vertical)")
    .order("created_at", { ascending: false }).limit(1000)
  error = e ? e.message : null
  if (data) emit(data as unknown as Req[])
  else { loaded = true; subs.forEach((f) => f()) }
}

export const requests = {
  refresh,
  /** Sets the status and returns an undo. */
  async setStatus(ids: string[], status: string) {
    const before = list
    emit(list.map((r) => (ids.includes(r.id) ? { ...r, status } : r)))
    const { error: e } = await supabase.from("customer_requests").update({ status }).in("id", ids)
    if (e) { emit(before); throw e }
    const prev = new Map(before.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.status]))
    return async () => {
      emit(list.map((r) => (prev.has(r.id) ? { ...r, status: prev.get(r.id)! } : r)))
      // Requests in one group can start on different statuses, so restore each one.
      const byStatus = new Map<string, string[]>()
      for (const [id, s] of prev) byStatus.set(s, [...(byStatus.get(s) ?? []), id])
      await Promise.all([...byStatus].map(([s, idList]) => supabase.from("customer_requests").update({ status: s }).in("id", idList)))
    }
  },
}

const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } }

/** Live list of requests. Polls every two minutes while open. Pass false for restockers. */
export function useRequests(enabled = true) {
  const value = useSyncExternalStore(subscribe, () => list)
  const isLoaded = useSyncExternalStore(subscribe, () => loaded)
  const err = useSyncExternalStore(subscribe, () => error)
  useEffect(() => {
    if (!enabled) return
    if (!loaded) refresh()
    const t = setInterval(refresh, 120_000)
    const onFocus = () => refresh()
    window.addEventListener("focus", onFocus)
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus) }
  }, [enabled])
  return { list: value, loaded: isLoaded, error: err }
}
