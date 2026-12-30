// Stock page: what's in the storage unit, what the next trips need, what's dating out, and what
// costs more than it used to. Storage is an estimate:
//   in storage = last shelf count + bought since − loaded into machines since.
// Trips don't record quantities. Mini markets: loaded is estimated from HaHa (sales rate up to each
// machine's last restock). Nicotine: VTM shows each aisle's stock, so money-sync logs what was really
// loaded, and what was taken out unsold and came back (machineLoads.ts).
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { fetchParSales, listMachines, listParOverrides, type Machine, type ParMachine } from "@/ops/lib/api"
import { rowsFor } from "@/ops/lib/parCalc"
import { listVtm, vtmName, type VtmMachine } from "@/ops/lib/vtm"
import { supabase } from "@/ops/lib/supabase"
import { getSettings, saveChecks } from "@/ops/lib/money"
import { nicKind, VAPE_POOL, type NicKind } from "@/ops/lib/nicotine"
import { allRows, dayOf, FIRST_AT, listLoads, machineMoves, productKey, setAside, takenOut, type Since, type TakenOut } from "@/ops/lib/machineLoads"

export type Vert = "mini_market" | "nicotine_tobacco"
export type PullReason = "expired" | "damaged" | "stopped" | "other"
export type Move = { id: string; vertical: Vert; item: string; name: string; kind: "count" | "bought" | "pulled"; qty: number; on_date: string; created_at: string
  reason?: PullReason | null; note?: string | null }
type Prod = { id: string; name: string; category: string | null; shelf_life_days: number | null; case_units: number | null }
type Batch = { id: string; qty: number; expires_on: string | null; purchased_on: string | null; location: string; machine_id: string | null; product_id: string | null }
type Line = { name: string; qty: number; amount: number; type: string }

export type StockStatus = "short" | "thin" | "ok" | "uncounted" | "idle"
/** One flavor inside the vape pool: what was counted, what sold in 30 days, and empty slots now. */
export type PoolSku = { name: string; counted: number | null; sold30: number; empty: number
  /** Estimated units of this flavor in storage. Null when only the whole pool was counted. */
  left: number | null
  /** Pulled from machines for not selling, or zero nicotine: in storage, but not stock for the slots. */
  aside: boolean }

export { nicKind, VAPE_POOL, type NicKind }
export type StockRow = {
  vertical: Vert; item: string; name: string; productId: string | null; caseUnits: number | null
  count: Move | null; bought: number; loaded: number; back: number; pulled: number; have: number | null; need: number
  status: StockStatus; short: number; trips: number | null; lastBought: string | null; soonest: string | null
  sold7: number; sold30: number
  /** Only on the vape pool row: the flavors in it. */
  pool?: PoolSku[]
  /** Dated batches of this product in storage (from Log stock), soonest expiry first. */
  batches?: { id: string; qty: number; units: number; expires_on: string | null; purchased_on: string | null }[]
}
/** Items Jordan no longer sells: hidden from Stock, Buy before next run and the shopping list. */
export type Stopped = { vertical: Vert; item: string; name: string; on: string }
export type Dating = { id: string; name: string; qty: number; where: string; expires_on: string; days: number
  /** The storage row this batch belongs to (mini markets), so it can be pulled from the card. */
  item: string | null; units: number }
export type CostChange = { name: string; vendor: string; from: number; to: number; fromDate: string; toDate: string; pct: number }
export type StockData = {
  rows: StockRow[]; dating: Dating[]; costs: CostChange[]; lastCount: string | null; stopped: Stopped[]
  /** Stock taken out of storage (expired, damaged, stopped selling), newest first. */
  pulled: Move[]
  /** Unsold units taken out of nicotine machines, newest first. */
  takenOut: (TakenOut & { machine: string })[]
  /** False until the machine load tracking SQL is run and its first sync is done. */
  loadsReady: boolean
  /** VTM products sold in the last 90 days that no longer have a row, so they can still be counted. */
  pastNic: string[]
  missingSql: boolean; vtmUnitsReady: boolean; machines: Machine[]
}

