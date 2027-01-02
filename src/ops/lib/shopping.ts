// Shopping list: what to buy before the next trips, grouped by store, at the last price paid.
//   units = what the machines will be short at their next trip minus what's in storage
//           (Stock page math; before the first storage count, the whole need, flagged)
//   packs = units rounded up to the pack size (carton = 10 packs, a ZYN roll = 5 cans, "24ct" = 24)
//   store = the owner's pick, else Jordan's rule for nicotine (cigarettes and ZYN at Costco,
//           other nicotine at Regal or Cali), else the cheapest recent receipt price.
// Quantities and totals here are plain math. Generate with AI works on top of this (aiLists.ts).
import { addDays, today } from "@/ops/lib/format"
import { supabase } from "@/ops/lib/supabase"
import { loadStock, nicKind, VAPE_POOL, type StockData, type StockRow, type Vert } from "@/ops/lib/stock"
import { getSettings, loadMoney, saveChecks, type MoneyData } from "@/ops/lib/money"
import { buildPlan, readPlan } from "@/ops/lib/plan"

export type Saved = { vertical: Vert; item: string; store: string | null; buy_name: string | null; pack_units: number | null; skip: boolean; ticked_on: string | null }
export type Price = { store: string; name: string; each: number; date: string }
export type ShopLine = {
  key: string; vertical: Vert; item: string; name: string; productId: string | null
  units: number; packs: number; packUnits: number; packLabel: string; packUnknown: boolean
  store: string; price: Price | null; line: number | null; why: string; guessed: boolean
  ticked: boolean; uncounted: boolean; saved: Saved | null; options: Price[]
  /** The Stock row it comes from; missing on lines AI added. */
  row?: StockRow
}
export type ShopData = {
  lines: ShopLine[]; stores: string[]; freeAfter: number | null; friday: string | null
  missingSql: boolean; counted: boolean; shopDay: number | null; stock: StockData; prices: Price[]
  skipped: { vertical: Vert; item: string; name: string }[]
  /** Nicotine with empty slots that hasn't sold in 30 days, so it isn't on the list (Jordan, 2027-01-01: buy only what sells). */
  slow: { item: string; name: string; empty: number }[]
  /** Items ticked lately, including ones AI added ("add:" + name). */
  ticks: Set<string>
  /** Nicotine AI may add: vape flavors with empty slots and none in storage, and fast sellers storage only just covers. */
  gaps: { item: string; name: string; store: string; each: number | null; pack: string; max: number; info: Record<string, unknown> }[]
}

type Line = { name: string; qty: number; amount: number; type: string }
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || /does not exist|schema cache/i.test(e.message ?? ""))
const TICK_DAYS = 7
const STOP = new Set(["the", "and", "of", "with", "oz", "fl", "ct", "pk", "pack", "box", "carton", "mg", "a", "x", "kings", "king"])

export const normal = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9.%]+/g, " ").trim()
const tokens = (s: string) => normal(s).split(" ").filter((t) => t && !STOP.has(t) && !/^\d+(\.\d+)?(oz|ml|l)?$/.test(t))

/** How well a receipt line name matches an item name, 0..1. The first word (the brand) must match. */
export function matchScore(item: string, line: string) {
  const a = tokens(item), b = tokens(line)
  if (!a.length || !b.length) return 0
  const flat = b.join("")
  const has = (t: string) => b.some((x) => x === t || (t.length >= 4 && (x.startsWith(t.slice(0, 4)) || t.startsWith(x)))) || (t.length >= 4 && flat.includes(t.slice(0, 4)))
  if (!has(a[0])) return 0
  return a.filter(has).length / a.length
}

/** Units in one of what you buy, from the line name: "carton" = 10, "24ct"/"12pk" = 24/12, ZYN/pouch rolls = 5. */
export function packFrom(name: string, vertical: Vert) {
  return packKnown(name, vertical) ?? 1
}
/** Units per pack when the name says it, else null. */
export function packKnown(name: string, vertical: Vert): number | null {
  const n = normal(name)
  if (/carton|10ct/.test(n) || (vertical === "nicotine_tobacco" && /\b(box|bx|flbx|kng|gold|blue|crush|kings?)\b/.test(n) && !/pouch|zyn|velo|5ct/.test(n))) return 10
  const m = n.match(/(\d+)\s?(ct|pk|pack|count)\b/)
  if (m) return Number(m[1])
  if (/zyn|velo|pouch|alp|lucy/.test(n)) return 5
  if (vertical === "nicotine_tobacco" && isCig(n)) return 10
  return null
}
const packWord = (units: number, vertical: Vert, name: string) => {
  if (vertical === "nicotine_tobacco") {
    if (units === 10 && !/pouch|zyn|velo/i.test(name)) return "carton"
    if (/zyn|velo|pouch|alp|lucy/i.test(name)) return "roll"
    return units > 1 ? "box" : "each"
  }
  return units > 1 ? "case" : "each"
}
const plural = (w: string, n: number) => (n === 1 || w === "each" ? w : w === "box" ? "boxes" : w + "s")

