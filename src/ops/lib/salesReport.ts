// The Sales page: every sale at every machine, and the sums behind the charts. Owner only (RLS enforces it).
// Money is in cents and days are whole numbers (days since 1970) so periods can be added and compared.
import { supabase } from "@/ops/lib/supabase"
import { listMachines } from "@/ops/lib/api"
import { today } from "@/ops/lib/format"
import { getSettings, noTable } from "@/ops/lib/money"
import { verticalOf, type Vertical } from "@/ops/lib/verticals"
import { listVtm } from "@/ops/lib/vtm"

export type Loc = { id: string; name: string; account: string; v: Vertical; open: number }
/** profit is after tax and the product's cost, before card fees and the venue's share. Null when the cost isn't known. */
export type Item = { key: string; qty: number; paid: number; profit: number | null }
export type SaleRow = { loc: string; day: number; hour: number; items: Item[] }
export type SalesData = {
  locs: Loc[]; rows: SaleRow[]; names: Map<string, string>
  /** machine id -> product key -> units in the machine now (VTM machines only) */
  stock: Map<string, Map<string, number>>
  /** The last day counted: yesterday, the last full one. */
  end: number
  /** Mini market sales aren't in yet: the SQL hasn't been run, or the first sync after it hasn't finished. */
  noMini: boolean
}

export const dayNo = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 864e5)
export const dayOf = (n: number) => new Date(n * 864e5)
export const dayText = (n: number, o: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) => dayOf(n).toLocaleDateString("en-US", { timeZone: "UTC", ...o })
const monthNo = (n: number) => dayOf(n).getUTCFullYear() * 12 + dayOf(n).getUTCMonth()
/** First day of a month, counted in months (year x 12 + month). */
const startOf = (m: number) => Math.round(Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5)

const hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" })
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100)

/** All rows of a table, 1,000 at a time (the most Supabase returns). Null if the table isn't there yet. */
async function every<T>(table: string, cols: string, status: string, id: string): Promise<T[] | null> {
  const out: T[] = []
  for (let page = 0; page < 200; page++) {
    const { data, error } = await supabase.from(table).select(cols).eq("status", status).order(id).range(page * 1000, page * 1000 + 999)
    if (error && noTable(error)) return null
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < 1000) break
  }
  return out
}

type VtmRow = { machine_id: string; bought_at: string; day: string; product_name: string | null; quantity: number; price: number; paid: number; cogs: number }
type HahaRow = { machine_id: string; sold_at: string; day: string; total: number; tax: number; items: { id: string; name: string; qty: number; paid: number; cost: number | null }[] }

