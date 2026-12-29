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
/** One customer at a nicotine machine: every try within 10 minutes of the last one. */
export type Visit = { loc: string; day: number; end: "first" | "retry" | "none"; worth: number }
export type SalesData = {
  locs: Loc[]; rows: SaleRow[]; visits: Visit[]; names: Map<string, string>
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
async function every<T>(table: string, cols: string, statuses: string[], id: string): Promise<T[] | null> {
  const out: T[] = []
  for (let page = 0; page < 200; page++) {
    const { data, error } = await supabase.from(table).select(cols).in("status", statuses).order(id).range(page * 1000, page * 1000 + 999)
    if (error && noTable(error)) return null
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < 1000) break
  }
  return out
}

// Orders where money changed hands (some were refunded later), and ones the customer never finished.
const BOUGHT = ["shipped", "paid", "refunded", "pending_refund"], UNFINISHED = ["cancelled", "expired"]
type VtmRow = { machine_id: string; status: string; bought_at: string; day: string; product_name: string | null; quantity: number; price: number; paid: number; cogs: number }
type HahaRow = { machine_id: string; sold_at: string; day: string; total: number; tax: number; items: { id: string; name: string; qty: number; paid: number; cost: number | null }[] }

export async function loadSalesData(): Promise<SalesData> {
  const [machines, settings, accounts, vtm, haha, live] = await Promise.all([
    listMachines("all"), getSettings(),
    supabase.from("ops_accounts").select("name, ops_account_machines(machine_id)"),
    every<VtmRow>("ops_vtm_orders", "machine_id, status, bought_at, day, product_name, quantity, price, paid, cogs", [...BOUGHT, ...UNFINISHED], "order_number"),
    every<HahaRow>("ops_haha_sales", "machine_id, sold_at, day, total, tax, items", ["paid"], "sale_id"),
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
    if (o.status !== "shipped" || Number(o.paid) <= 1) continue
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

  const visits: Visit[] = [], lastTry = new Map<string, { at: number; v: Visit }>()
  const tries = (vtm ?? []).filter((o) => Number(o.paid) > 1).map((o) => ({ o, at: Date.parse(o.bought_at) })).sort((a, b) => a.at - b.at)
  for (const { o, at } of tries) {
    const bought = BOUGHT.includes(o.status), last = lastTry.get(o.machine_id), worth = cents(o.paid)
    if (last && at - last.at <= 6e5) {
      last.at = at; last.v.worth = Math.max(last.v.worth, worth)
      if (bought ? last.v.end === "none" : last.v.end === "first") last.v.end = "retry"
      continue
    }
    const v: Visit = { loc: o.machine_id, day: dayNo(o.day), end: bought ? "first" : "none", worth }
    lastTry.set(o.machine_id, { at, v }); visits.push(v)
  }

  const stock: SalesData["stock"] = new Map()
  for (const m of live) {
    if (!m.machine_id) continue
    const on = new Map<string, number>()
    for (const a of m.aisles) if (a.product_name && a.current_stock > 0) { const k = vtmKey(a.product_name); on.set(k, (on.get(k) ?? 0) + a.current_stock) }
    stock.set(m.machine_id, on)
  }
  const counts = (r: { loc: string; day: number }) => r.day >= (openOf.get(r.loc) ?? Infinity) && r.day <= end
  return { locs, rows: rows.filter(counts), visits: visits.filter(counts), names, stock, end, noMini: !haha?.length }
}

// ───────────── Sums ─────────────

export type Period = "7d" | "4w" | "13w" | "month" | "last" | "all" | "custom"
/** from and to only count when the period is "custom". No locs means every location. */
export type Filters = { period: Period; from: number; to: number; type: Vertical | "both"; locs: string[] }
/** A percent change, or null when there's too little before it to compare with (under 10 orders). */
export type Change = number | null

export const paidOf = (r: SaleRow) => r.items.reduce((s, i) => s + i.paid, 0)
export const total = (rows: SaleRow[]) => rows.reduce((s, r) => s + paidOf(r), 0)
const change = (now: SaleRow[], was: SaleRow[]): Change => { const b = total(was); return was.length >= 10 && b > 0 ? total(now) / b - 1 : null }
export const matches = (l: Loc, f: Pick<Filters, "type" | "locs">) => (f.type === "both" || l.v === f.type) && (!f.locs.length || f.locs.includes(l.id))

/** "Nov 1 to 28", "Nov 20 to Dec 3", with years once a range leaves the current one. */
export function rangeText(a: number, b: number) {
  const now = dayOf(dayNo(today())).getUTCFullYear(), year = [a, b].some((n) => dayOf(n).getUTCFullYear() !== now) ? { year: "numeric" as const } : {}
  const full: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", ...year }
  return a === b ? dayText(a, full) : monthNo(a) === monthNo(b) && !year.year ? `${dayText(a)} to ${dayText(b, { day: "numeric" })}` : `${dayText(a, full)} to ${dayText(b, full)}`
}

type Span = { from: number; to: number; prev: [number, number] | null; vs: string }
/** The days a period covers, and the ones it's compared with. "This month" is today's month, so on the 1st it is still empty. */
export function spanOf(f: Pick<Filters, "period" | "from" | "to">, END: number, open: number): Span {
  const m0 = monthNo(END + 1), ms = startOf(m0), pm = startOf(m0 - 1)
  const before = (from: number, to: number, vs?: string): Span => {
    const prev: [number, number] = [from - (to - from + 1), from - 1]
    return { from, to, prev, vs: vs ?? rangeText(...prev) }
  }
  switch (f.period) {
    case "7d": return before(END - 6, END, "the 7 days before")
    case "4w": return before(END - 27, END, "the 4 weeks before")
    case "13w": return before(END - 90, END, "the 13 weeks before")
    case "month": { const prev: [number, number] = [pm, Math.max(pm, Math.min(pm + END - ms, ms - 1))]; return { from: ms, to: END, prev, vs: rangeText(...prev) } }
    case "last": return { from: pm, to: ms - 1, prev: [startOf(m0 - 2), pm - 1], vs: dayText(pm - 1, { month: "long" }) }
    case "all": return { from: open, to: END, prev: null, vs: "" }
    case "custom": return before(f.from, f.to)
  }
}

export type Bar = { from: number; to: number; tick: string; title: string; partial: boolean; mini: number; nicotine: number; opened: string[] }
export type Report = ReturnType<typeof buildReport>

export function buildReport(d: SalesData, f: Filters) {
  const locs = d.locs.filter((l) => matches(l, f)), by = new Map(locs.map((l) => [l.id, l]))
  const rows = d.rows.filter((r) => by.has(r.loc)), END = d.end
  const open = locs.length ? Math.min(...locs.map((l) => l.open)) : END
  const between = (a: number, b: number) => rows.filter((r) => r.day >= a && r.day <= b)

  const { from, to, prev, vs } = spanOf(f, END, open)
  const cur = between(from, to), was = prev ? between(...prev) : []
  const wasOpen = (rs: SaleRow[], day: number) => rs.filter((r) => by.get(r.loc)!.open <= day)
  const sameCount = prev ? locs.filter((l) => l.open <= prev[0]).length : 0

  // Bars: days, weeks or months, whichever suits the period.
  const days = to - from + 1, unit = f.period === "all" || days > 190 ? "month" as const : days > 35 ? "week" as const : "day" as const
  const bars: Bar[] = []
  const bar = (a: number, b: number, tick: string, title: string, partial = false) => bars.push({ from: a, to: b, tick, title, partial, mini: 0, nicotine: 0, opened: [] })
  if (unit === "day") for (let i = from; i <= to; i++) bar(i, i, dayText(i), dayText(i, { weekday: "long", month: "short", day: "numeric" }))
  if (unit === "week") for (let i = from; i <= to; i += 7) bar(i, Math.min(i + 6, to), dayText(i), i + 6 > to ? `${rangeText(i, to)}, a short week` : `Week of ${dayText(i)}`, i + 6 > to)
  if (unit === "month") for (let m = monthNo(from); m <= monthNo(to); m++) {
    const a = Math.max(from, startOf(m)), z = Math.min(to, startOf(m + 1) - 1), cut = z < startOf(m + 1) - 1 || (f.period === "custom" && a > startOf(m))
    bar(a, z, dayText(a, { month: "short" }), dayText(a, { month: "long", year: "numeric" }) + (cut ? `, ${rangeText(a, z)} only` : ""), cut)
  }
  const barOf = (day: number) => unit === "day" ? day - from : unit === "week" ? Math.floor((day - from) / 7) : monthNo(day) - monthNo(from)
  for (const r of cur) bars[barOf(r.day)][by.get(r.loc)!.v] += paidOf(r)
  for (const l of locs) if (l.open >= from) { const k = barOf(l.open); if (k > 0) bars[k]?.opened.push(l.name) }

  // The last 13 weeks of the period, ending on its last day, and the last 4 of them against the 4 before.
  const wk0 = to - 90, now4 = between(to - 27, to), was4 = between(to - 55, to - 28)
  const recent = rows.filter((x) => x.day >= wk0 && x.day <= to)
  const places = locs.filter((l) => l.open <= to).map((l) => {
    const weeks = Array<number>(13).fill(0)
    for (const x of recent) if (x.loc === l.id) weeks[Math.floor((x.day - wk0) / 7)] += paidOf(x)
    const at = (rs: SaleRow[]) => rs.filter((x) => x.loc === l.id), old = l.open <= to - 55
    return { l, sales: total(at(cur)), orders: at(cur).length, weeks, first: Math.max(0, Math.floor((l.open - wk0) / 7)), old, change: old ? change(at(now4), at(was4)) : null }
  }).sort((a, b) => b.sales - a.sales || b.weeks.reduce((x, y) => x + y, 0) - a.weeks.reduce((x, y) => x + y, 0))

  // Every month, newest first. The month still going is compared with the same days of the month before.
  const months = []
  for (let m = monthNo(END); locs.length && m >= monthNo(open); m--) {
    const a = startOf(m), z = Math.min(END, startOf(m + 1) - 1), partial = z < startOf(m + 1) - 1, pa = startOf(m - 1), pz = partial ? Math.min(pa + END - a, a - 1) : a - 1
    const x = between(a, z), q = between(pa, pz)
    months.push({ start: a, sales: total(x), note: partial ? `Through ${dayText(END)}, vs ${dayText(pa)} to ${dayText(pz, { day: "numeric" })}` : "", change: open <= pa ? change(x, q) : null, same: open <= pa ? change(wasOpen(x, pa), wasOpen(q, pa)) : null })
  }

  const sales = total(cur)
  return {
    locs, rows, cur, was, from, to, end: END, wk0, open, prev, vs, during: `${f.period === "month" || f.period === "custom" ? "from" : "in"} ${vs}`, unit, bars, places, months, sales, before: total(was), change: change(cur, was),
    same: prev && sameCount && sameCount < locs.length ? change(wasOpen(cur, prev[0]), wasOpen(was, prev[0])) : null,
    weeks: (to - Math.max(from, open) + 1) / 7,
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

/** What gained and lost the most sales over the last 4 weeks of the period, against the 4 before. */
export function movers(d: SalesData, r: Report, v: Vertical, count = 4) {
  // Only places open for all 8 weeks, so a new machine can't make an item look like it's rising.
  const ids = new Set(r.locs.filter((l) => l.v === v && l.open <= r.to - 55).map((l) => l.id)), m = new Map<string, { was: number; now: number }>()
  for (const x of r.rows) if (ids.has(x.loc) && x.day > r.to - 56 && x.day <= r.to) for (const i of x.items) {
    const t = m.get(i.key) ?? { was: 0, now: 0 }
    t[x.day > r.to - 28 ? "now" : "was"] += i.paid
    m.set(i.key, t)
  }
  const list = [...m].map(([key, t]) => ({ key, name: d.names.get(key) ?? key, ...t, diff: t.now - t.was })).sort((a, b) => b.diff - a.diff || a.name.localeCompare(b.name))
  return [...list.filter((x) => x.diff > 0).slice(0, count), ...list.filter((x) => x.diff < 0).slice(-count)]
}

/** Visits to the nicotine machines in the period, and week by week for the place that loses the biggest share. */
export function unfinished(d: SalesData, r: Report) {
  const rows = r.locs.filter((l) => l.v === "nicotine").map((l) => {
    const vs = d.visits.filter((x) => x.loc === l.id && x.day >= r.from && x.day <= r.to), none = vs.filter((x) => x.end === "none")
    return { l, visits: vs.length, none: none.length, retry: vs.filter((x) => x.end === "retry").length, worth: none.reduce((s, x) => s + x.worth, 0) }
  }).filter((x) => x.visits).sort((a, b) => b.none / b.visits - a.none / a.visits || b.visits - a.visits)
  const worst = rows.find((x) => x.none >= 3) ?? null
  const weeks = worst ? Array.from({ length: 13 }, (_, k) => ({ from: r.wk0 + k * 7, visits: 0, none: 0 })) : []
  if (worst) for (const x of d.visits) if (x.loc === worst.l.id && x.day >= r.wk0 && x.day <= r.to) { const w = weeks[Math.floor((x.day - r.wk0) / 7)]; w.visits++; if (x.end === "none") w.none++ }
  return { rows, worst, weeks: worst ? weeks.filter((w) => w.from + 6 >= worst.l.open) : [] }
}