const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "42703" || /does not exist|schema cache/i.test(e.message ?? ""))
/** Snacks: 14 days. Short shelf life (fresh food, pastries): 7 days. */
export const datingWindow = (shelf: number | null) => (shelf && shelf <= 21 ? 7 : 14)

// haha-par is slow and Home asks for it too: share one answer for two minutes.
let parCache: { key: string; at: number; p: Promise<Record<string, ParMachine>> } | null = null
export function parFor(ids: string[]) {
  const key = ids.join(",")
  if (!parCache || parCache.key !== key || Date.now() - parCache.at > 120_000) {
    parCache = { key, at: Date.now(), p: fetchParSales(ids).then((r) => r.machines) }
    parCache.p.catch(() => { parCache = null })
  }
  return parCache.p
}

/** `only: "nicotine"` skips the slow mini market sales read. */
export async function loadStock(only?: "nicotine"): Promise<StockData> {
  const t = today()
  const machines = await listMachines("all")
  const minis = only ? [] : machines.filter((m) => m.kind === "mini_market" && !m.soon && m.haha_market_id)
  const [par, ov, vtm, prods, moves, batches, receipts, settings, loads] = await Promise.all([
    minis.length ? parFor(minis.map((m) => m.id)).catch(() => ({} as Record<string, ParMachine>)) : Promise.resolve({} as Record<string, ParMachine>),
    listParOverrides(),
    listVtm().catch(() => [] as VtmMachine[]),
    supabase.from("ops_products").select("id, name, category, shelf_life_days, case_units"),
    supabase.from("ops_storage_moves").select("*").order("on_date").order("created_at"),
    supabase.from("ops_stock_items").select("id, qty, expires_on, purchased_on, location, machine_id, product_id").is("removed_at", null),
    supabase.from("ops_money_receipts").select("vendor, receipt_date, lines, status").not("receipt_date", "is", null).order("receipt_date"),
    getSettings().catch(() => null),
    listLoads(),
  ])
  let missingSql = missing(moves.error) || missing(prods.error)
  let products = (prods.data ?? []) as Prod[]
  if (prods.error) {
    if (!missing(prods.error)) throw prods.error
    const p2 = await supabase.from("ops_products").select("id, name, category, shelf_life_days")
    if (p2.error) throw p2.error
    products = (p2.data ?? []).map((p) => ({ ...p, case_units: null })) as Prod[]
  }
  if (moves.error && !missing(moves.error)) throw moves.error
  if (batches.error) throw batches.error
  let allMoves = (moves.data ?? []) as Move[]
  const stock = (batches.data ?? []) as Batch[]
  const prodById = new Map(products.map((p) => [p.id, p]))
  // HaHa has some products twice under slightly different names (one per machine layout).
  // Count them as one item in storage, under the first id.
  const canon = sameProduct(products)
  allMoves = allMoves.map((m) => (m.vertical === "mini_market" ? { ...m, item: canon(m.item) } : m))

  // Latest count per item, and manual purchases after it.
  const key = (v: Vert, item: string) => `${v}|${item}`
  const counts = new Map<string, Move>()
  for (const m of allMoves) if (m.kind === "count") counts.set(key(m.vertical, m.item), m)
  const after = (c: Since, day: string, created?: string) => !c || day > c.on_date || (day === c.on_date && !!created && created > c.created_at)
  const pulledSince = (c: Since, pred: (m: Move) => boolean) =>
    allMoves.filter((m) => m.kind === "pulled" && pred(m) && after(c, m.on_date, m.created_at)).reduce((a, m) => a + m.qty, 0)

  // Mini markets: need per product across machines (refill to par at the next trip) and the
  // estimated units loaded since the count (sales rate up to each machine's last restock).
  const mini = new Map<string, { name: string; need: number; rates: { rate: number; last: string }[] }>()
  for (const m of minis) {
    const d = par[m.id]
    if (!d) continue
    const { rows } = rowsFor(m, d, ov, "next")
    for (const r of rows) {
      if (!r.product_id || r.par <= 0) continue
      const id = canon(r.product_id)
      const e = mini.get(id) ?? { name: prodById.get(id)?.name ?? r.name, need: 0, rates: [] }
      e.need += Math.max(0, r.par - r.left)
      e.rates.push({ rate: r.rate, last: d.last_restock })
      mini.set(id, e)
    }
  }
  // Products bought or counted but not in any layout still get a row.
  for (const m of allMoves) if (m.vertical === "mini_market" && !mini.has(m.item)) mini.set(m.item, { name: m.name, need: 0, rates: [] })

  const rows: StockRow[] = []
  for (const [pid, e] of mini) {
    const p = prodById.get(pid)
    const c = counts.get(key("mini_market", pid)) ?? null
    const cu = p?.case_units ?? 1
    const mine = stock.filter((s) => s.product_id && canon(s.product_id) === pid && s.location === "storage")
    // A merged product's batches use their own case size (e.g. "Lay's 64ct" under "Lays Classic").
    const units = (b: Batch) => b.qty * (prodById.get(b.product_id!)?.case_units ?? cu)
    const bought = mine.filter((s) => s.purchased_on && after(c, s.purchased_on)).reduce((a, s) => a + units(s), 0)
      + allMoves.filter((m) => m.vertical === "mini_market" && m.item === pid && m.kind === "bought" && after(c, m.on_date, m.created_at)).reduce((a, m) => a + m.qty, 0)
    const loaded = c ? Math.round(e.rates.reduce((a, r) => a + r.rate * Math.max(0, daysBetween(c.on_date, r.last)), 0)) : 0
    rows.push({ ...build("mini_market", pid, p?.name ?? e.name, pid, p?.case_units ?? null, c, bought, loaded, 0, pulledSince(c, (m) => m.vertical === "mini_market" && m.item === pid), Math.round(e.need),
      mine.map((s) => s.purchased_on).filter(Boolean).sort().pop() ?? null,
      mine.map((s) => s.expires_on).filter(Boolean).sort()[0] ?? null),
      sold7: Math.round(e.rates.reduce((a, r) => a + r.rate, 0) * 7), sold30: Math.round(e.rates.reduce((a, r) => a + r.rate, 0) * 30),
      batches: mine.map((s) => ({ id: s.id, qty: s.qty, units: units(s), expires_on: s.expires_on, purchased_on: s.purchased_on })).sort((a, b) => (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999")) })
  }

  // Nicotine: real gaps per product from VTM aisles; loaded and taken out from the hourly stock log.
  const nic = new Map<string, number>()
  const spelled = new Map<string, string>() // one name per product, however each machine spells it
  for (const m of vtm) for (const a of m.aisles) if (a.product_name) {
    const n = spelled.get(productKey(a.product_name)) ?? a.product_name
    spelled.set(productKey(n), n)
    nic.set(n, (nic.get(n) ?? 0) + Math.max(0, a.max_stock - a.current_stock))
  }
  const inMachines = new Set([...nic.keys()].map(productKey))
  const known = new Set(inMachines)
  const addNic = (name: string) => { if (name !== VAPE_POOL && !known.has(productKey(name))) { known.add(productKey(name)); nic.set(name, 0) } }
  for (const m of allMoves) if (m.vertical === "nicotine_tobacco") addNic(m.item)
  for (const r of loads.rows) if (r.net < 0) addNic(r.product_name)
  const nicCounted = [...counts.values()].filter((c) => c.vertical === "nicotine_tobacco")
  const since = nicCounted.map((c) => c.on_date).sort()[0]
  const from90 = addDays(t, -90), from30 = addDays(t, -30), from7 = addDays(t, -7)
  const from = since && since < from90 ? since : from90
  let vtmUnitsReady = true
  let sold: { machine_no: string; product_name: string; day: string; units: number }[] = []
  const u = await allRows<(typeof sold)[number]>((a, b) => supabase.from("ops_vtm_units_daily").select("machine_no, product_name, day, units").gt("day", from).order("day").order("machine_no").order("product_name").range(a, b))
  if (u.error) { if (!missing(u.error)) throw u.error; vtmUnitsReady = false } else sold = u.data
  const soldSince = (name: string, day: string) => sold.filter((s) => s.day > day && productKey(s.product_name) === productKey(name)).reduce((a, s) => a + s.units, 0)
  const nicMoves = allMoves.filter((m) => m.vertical === "nicotine_tobacco")
  const sameItem = (name: string) => (m: Move) => productKey(m.item) === productKey(name)
  const lastBuy = (pred: (m: Move) => boolean) => nicMoves.filter((m) => m.kind === "bought" && pred(m)).map((m) => m.on_date).pop() ?? null
  const boughtSince = (c: Since, pred: (m: Move) => boolean) => nicMoves.filter((m) => m.kind === "bought" && pred(m) && (!c || after(c, m.on_date, m.created_at))).reduce((a, m) => a + m.qty, 0)
  const pulledNic = (c: Since, pred: (m: Move) => boolean) => pulledSince(c, (m) => m.vertical === "nicotine_tobacco" && pred(m))
  /** Something never counted that came back out of a machine: storage had none until then. */
  const zeroCount = (name: string): Move | null => {
    const r = loads.rows.find((x) => x.net < 0 && x.product_key === productKey(name))
    const at = r && new Date(Date.parse(r.prev_at === FIRST_AT ? r.at : r.prev_at) - 1000).toISOString()
    return at ? { id: "zero", vertical: "nicotine_tobacco", item: name, name, kind: "count", qty: 0, on_date: dayOf(at), created_at: at } : null
  }
  for (const [name, need] of nic) {
    if (nicKind(name) === "vape") continue
    const c = nicMoves.filter((m) => m.kind === "count" && sameItem(name)(m)).pop() ?? zeroCount(name)
    const { loaded, back } = machineMoves(name, c, sold, loads)
    rows.push({ ...build("nicotine_tobacco", name, name, null, null, c, boughtSince(c, sameItem(name)), loaded, back, pulledNic(c, sameItem(name)), need, lastBuy(sameItem(name)), null),
      sold7: soldSince(name, from7), sold30: soldSince(name, from30) })
  }
  // Vapes: one pool, any flavor fills a slot. Each flavor is counted and tracked on its own and they add up.
  // If the newest count was one number for the whole pool, everything is measured from that instead.
  const isVape = (m: Move) => nicKind(m.item) === "vape"
  const vapeCounts = nicMoves.filter((m) => m.kind === "count" && isVape(m))
  const poolCount = vapeCounts.filter((m) => m.item === VAPE_POOL).pop() ?? null
  const flavorCount = vapeCounts.filter((m) => m.item !== VAPE_POOL && after(poolCount, m.on_date, m.created_at)).pop() ?? null
  const byFlavor = !!flavorCount || !poolCount
  const vapeNames = [...nic.keys()].filter((n) => nicKind(n) === "vape")
  for (const s2 of sold) if (s2.day > from30 && nicKind(s2.product_name) === "vape" && !known.has(productKey(s2.product_name))) { known.add(productKey(s2.product_name)); vapeNames.push(s2.product_name) }
  if (vapeNames.length || vapeCounts.length) {
    let bought = 0, loaded = 0, back = 0, pulledN = 0, have = 0
    const pool: PoolSku[] = vapeNames.map((n) => {
      const own = nicMoves.filter((m) => m.kind === "count" && sameItem(n)(m)).pop() ?? null
      const c = byFlavor ? own ?? zeroCount(n) ?? flavorCount : null
      const base = own && byFlavor ? own.qty : 0
      const mv = machineMoves(n, byFlavor ? c : poolCount, sold, loads)
      const b = boughtSince(byFlavor ? c : poolCount, sameItem(n)), out = pulledNic(byFlavor ? c : poolCount, sameItem(n))
      const aside = setAside(n, inMachines, loads)
      const left = byFlavor && c ? Math.max(0, base + b + mv.back - mv.loaded - out) : null
      if (!aside) { bought += b; loaded += mv.loaded; back += mv.back; pulledN += out; have += left ?? 0 }
      return { name: n, counted: own?.qty ?? null, empty: nic.get(n) ?? 0, sold30: soldSince(n, from30), left, aside }
    }).sort((x, y) => Number(x.aside) - Number(y.aside) || y.sold30 - x.sold30 || (y.left ?? 0) - (x.left ?? 0) || x.name.localeCompare(y.name))
    const isPool = (m: Move) => m.item === VAPE_POOL
    const pc = byFlavor ? flavorCount : poolCount
    bought += boughtSince(pc, isPool); pulledN += pulledNic(pc, isPool)
    const count = pc && { ...pc, id: "pool", item: VAPE_POOL, name: "Vapes", qty: byFlavor ? pool.reduce((a, x) => a + (x.aside ? 0 : x.counted ?? 0), 0) : pc.qty }
    const row = build("nicotine_tobacco", VAPE_POOL, "Vapes (any flavor)", null, null, count, bought, loaded, back, pulledN, vapeNames.reduce((a, n) => a + (nic.get(n) ?? 0), 0), lastBuy(isVape), null,
      byFlavor && count ? have + boughtSince(pc, isPool) - pulledNic(pc, isPool) : undefined)
    rows.push({ ...row, pool, sold7: vapeNames.reduce((a, n) => a + soldSince(n, from7), 0), sold30: pool.reduce((a, x) => a + x.sold30, 0) })
  }
  const pastNic = [...new Set(sold.map((s) => s.product_name))].filter((n) => !known.has(productKey(n))).sort()
  if (missingSql) vtmUnitsReady = false
  const stopped = stoppedList(settings?.checks)
  const isStopped = new Set(stopped.map((x) => x.vertical + "|" + x.item))
  for (let i = rows.length - 1; i >= 0; i--) if (isStopped.has(rows[i].vertical + "|" + rows[i].item)) rows.splice(i, 1)
  rows.sort((a, b) => RANK[a.status] - RANK[b.status] || b.short - a.short || a.name.localeCompare(b.name))

  // Dating out: dated batches in storage or machines, inside their window.
  const dating: Dating[] = []
  for (const s of stock) {
    if (!s.expires_on) continue
    const p = s.product_id ? prodById.get(s.product_id) : null
    const days = daysBetween(t, s.expires_on)
    if (days > datingWindow(p?.shelf_life_days ?? null)) continue
    const where = s.location === "machine" ? machines.find((m) => m.id === s.machine_id)?.name ?? "machine" : "storage"
    const item = s.location === "storage" && s.product_id ? canon(s.product_id) : null
    dating.push({ id: s.id, name: p?.name ?? "Item", qty: s.qty, where, expires_on: s.expires_on, days, item, units: s.qty * (p?.case_units ?? 1) })
  }
  dating.sort((a, b) => a.expires_on.localeCompare(b.expires_on))

  const lastCount = allMoves.filter((m) => m.kind === "count").map((m) => m.on_date).sort().pop() ?? null
  if (!allMoves.length && moves.error) missingSql = true
  const pulled = allMoves.filter((m) => m.kind === "pulled").reverse()
  return { rows, dating, costs: costChanges(receipts.data ?? []), lastCount, stopped, pulled, takenOut: takenOut(loads).map((x) => ({ ...x, machine: vtmName(vtm.find((m) => m.machine_no === x.machine_no)?.name ?? "machine") })), loadsReady: loads.ready, pastNic, missingSql, vtmUnitsReady, machines }
}

const RANK: Record<StockStatus, number> = { short: 0, thin: 1, uncounted: 2, ok: 3, idle: 4 }

function build(vertical: Vert, item: string, name: string, productId: string | null, caseUnits: number | null, count: Move | null,
  bought: number, loaded: number, back: number, pulled: number, need: number, lastBought: string | null, soonest: string | null, total?: number): StockRow {
  const have = count ? Math.max(0, total ?? count.qty + bought + back - loaded - pulled) : null
  let status: StockStatus, short = 0, trips: number | null = null
  if (have === null) status = need > 0 ? "uncounted" : "idle"
  else if (need <= 0) { status = have > 0 ? "ok" : "idle" }
  else {
    trips = Math.floor(have / need)
    short = Math.max(0, need - have)
    status = have < need ? "short" : have < need * 2 ? "thin" : "ok"
  }
  return { vertical, item, name, productId, caseUnits, count, bought, loaded, back, pulled, have, need, status, short, trips, lastBought, soonest, sold7: 0, sold30: 0 }
}

/** Unit cost per receipt line name, first purchase vs latest. Only names bought at least twice. */
function costChanges(receipts: { vendor: string | null; receipt_date: string; lines: Line[] | null; status: string }[]): CostChange[] {
  const seen = new Map<string, { name: string; vendor: string; first: [number, string]; last: [number, string] }>()
  for (const r of receipts) {
    if (r.status === "personal" || r.status === "error") continue
    for (const l of r.lines ?? []) {
      if (l.type !== "stock" || !(l.qty > 0) || !(l.amount > 0) || /not itemized|not readable/i.test(l.name)) continue
      const unit = Math.round((l.amount / l.qty) * 100) / 100
      const k = `${(r.vendor ?? "").toLowerCase()}|${l.name.toLowerCase().replace(/\s+/g, " ").trim()}`
      const e = seen.get(k)
      if (!e) seen.set(k, { name: l.name, vendor: r.vendor ?? "", first: [unit, r.receipt_date], last: [unit, r.receipt_date] })
      else e.last = [unit, r.receipt_date]
    }
  }
  return [...seen.values()]
    .filter((e) => e.last[1] > e.first[1] && Math.abs(e.last[0] - e.first[0]) >= 0.05)
    .map((e) => ({ name: e.name, vendor: e.vendor, from: e.first[0], to: e.last[0], fromDate: e.first[1], toDate: e.last[1], pct: (e.last[0] - e.first[0]) / e.first[0] }))
    .sort((a, b) => b.pct - a.pct)
}

export async function saveMoves(rows: { vertical: Vert; item: string; name: string; kind: "count" | "bought" | "pulled"; qty: number; on_date: string; reason?: PullReason; note?: string | null }[]) {
  if (!rows.length) return
  const { error } = await supabase.from("ops_storage_moves").insert(rows)
  if (error) throw error
}

const stoppedList = (checks: Record<string, unknown> | undefined) => (Array.isArray(checks?.stock_stopped) ? (checks!.stock_stopped as Stopped[]) : [])

/**
 * Takes units out of storage (expired, damaged, stopped selling): saves a "pulled" move so it's
 * tracked on its own, and marks any dated batches picked as pulled so they leave Dating out.
 * Before the pulled SQL is run, it falls back to a new count of what's left.
 */
export async function removeFromStorage(r: StockRow, qty: number, reason: PullReason, batchIds: string[], note?: string | null): Promise<"pulled" | "count"> {
  if (batchIds.length) {
    const { error } = await supabase.from("ops_stock_items").update({ removed_at: new Date().toISOString() }).in("id", batchIds)
    if (error) throw error
  }
  if (qty <= 0) return "pulled"
  const { error } = await supabase.from("ops_storage_moves").insert({ vertical: r.vertical, item: r.item, name: r.name, kind: "pulled", qty, reason, note: note?.trim() || null, on_date: today() })
  if (!error) return "pulled"
  if (error.code !== "23514" && !missing(error)) throw error
  await saveMoves([{ vertical: r.vertical, item: r.item, name: r.name, kind: "count", qty: Math.max(0, (r.have ?? 0) - qty), on_date: today() }])
  return "count"
}

/** Stops stocking an item: what's left is pulled as "stopped" and it's hidden until brought back. */
export async function stopStocking(r: StockRow, batchIds: string[]) {
  await removeFromStorage(r, r.have ?? 0, "stopped", batchIds)
  const s = await getSettings()
  const list = stoppedList(s.checks).filter((x) => !(x.vertical === r.vertical && x.item === r.item))
  await saveChecks({ ...s.checks, stock_stopped: [...list, { vertical: r.vertical, item: r.item, name: r.name, on: today() }] })
}

export async function restartStocking(x: Stopped) {
  const s = await getSettings()
  await saveChecks({ ...s.checks, stock_stopped: stoppedList(s.checks).filter((y) => !(y.vertical === x.vertical && y.item === x.item)) })
}

export async function setCaseUnits(productId: string, n: number | null) {
  const { error } = await supabase.from("ops_products").update({ case_units: n }).eq("id", productId)
  if (error) throw error
}

/** Short version for Home and Notifications. */
export function stockSummary(d: StockData) {
  const buy = d.rows.filter((r) => r.status === "short")
  const countAge = d.lastCount ? daysBetween(d.lastCount, today()) : null
  return { buy, dating: d.dating, countAge, stale: countAge === null || countAge > 30, nextWeek: addDays(today(), 7) }
}

/** Product names that are the same thing in storage. Each group counts under its first name. */
const SAME = [
  ["Doritos Nacho Cheese 1.75 oz", "Doritos Nacho Cheese 1.75oz", "Doritos nacho"],
  ["Cheetos Flaming Hot Crunchy", "CheetosFlamin Hot"],
  ["Lays Classic 1.5oz", "Lays Original Chips", "Lay's 64ct"],
  ["Cheez-It Original Baked Snack Crackers", "CHEEZIT ORIGINAL"],
  ["Gatorade lemon lime 20oz", "Gatorade Thirst Quencher Lemon Lime 20oz"],
  ["Hershey's Milk Chocolate bar full size", "Hersheys Milk Chocolate"],
  ["Redbull white peach", "Japanese Redbull White Peach", "Red Bull peach"],
  ["Big Texas Cinnamon roll", "Big Texas Cinnamon Roll 4 oz"],
  ["Starbucks Frappuccino, Mocha, 13.7oz", "Starbucks mocha frappuccino"],
  ["Starbucks Frappuccino Vanilla 13.7oz", "Starbucks vanilla frappuccino"],
  ["Twix 1.79 oz", "Twix"],
  ["Sprite 16.9 oz", "Sprite 0.5L"],
  ["Coke Zero bottle 16.9", "Coke Zero Sugar"],
  ["Chomps Beef Stick 1.15oz", "Chomps sticks"],
  ["TRAIL MIX", "Kirkland trail mix"],
]
export function sameProduct(products: { id: string; name: string }[]) {
  const byName = new Map(products.map((p) => [p.name.toLowerCase(), p.id]))
  const to = new Map<string, string>()
  for (const g of SAME) {
    const ids = g.map((n) => byName.get(n.toLowerCase())).filter((x): x is string => !!x)
    for (const id of ids.slice(1)) to.set(id, ids[0])
  }
  return (id: string) => to.get(id) ?? id
}