export async function loadSalesData(): Promise<SalesData> {
  const [machines, settings, accounts, vtm, haha, live] = await Promise.all([
    listMachines("all"), getSettings(),
    supabase.from("ops_accounts").select("name, ops_account_machines(machine_id)"),
    every<VtmRow>("ops_vtm_orders", "machine_id, bought_at, day, product_name, quantity, price, paid, cogs", "shipped", "order_number"),
    every<HahaRow>("ops_haha_sales", "machine_id, sold_at, day, total, tax, items", "paid", "sale_id"),
    listVtm(),
  ])
  if (accounts.error) throw accounts.error
  const acct = new Map((accounts.data as unknown as { name: string; ops_account_machines: { machine_id: string }[] }[]).flatMap((a) => a.ops_account_machines.map((m) => [m.machine_id, a.name] as const)))
  const names = new Map<string, string>()
  const seen = new Map<string, number>()
  // VTM has no product id, and the same product shows up with different spacing and capitals.
  const vtmKey = (name: string | null) => {
    const text = (name ?? "").trim().replace(/\s+/g, " ") || "Unnamed item"
    const key = `v:${text.toLowerCase().replace(/\s/g, "")}`
    if (!names.has(key)) names.set(key, text)
    return key
  }

  const rows: SaleRow[] = []
  const add = (loc: string, day: string, at: string, items: Item[]) => rows.push({ loc, day: dayNo(day), hour: Number(hourFmt.format(new Date(at))) % 24, items })
  for (const s of haha ?? []) {
    const total = Number(s.total), items: Item[] = []
    if (total <= 0) continue
    for (const i of s.items) {
      const key = `h:${i.id}`, at = Date.parse(s.sold_at), qty = Number(i.qty), paid = Number(i.paid)
      if (at >= (seen.get(key) ?? 0)) { seen.set(key, at); names.set(key, i.name) }
      items.push({ key, qty, paid: cents(paid), profit: i.cost === null ? null : cents(paid - (Number(s.tax) * paid) / total - Number(i.cost) * qty) })
    }
    add(s.machine_id, s.day, s.sold_at, items)
  }
  for (const o of vtm ?? []) {
    // Installation test vends are a cent; nothing real costs a dollar or less.
    if (Number(o.paid) <= 1) continue
    const qty = Number(o.quantity) || 1, cost = Number(o.cogs)
    add(o.machine_id, o.day, o.bought_at, [{ key: vtmKey(o.product_name), qty, paid: cents(o.paid), profit: cost > 0 ? cents(Number(o.price) * qty - cost) : null }])
  }

  // Opening day: the one set in Money, else the first sale over a dollar.
  const liveFrom = (settings.checks.live_from ?? {}) as Record<string, string>
  const first = new Map<string, number>()
  for (const r of rows) if (r.items.reduce((s, i) => s + i.paid, 0) > 100 && r.day < (first.get(r.loc) ?? Infinity)) first.set(r.loc, r.day)
  const end = dayNo(today()) - 1
  const locs = machines.flatMap((m): Loc[] => {
    const open = liveFrom[m.id] ? dayNo(liveFrom[m.id]) : first.get(m.id)
    return open === undefined || open > end || !first.has(m.id) ? [] : [{ id: m.id, name: m.name, account: acct.get(m.id) ?? m.name, v: verticalOf(m.kind), open }]
  }).sort((a, b) => a.v.localeCompare(b.v) || a.name.localeCompare(b.name))
  const openOf = new Map(locs.map((l) => [l.id, l.open]))

  const stock: SalesData["stock"] = new Map()
  for (const m of live) {
    if (!m.machine_id) continue
    const on = new Map<string, number>()
    for (const a of m.aisles) if (a.product_name && a.current_stock > 0) { const k = vtmKey(a.product_name); on.set(k, (on.get(k) ?? 0) + a.current_stock) }
    stock.set(m.machine_id, on)
  }
  return { locs, rows: rows.filter((r) => r.day >= (openOf.get(r.loc) ?? Infinity) && r.day <= end), names, stock, end, noMini: !haha?.length }
}

// ───────────── Sums ─────────────

export type Period = "4w" | "13w" | "month" | "all"
export type Filters = { period: Period; type: Vertical | "both"; loc: string }
/** A percent change, or null when there's too little before it to compare with (under 10 orders). */
export type Change = number | null

export const paidOf = (r: SaleRow) => r.items.reduce((s, i) => s + i.paid, 0)
export const total = (rows: SaleRow[]) => rows.reduce((s, r) => s + paidOf(r), 0)
const change = (now: SaleRow[], was: SaleRow[]): Change => { const b = total(was); return was.length >= 10 && b > 0 ? total(now) / b - 1 : null }
/** Location filter values: "all", "a:<account>" for a venue with several machines, or a machine id. */
export const matches = (l: Loc, f: Pick<Filters, "type" | "loc">) =>
  (f.type === "both" || l.v === f.type) && (f.loc === "all" || (f.loc.startsWith("a:") ? l.account === f.loc.slice(2) : l.id === f.loc))

export type Bar = { from: number; to: number; tick: string; title: string; partial: boolean; mini: number; nicotine: number; opened: string[] }
export type Report = ReturnType<typeof buildReport>