const isCig = (name: string) => /marlboro|\bmarl|camel|american spirit|amer ?sp|amsp|newport|newpt|parliament|pall mall|pail|l&m|winston|kool/i.test(name)
const isZyn = (name: string) => /zyn/i.test(name)

/** Last unit price per store and line name, from receipts. */
function receiptPrices(receipts: { vendor: string | null; receipt_date: string; lines: Line[] | null; status: string }[]) {
  const last = new Map<string, Price>()
  for (const r of receipts) {
    if (r.status === "personal" || r.status === "error" || !r.vendor) continue
    for (const l of r.lines ?? []) {
      if (l.type !== "stock" || !(l.qty > 0) || !(l.amount > 0) || /not itemized|not readable/i.test(l.name)) continue
      const k = `${r.vendor}|${normal(l.name)}`
      const prev = last.get(k)
      if (!prev || r.receipt_date >= prev.date) last.set(k, { store: r.vendor, name: l.name, each: Math.round((l.amount / l.qty) * 100) / 100, date: r.receipt_date })
    }
  }
  return [...last.values()]
}

function pickStore(row: StockRow, options: Price[]): Price | null {
  if (!options.length) return null
  const recent = (p: Price) => p.date >= addDays(today(), -150)
  const pool = options.filter(recent).length ? options.filter(recent) : options
  if (row.vertical === "nicotine_tobacco") {
    const pref = isCig(row.name) || isZyn(row.name) ? ["Costco"] : ["Regal Wholesale", "Cali Kulture"]
    const preferred = pool.filter((p) => pref.includes(p.store))
    if (preferred.length) return [...preferred].sort((a, b) => a.each - b.each)[0]
  }
  // Cheapest per unit, comparing like with like.
  return [...pool].sort((a, b) => a.each / packFrom(a.name, row.vertical) - b.each / packFrom(b.name, row.vertical))[0]
}

