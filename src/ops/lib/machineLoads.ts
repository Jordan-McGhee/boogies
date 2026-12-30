// Units loaded into and taken out of nicotine machines, from ops_vtm_stock_log (money-sync writes it
// each hour). Loaded units left storage; units taken out unsold go back, unless marked as gone.
import { today } from "@/ops/lib/format"
import { nicKind } from "@/ops/lib/nicotine"
import { supabase } from "@/ops/lib/supabase"

type Row = { machine_no: string; product_key: string; product_name: string; prev_at: string; at: string; net: number; returned: boolean }
export type Loads = { ready: boolean; since: Map<string, string>; rows: Row[] }
/** Unsold units taken out of one machine on one day. */
export type TakenOut = { id: string; machine_no: string; product_key: string; name: string; day: string; qty: number; returned: boolean; rows: { prev_at: string }[] }

export const FIRST_AT = "1970-01-01T00:00:00+00:00"
export const productKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "")
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" })

/** Reads past the 1,000 row limit. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<{ data: T[]; error: { code?: string; message: string } | null }> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await page(i, i + 999)
    if (error) return { data: out, error }
    out.push(...((data ?? []) as T[]))
    if (((data ?? []) as T[]).length < 1000) return { data: out, error: null }
  }
}

export async function listLoads(): Promise<Loads> {
  const cols = "machine_no, product_key, product_name, prev_at, at, net, returned"
  const [first, moved] = await Promise.all([
    allRows<Row>((a, b) => supabase.from("ops_vtm_stock_log").select(cols).eq("prev_at", FIRST_AT).order("at").order("machine_no").order("product_key").range(a, b)),
    allRows<Row>((a, b) => supabase.from("ops_vtm_stock_log").select(cols).neq("net", 0).order("at").order("machine_no").order("product_key").range(a, b)),
  ])
  // Before its SQL is run, storage falls back to units sold.
  if (first.error || moved.error) return { ready: false, since: new Map(), rows: [] }
  const since = new Map<string, string>()
  for (const r of first.data) if (!since.has(r.machine_no)) since.set(r.machine_no, r.at)
  return { ready: since.size > 0, since, rows: moved.data }
}

/** Days when a machine ended up with fewer units than its sales explain, newest first. */
export function takenOut(l: Loads): TakenOut[] {
  const by = new Map<string, TakenOut>()
  for (const r of l.rows) {
    const day = dayOf(r.at), id = `${r.machine_no}|${r.product_key}|${day}`
    const e = by.get(id) ?? { id, machine_no: r.machine_no, product_key: r.product_key, name: r.product_name, day, qty: 0, returned: true, rows: [] }
    e.qty -= r.net
    if (r.net < 0) { e.rows.push({ prev_at: r.prev_at }); e.returned = e.returned && r.returned }
    by.set(id, e)
  }
  return [...by.values()].filter((x) => x.qty > 0).sort((a, b) => b.day.localeCompare(a.day) || b.qty - a.qty)
}

export async function setReturned(t: TakenOut, returned: boolean) {
  const { error } = await supabase.from("ops_vtm_stock_log").update({ returned }).eq("machine_no", t.machine_no).eq("product_key", t.product_key).in("prev_at", t.rows.map((r) => r.prev_at)).lt("net", 0)
  if (error) throw error
}

/** Flavors no machine carries any more because they were pulled for not selling, plus zero nicotine ones. */
export function setAside(name: string, inMachines: Set<string>, l: Loads) {
  const k = productKey(name)
  if (inMachines.has(k) || nicKind(name) !== "vape") return false
  return /zero nic|nicotine.?free|\b0 ?mg\b|\b0%/i.test(name) || l.rows.some((r) => r.product_key === k && r.net < 0)
}

export type Since = { on_date: string; created_at: string } | null
type Sold = { machine_no: string; product_name: string; day: string; units: number }
/** Units that left storage for the machines since a count, and units that came back. */
export function machineMoves(name: string, c: Since, sold: Sold[], l: Loads, day = today()) {
  if (!c) return { loaded: 0, back: 0 }
  const k = productKey(name)
  // A count entered on its own day counts from that minute; one entered later covers its whole day.
  const from = dayOf(c.created_at) === c.on_date ? Date.parse(c.created_at) : Date.parse(`${c.on_date}T23:59:59-05:00`)
  let loaded = 0, back = 0
  // Before a machine was tracked, what sold is the best guess at what was loaded.
  for (const s of sold) {
    if (productKey(s.product_name) !== k || s.day <= c.on_date || s.day > day) continue
    const start = l.since.get(s.machine_no)
    if (!start || s.day < dayOf(start)) loaded += s.units
  }
  for (const r of l.rows) {
    if (r.product_key !== k || Date.parse(r.at) <= from) continue
    if (r.net > 0) loaded += r.net
    else if (r.returned) back -= r.net
  }
  return { loaded, back }
}
