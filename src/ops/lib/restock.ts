// What to restock now: mini markets by how often each account is visited, nicotine by par (Jordan, 2027-01-01).
// Mini markets cost what sold since the last visit, at cost. Nicotine is the shopping list's own lines.
import { supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { listAccountNames } from "@/ops/lib/accounts"
import { loadShopping, type ShopLine } from "@/ops/lib/shopping"
import type { MoneyData } from "@/ops/lib/money"

export type Visit = { id: string; name: string; machines: number; last: string | null; every: number | null; set: boolean; due: string | null; cost: number }
export type Restock = { minis: Visit[]; nicotine: ShopLine[]; nicotineCost: number; slow: { item: string; name: string; empty: number }[]; lastCount: string | null; countStale: boolean }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null }

export async function loadRestock(d: MoneyData): Promise<Restock> {
  const t = today()
  const [accounts, trips, shop] = await Promise.all([
    listAccountNames(),
    supabase.from("ops_trips").select("trip_date, kind, ops_trip_machines(machine_id)").is("archived_at", null).neq("kind", "shopping").gte("trip_date", addDays(t, -150)).order("trip_date", { ascending: false }).limit(1000),
    loadShopping(d),
  ])
  if (trips.error) throw trips.error
  const rows = trips.data as unknown as { trip_date: string; kind: string; ops_trip_machines: { machine_id: string }[] }[]
  const mini = new Set(d.machines.filter((m) => m.kind === "mini_market" && !m.soon).map((m) => m.id))
  const saved = (d.settings.checks.cadence ?? {}) as Record<string, number>
  const minis = accounts.map((a): Visit | null => {
    const ids = new Set(a.machine_ids.filter((id) => mini.has(id)))
    if (!ids.size) return null
    const days = [...new Set(rows.filter((r) => r.ops_trip_machines.some((m) => ids.has(m.machine_id))).map((r) => r.trip_date))]
    const last = days[0] ?? null
    const gaps = days.slice(0, 7).slice(0, -1).map((x, i) => daysBetween(days[i + 1], x))
    const every = saved[a.id] ?? median(gaps)
    // Each machine from its own last visit: one trip may have skipped some.
    const cost = [...ids].reduce((s, id) => {
      const from = rows.find((r) => r.ops_trip_machines.some((m) => m.machine_id === id))?.trip_date ?? addDays(t, -30)
      return s + d.sales.filter((x) => x.machine_id === id && x.day > from).reduce((c, x) => c + x.cogs, 0)
    }, 0)
    return { id: a.id, name: a.name, machines: ids.size, last, every, set: a.id in saved, due: last && every ? addDays(last, every) : null, cost: Math.round(cost * 100) / 100 }
  }).filter((x): x is Visit => !!x).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))
  const nicotine = shop.lines.filter((l) => l.vertical === "nicotine_tobacco" && !l.ticked)
  const lastCount = shop.stock.lastCount
  return {
    minis, nicotine, nicotineCost: nicotine.reduce((s, l) => s + (l.line ?? 0), 0), slow: shop.slow, lastCount,
    countStale: !lastCount || rows.some((r) => r.trip_date > lastCount),
  }
}
/** Due today or already past. */
export const isDue = (v: Visit, t = today()) => !!v.due && v.due <= t && v.cost > 0