export async function loadShopping(have?: MoneyData): Promise<ShopData> {
  const [stock, saved, receipts, money, settings] = await Promise.all([
    loadStock(),
    supabase.from("ops_shopping_items").select("*"),
    supabase.from("ops_money_receipts").select("vendor, receipt_date, lines, status").not("receipt_date", "is", null).order("receipt_date"),
    have ?? loadMoney().catch(() => null),
    getSettings().catch(() => null),
  ])
  const missingSql = missing(saved.error)
  if (saved.error && !missingSql) throw saved.error
  if (receipts.error) throw receipts.error
  const savedBy = new Map(((saved.data ?? []) as Saved[]).map((s) => [`${s.vertical}|${s.item}`, s]))
  const prices = receiptPrices(receipts.data ?? [])
  const counted = !!stock.lastCount
  const tickFrom = addDays(today(), -TICK_DAYS)

  const lines: ShopLine[] = []
  const skipped: ShopData["skipped"] = []
  const slow: ShopData["slow"] = []
  for (const r of stock.rows) {
    const s = savedBy.get(`${r.vertical}|${r.item}`) ?? null
    if (s?.skip) { skipped.push({ vertical: r.vertical, item: r.item, name: r.name }); continue }
    const uncounted = r.have === null
    const units = uncounted ? r.need : r.short
    if (units <= 0) continue
    // Sold none in 30 days. An item picked for the list by hand (a store or pack chosen) stays on it.
    if (r.vertical === "nicotine_tobacco" && stock.vtmUnitsReady && r.sold30 === 0 && !s) { slow.push({ item: r.item, name: r.name, empty: r.need }); continue }
    if (r.item === VAPE_POOL) { lines.push(vapeLine(r, s, prices, uncounted, units, tickFrom)); continue }
    const options = prices.filter((p) => matchScore(r.name, p.name) >= 0.6).sort((a, b) => b.date.localeCompare(a.date))
    let price: Price | null = null
    if (s?.buy_name) price = prices.find((p) => p.name === s.buy_name && (!s.store || p.store === s.store)) ?? null
    if (!price && s?.store) price = options.filter((p) => p.store === s.store).sort((a, b) => a.each - b.each)[0] ?? null
    if (!price) price = pickStore(r, options)
    const store = s?.store ?? price?.store ?? "Not sure where"
    const known = s?.pack_units ?? (r.vertical === "mini_market" ? r.caseUnits : null) ?? packKnown(price?.name ?? r.name, r.vertical) ?? packKnown(r.name, r.vertical)
    // A store pack with no size in its name (like "Doritos nacho" at $43.99) is a case of
    // unknown size: count one case and ask for the size, rather than pricing every bag as a case.
    const packUnknown = known === null && !!price && price.each >= 5
    const packUnits = known ?? 1
    const packs = packUnknown ? 1 : Math.ceil(units / packUnits)
    const word = packUnknown ? "case" : packWord(packUnits, r.vertical, price?.name ?? r.name)
    const why = uncounted
      ? `Machines need ${r.need} at the next trips. Storage not counted yet, so check the shelf first.`
      : `Machines need ${r.need}, storage has about ${r.have}.`
    lines.push({
      key: `${r.vertical}|${r.item}`, vertical: r.vertical, item: r.item, name: r.name, productId: r.productId,
      units, packs, packUnits, packUnknown, packLabel: packUnknown ? "case (size not set)" : `${plural(word, packs)}${packUnits > 1 ? ` of ${packUnits}` : ""}`,
      store, price, line: price ? Math.round(packs * price.each * 100) / 100 : null, why,
      guessed: !s?.store && !s?.buy_name, ticked: !!s?.ticked_on && s.ticked_on >= tickFrom, uncounted, saved: s, options, row: r,
    })
  }
  const order = ["Costco", "Sam's Club", "BJ's", "Georgia Wholesale", "Regal Wholesale", "Cali Kulture"]
  const rank = (x: string) => (order.indexOf(x) === -1 ? (x === "Not sure where" ? 99 : 50) : order.indexOf(x))
  const stores = [...new Set(lines.map((l) => l.store))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  lines.sort((a, b) => a.vertical.localeCompare(b.vertical) || a.name.localeCompare(b.name))

  let freeAfter: number | null = null, friday: string | null = null
  if (money) {
    const res = buildPlan(money, readPlan(money))
    freeAfter = res.weeks[0]?.freeAfter ?? null
    friday = res.weeks[0]?.friday ?? null
  }
  const shop = (settings?.checks?.shopping ?? {}) as { day?: number | null }
  return { lines, stores, freeAfter, friday, missingSql, counted, shopDay: typeof shop.day === "number" ? shop.day : null, stock, prices, skipped, slow,
    ticks: new Set([...savedBy.values()].filter((s) => s.ticked_on && s.ticked_on >= tickFrom).map((s) => s.item)), gaps: [...vapeGaps(stock, prices), ...fastSellers(stock, prices, savedBy)] }
}

const VAPE_STORES = ["Regal Wholesale", "Cali Kulture"]
/** The vape pool: a count of boxes of 5, any flavor, top sellers first, priced at the recent average box. */
function vapeLine(r: StockRow, s: Saved | null, prices: Price[], uncounted: boolean, units: number, tickFrom: string): ShopLine {
  const recent = prices.filter((p) => VAPE_STORES.includes(p.store) && nicKind(p.name) === "vape" && p.date >= addDays(today(), -150))
  const per = recent.map((p) => p.each / packFrom(p.name, "nicotine_tobacco")).filter((x) => x > 2 && x < 30).sort((a, b) => a - b)
  const store = s?.store ?? (recent.sort((a, b) => b.date.localeCompare(a.date))[0]?.store ?? "Regal Wholesale")
  const packUnits = s?.pack_units ?? 5
  const packs = Math.ceil(units / packUnits)
  const unit = per.length ? per[Math.floor(per.length / 2)] : null
  const price: Price | null = unit ? { store, name: "Vape box, recent typical price", each: Math.round(unit * packUnits * 100) / 100, date: recent[0]?.date ?? today() } : null
  const top = (r.pool ?? []).filter((x) => x.sold30 > 0).slice(0, 4).map((x) => x.name)
  const why = (uncounted ? `Machines have ${r.need} empty vape slots. Storage not counted yet, so check the shelf first.` : `Machines have ${r.need} empty vape slots, storage has about ${r.have}.`)
    + (top.length ? ` Any flavor works. Top sellers lately: ${top.join(", ")}.` : " Any flavor works.")
  return {
    key: `${r.vertical}|${r.item}`, vertical: r.vertical, item: r.item, name: r.name, productId: null,
    units, packs, packUnits, packUnknown: false, packLabel: `${plural("box", packs)} of ${packUnits}`,
    store, price, line: price ? Math.round(packs * price.each * 100) / 100 : null, why,
    guessed: !s?.store, ticked: !!s?.ticked_on && s.ticked_on >= tickFrom, uncounted, saved: s, options: [], row: r,
  }
}

/** Covered for the next trip, so not on the list, but with under two weeks of sales left after it. */
function fastSellers(stock: StockData, prices: Price[], saved: Map<string, Saved>): ShopData["gaps"] {
  return stock.rows.filter((r) => r.vertical === "nicotine_tobacco" && r.item !== VAPE_POOL && r.have !== null && r.short === 0 && r.sold30 >= 4
    && r.have - r.need < r.sold30 / 2 && !saved.get(`${r.vertical}|${r.item}`)?.skip).map((r) => {
    const s = saved.get(`${r.vertical}|${r.item}`)
    const options = prices.filter((p) => matchScore(r.name, p.name) >= 0.6)
    const price = (s?.buy_name && prices.find((p) => p.name === s.buy_name && (!s.store || p.store === s.store))) || pickStore(r, s?.store ? options.filter((p) => p.store === s.store) : options)
    const units = s?.pack_units ?? packKnown(price?.name ?? r.name, r.vertical) ?? packKnown(r.name, r.vertical) ?? 1
    return { item: r.item, name: r.name, store: s?.store ?? price?.store ?? "Not sure where", each: price?.each ?? null, pack: `${packWord(units, r.vertical, price?.name ?? r.name)}${units > 1 ? ` of ${units}` : ""}`, max: 2,
      info: { in_storage: r.have, machines_need_next_trip: r.need, sold_7_days: r.sold7, sold_30_days: r.sold30 } }
  })
}

function vapeGaps(stock: StockData, prices: Price[]): ShopData["gaps"] {
  const pool = stock.rows.find((r) => r.item === VAPE_POOL)
  const per = prices.filter((p) => VAPE_STORES.includes(p.store) && nicKind(p.name) === "vape")
  return (pool?.pool ?? []).filter((x) => x.empty > 0 && x.left === 0).map((x) => {
    const known = per.filter((p) => matchScore(x.name, p.name) >= 0.99).sort((a, b) => b.date.localeCompare(a.date))[0]
    const units = known ? packKnown(known.name, "nicotine_tobacco") ?? 5 : 5
    return { item: x.name, name: x.name, store: known?.store ?? "Regal Wholesale", each: known?.each ?? null, pack: `box of ${units}`, max: Math.max(1, Math.ceil(x.empty / units)), info: { empty_slots: x.empty, sold_30_days: x.sold30 } }
  })
}

export async function saveShopItem(v: Vert, item: string, patch: Partial<Omit<Saved, "vertical" | "item">>) {
  const { error } = await supabase.from("ops_shopping_items").upsert({ vertical: v, item, ...patch, updated_at: new Date().toISOString() }, { onConflict: "vertical,item" })
  if (error) throw error
}

export async function setTicks(rows: { vertical: Vert; item: string }[], on: boolean) {
  if (!rows.length) return
  const { error } = await supabase.from("ops_shopping_items").upsert(
    rows.map((r) => ({ vertical: r.vertical, item: r.item, ticked_on: on ? today() : null, updated_at: new Date().toISOString() })),
    { onConflict: "vertical,item" })
  if (error) throw error
}

export async function saveShopDay(day: number | null) {
  const s = await getSettings()
  await saveChecks({ ...s.checks, shopping: { ...((s.checks.shopping as object) ?? {}), day } })
}

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
/** The next shop day on or after today. */
export function nextShopDay(day: number | null) {
  if (day === null) return null
  const t = today()
  const dow = new Date(t + "T12:00").getDay()
  return addDays(t, (day - dow + 7) % 7)
}