export function buildReport(d: SalesData, f: Filters) {
  const locs = d.locs.filter((l) => matches(l, f)), by = new Map(locs.map((l) => [l.id, l]))
  const rows = d.rows.filter((r) => by.has(r.loc)), END = d.end
  const open = locs.length ? Math.min(...locs.map((l) => l.open)) : END
  const between = (a: number, b: number) => rows.filter((r) => r.day >= a && r.day <= b)

  // The period, and the one it's compared with. "This month" is today's month, so on the 1st it is still empty.
  const m0 = monthNo(END + 1), ms = startOf(m0), lastSame = Math.min(startOf(m0 - 1) + END - ms, ms - 1)
  const range = {
    "4w": { from: END - 27, prev: [END - 55, END - 28], vs: "the 4 weeks before" },
    "13w": { from: END - 90, prev: [END - 181, END - 91], vs: "the 13 weeks before" },
    month: { from: ms, prev: [startOf(m0 - 1), lastSame], vs: lastSame <= startOf(m0 - 1) ? dayText(startOf(m0 - 1)) : `${dayText(startOf(m0 - 1))} to ${dayText(lastSame, { day: "numeric" })}` },
    all: { from: open, prev: null, vs: "" },
  }[f.period]
  const { from, vs } = range, prev = range.prev as [number, number] | null
  const cur = between(from, END), was = prev ? between(...prev) : []
  const wasOpen = (rs: SaleRow[], day: number) => rs.filter((r) => by.get(r.loc)!.open <= day)
  const sameCount = prev ? locs.filter((l) => l.open <= prev[0]).length : 0

  // Bars: days, weeks or months, whichever suits the period.
  const unit = f.period === "13w" ? "week" as const : f.period === "all" ? "month" as const : "day" as const
  const bars: Bar[] = []
  const bar = (a: number, b: number, tick: string, title: string, partial = false) => bars.push({ from: a, to: b, tick, title, partial, mini: 0, nicotine: 0, opened: [] })
  if (unit === "day") for (let i = from; i <= END; i++) bar(i, i, dayText(i), dayText(i, { weekday: "long", month: "short", day: "numeric" }))
  if (unit === "week") for (let i = from; i <= END; i += 7) bar(i, i + 6, dayText(i), `Week of ${dayText(i)}`)
  if (unit === "month") for (let m = monthNo(from); m <= monthNo(END); m++) {
    const a = startOf(m), z = startOf(m + 1) - 1
    bar(a, Math.min(z, END), dayText(a, { month: "short" }), dayText(a, { month: "long", year: "numeric" }) + (z > END ? ` so far, through ${dayText(END)}` : ""), z > END)
  }
  const barOf = (day: number) => unit === "day" ? day - from : unit === "week" ? Math.floor((day - from) / 7) : monthNo(day) - monthNo(from)
  for (const r of cur) bars[barOf(r.day)][by.get(r.loc)!.v] += paidOf(r)
  for (const l of locs) if (l.open >= from) { const k = barOf(l.open); if (k > 0) bars[k]?.opened.push(l.name) }

  const places = locs.map((l) => {
    const now = cur.filter((r) => r.loc === l.id), before = was.filter((r) => r.loc === l.id)
    return { l, sales: total(now), orders: now.length, isNew: !!prev && l.open > prev[0], openedNow: !!prev && l.open >= from, change: change(now, before), week: (total(now) / Math.max(1, END - Math.max(from, l.open) + 1)) * 7 }
  }).sort((a, b) => b.sales - a.sales)

  // Every month, newest first. The month still going is compared with the same days of the month before.
  const months = []
  for (let m = monthNo(END); locs.length && m >= monthNo(open); m--) {
    const a = startOf(m), z = Math.min(END, startOf(m + 1) - 1), partial = z < startOf(m + 1) - 1, pa = startOf(m - 1), pz = partial ? Math.min(pa + END - a, a - 1) : a - 1
    const x = between(a, z), q = between(pa, pz)
    months.push({ start: a, sales: total(x), note: partial ? `Through ${dayText(END)}, vs ${dayText(pa)} to ${dayText(pz, { day: "numeric" })}` : "", change: open <= pa ? change(x, q) : null, same: open <= pa ? change(wasOpen(x, pa), wasOpen(q, pa)) : null })
  }

  const sales = total(cur)
  return {
    locs, rows, cur, was, from, end: END, open, prev, vs, during: `${f.period === "month" ? "from" : "in"} ${vs}`, unit, bars, places, months, sales, before: total(was), change: change(cur, was),
    same: prev && sameCount && sameCount < locs.length ? change(wasOpen(cur, prev[0]), wasOpen(was, prev[0])) : null,
    weeks: (END - Math.max(from, open) + 1) / 7,
    types: (["mini", "nicotine"] as const).filter((v) => locs.some((l) => l.v === v)),
  }
}

export type Measure = "sales" | "units" | "profit"
type Tally = { sales: number; units: number; profit: number; noCost: number }

/** Best sellers, or the slowest: for nicotine what's in the machines now, for minis what has sold in the last 13 weeks. */
export function rankItems(d: SalesData, r: Report, v: Vertical, slow: boolean, by: Measure, count: number) {
  const ids = new Set(r.locs.filter((l) => l.v === v).map((l) => l.id))
  const tally = (rows: SaleRow[]) => {
    const m = new Map<string, Tally>()
    for (const x of rows) if (ids.has(x.loc)) for (const i of x.items) {
      const t = m.get(i.key) ?? { sales: 0, units: 0, profit: 0, noCost: 0 }
      t.sales += i.paid; t.units += i.qty
      if (i.profit === null) t.noCost += i.qty; else t.profit += i.profit
      m.set(i.key, t)
    }
    return m
  }
  const now = tally(r.cur), before = tally(r.was), last = new Map<string, number>(), stock = new Map<string, number>()
  for (const x of r.rows) if (ids.has(x.loc)) for (const i of x.items) last.set(i.key, Math.max(last.get(i.key) ?? 0, x.day))
  for (const id of ids) for (const [k, q] of d.stock.get(id) ?? []) stock.set(k, (stock.get(k) ?? 0) + q)
  const none: Tally = { sales: 0, units: 0, profit: 0, noCost: 0 }
  const keys = !slow ? [...now.keys()] : v === "nicotine" && stock.size ? [...stock.keys()] : [...last.keys()].filter((k) => last.get(k)! > r.end - 91)
  const list = keys.map((key) => ({ key, name: d.names.get(key) ?? key, t: now.get(key) ?? none, beforeUnits: before.get(key)?.units ?? 0, last: last.get(key) ?? null, inStock: stock.get(key) ?? null }))
    .filter((x) => by !== "profit" || !x.t.noCost)
    .sort((a, b) => (slow ? a.t[by] - b.t[by] || (a.last ?? 0) - (b.last ?? 0) : b.t[by] - a.t[by]) || a.name.localeCompare(b.name))
  const max = Math.max(1, ...[...now.values()].map((t) => t[by]))
  return { rows: list.slice(0, count), max, missingCost: by === "profit" && [...now.values()].some((t) => t.noCost > 0) }
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
export { WEEKDAYS }
export const hourText = (h: number) => { const x = ((h % 24) + 24) % 24; return `${x % 12 || 12} ${x < 12 ? "AM" : "PM"}` }

/** Orders by weekday (Monday first) and hour. A day starts at 4 AM, so a sale after midnight counts as the night before. */
export function busyTimes(r: Report, v: Vertical) {
  const ids = new Set(r.locs.filter((l) => l.v === v).map((l) => l.id))
  const grid = WEEKDAYS.map(() => Array<number>(24).fill(0))
  let n = 0
  for (const x of r.cur) if (ids.has(x.loc)) { grid[(dayOf(x.day - (x.hour < 4 ? 1 : 0)).getUTCDay() + 6) % 7][(x.hour + 20) % 24]++; n++ }
  const days = grid.map((g) => g.reduce((a, b) => a + b, 0)), top = days.indexOf(Math.max(...days))
  let at = 0, most = -1
  for (let h = 0; h < 22; h++) { const s = grid.reduce((a, g) => a + g[h] + g[h + 1] + g[h + 2], 0); if (s > most) { most = s; at = h } }
  return { grid, n, max: Math.max(1, ...grid.flat()), day: WEEKDAYS[top], dayShare: n ? days[top] / n : 0, from: at + 4, to: at + 7, hoursShare: n ? most / n : 0 }
}
