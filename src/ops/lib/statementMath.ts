// The sums behind a venue's commission statement. No database calls, so it can be tested on its own.
// Money is added up in cents, and each machine is worked out by itself, the way the contracts read.

export type Deal = { commission: "none" | "pct_net_sales" | "pct_profit" | "pct_profit_min"; pct: number; monthly_min: number }
export type Order = {
  order_number: string; machine_id: string; bought_at: string; day: string; product_name: string | null
  quantity: number; price: number; paid: number; cogs: number; status: string
}
export type Sale = { n: string; machine_id: string; at: string; day: string; product: string; qty: number; price: number; tax: number; paid: number; cost: number; fee: number }
export type MachineInput = { machine_id: string; label: string; model: string; address: string; liveFrom: string; deal: Deal; processing_pct: number; per_order_fee: number }
export type MachineCalc = MachineInput & {
  from: string; days: number; monthDays: number
  items: number; gross: number; tax: number; net: number; cogs: number; fees: number; profit: number
  /** The percent share on its own, the prorated minimum, and what's due: the greater of them where there's a minimum. */
  share: number; minimum: number; due: number
}
export type Correction = { statement_id: string; label: string; amount: number }
export type SectionId = "calc" | "cats" | "weeks" | "pay" | "trend" | "past" | "visits" | "message" | "notes" | "list"
export type Snapshot = {
  v: 1; venue: string; number: string; pay_to: string; period_start: string; period_end: string; tax_rate: number
  machines: MachineCalc[]
  cats: { label: string; items: number; net: number; byMachine: number[]; commission: number | null }[]
  weeks: { from: string; to: string; net: number }[]
  sales: Sale[]; corrections: Correction[]; commission: number; due: number
  tests: number; refunds: number; missingCost: number
  trend: { label: string; items: number; net: number; commission: number } | null
  past: { label: string; check: string | null; amount: number }[]
  visits: string[]
  sections: SectionId[]
}

const c = (v: number) => Math.round((v + Number.EPSILON) * 100)
const d = (cents: number) => cents / 100
export const r2 = (v: number) => d(c(v))
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0)
/** Percent of an amount in cents, half a cent up. Trims float noise first, so 0.125 x $x rounds the way a calculator does. */
const part = (cents: number, pct: number) => Math.round(Number((cents * pct).toFixed(6)))

const shift = (iso: string, k: number) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10) }
const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 864e5)
export const monthDaysOf = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate()
export const endOfMonth = (iso: string) => `${iso.slice(0, 7)}-${String(monthDaysOf(iso)).padStart(2, "0")}`

export const isRefund = (o: Pick<Order, "status">) => /refund/i.test(o.status)
const isSale = (o: Order) => o.status === "shipped"
/** Installation test vends are a cent; nothing real costs a dollar or less. */
const isTest = (o: Order) => o.paid <= 1

export function category(product: string): string {
  if (/\b(zyn|lucy|alp|velo|rogue|on!)/i.test(product)) return "Nicotine pouches"
  if (/american spirit|camel|marlboro|newport|parliament|lucky strike|winston|pall mall|kool/i.test(product)) return "Cigarettes"
  return "Vapes"
}
const CAT_ORDER = ["Cigarettes", "Vapes", "Nicotine pouches"]

/** One machine for one calendar month, or for an open month so far. The minimum is always for the whole month, from the day it opened. */
export function calcMachine(m: MachineInput, month: string, sales: Sale[]): MachineCalc {
  const start = m.liveFrom > month ? m.liveFrom : month
  const monthDays = monthDaysOf(month)
  const days = dayNo(endOfMonth(month)) - dayNo(start) + 1
  const mine = sales.filter((s) => s.machine_id === m.machine_id)
  const gross = sum(mine, (s) => c(s.paid)), tax = sum(mine, (s) => c(s.tax)), cogs = sum(mine, (s) => c(s.cost))
  const fees = Math.round(Number((gross * m.processing_pct + mine.length * m.per_order_fee * 100).toFixed(6)))
  const net = gross - tax, profit = net - cogs - fees
  const kind = m.deal.commission
  const share = kind === "none" ? 0 : kind === "pct_net_sales" ? part(net, m.deal.pct) : Math.max(0, part(profit, m.deal.pct))
  const minimum = kind === "pct_profit_min" ? Math.round((c(m.deal.monthly_min) * days) / monthDays) : 0
  return {
    ...m, from: start, days, monthDays, items: sum(mine, (s) => s.qty), gross: d(gross), tax: d(tax), net: d(net), cogs: d(cogs), fees: d(fees), profit: d(profit),
    share: d(share), minimum: d(minimum), due: d(Math.max(share, minimum)),
  }
}

/** The month's sales, with card fees rounded so the column adds up to each machine's total to the cent. */
export function salesFor(machines: MachineInput[], orders: Order[], from: string, to: string) {
  const inMonth = orders.filter((o) => o.day >= from && o.day <= to)
  const sales: Sale[] = []
  let tests = 0, refunds = 0, missingCost = 0
  for (const m of machines) {
    const mine = inMonth.filter((o) => o.machine_id === m.machine_id).sort((a, b) => a.bought_at.localeCompare(b.bought_at) || a.order_number.localeCompare(b.order_number))
    let raw = 0, given = 0
    for (const o of mine) {
      if (isRefund(o)) { if (!isTest(o)) refunds += c(o.paid); continue }
      if (!isSale(o)) continue
      if (isTest(o) || o.day < m.liveFrom) { tests++; continue }
      const paid = c(o.paid), before = Math.min(paid, c(o.price) * o.quantity)
      raw += paid * m.processing_pct + m.per_order_fee * 100
      const fee = Math.round(Number(raw.toFixed(6))) - given
      given += fee
      if (o.cogs <= 0) missingCost++
      sales.push({ n: o.order_number, machine_id: m.machine_id, at: o.bought_at, day: o.day, product: o.product_name ?? "Unnamed product", qty: o.quantity, price: d(before), tax: d(paid - before), paid: d(paid), cost: r2(o.cogs), fee: d(fee) })
    }
  }
  return { sales, tests, refunds: d(refunds), missingCost }
}

/** Splits a total in cents by weight so the parts add up to it exactly. */
function split(total: number, weights: number[]): number[] {
  const parts = weights.map((w) => Math.round(w))
  const off = total - sum(parts, (x) => x)
  if (parts.length && off) parts[weights.indexOf(Math.max(...weights))] += off
  return parts
}

function categories(calcs: MachineCalc[], sales: Sale[]): Snapshot["cats"] {
  const labels = CAT_ORDER.filter((l) => sales.some((s) => category(s.product) === l))
  const kinds = new Set(calcs.map((m) => m.deal.commission))
  // With a minimum in play, or a loss, commission doesn't come from any one category, so it isn't split.
  const splittable = !kinds.has("pct_profit_min") && !kinds.has("none") && calcs.every((m) => m.share > 0 || m.items === 0)
  const rows = labels.map((label) => {
    const mine = sales.filter((s) => category(s.product) === label)
    const raw = sum(calcs, (m) => {
      const xs = mine.filter((s) => s.machine_id === m.machine_id)
      return m.deal.pct * sum(xs, (s) => c(s.price) - (m.deal.commission === "pct_profit" ? c(s.cost) + c(s.fee) : 0))
    })
    return { label, items: sum(mine, (s) => s.qty), net: d(sum(mine, (s) => c(s.price))), byMachine: calcs.map((m) => d(sum(mine.filter((s) => s.machine_id === m.machine_id), (s) => c(s.price)))), raw }
  })
  const parts = splittable ? split(sum(calcs, (m) => c(m.due)), rows.map((r) => r.raw)) : null
  return rows.map((r, i) => ({ label: r.label, items: r.items, net: r.net, byMachine: r.byMachine, commission: parts ? d(parts[i]) : null }))
}

export function weeksOf(sales: Sale[], from: string, to: string): Snapshot["weeks"] {
  const out: Snapshot["weeks"] = []
  const month = from.slice(0, 7)
  for (let k = 1; k <= monthDaysOf(from); k += 7) {
    const a = `${month}-${String(k).padStart(2, "0")}`
    const b = [shift(a, 6), endOfMonth(from)].sort()[0]
    if (b < from || a > to) continue
    const s = a < from ? from : a, e = b > to ? to : b
    out.push({ from: s, to: e, net: d(sum(sales.filter((x) => x.day >= s && x.day <= e), (x) => c(x.price))) })
  }
  return out
}

export type LockedStatement = { id: string; period_start: string; label: string; snapshot: Snapshot | null }

/**
 * Refunds that landed after a statement was locked. The old month is worked out again without them, on the
 * terms it was locked with, and the difference comes off this statement. What earlier statements already took
 * off isn't taken twice, and anything too big for this month carries to the next one by itself.
 */
export function correctionsFor(before: string, locked: LockedStatement[], orders: Order[], commission: number): Correction[] {
  const status = new Map(orders.map((o) => [o.order_number, o]))
  let left = c(commission)
  const out: Correction[] = []
  for (const s of locked.filter((x) => x.snapshot && x.period_start < before).sort((a, b) => a.period_start.localeCompare(b.period_start))) {
    const snap = s.snapshot!
    const kept = snap.sales.filter((x) => { const o = status.get(x.n); return !o || !isRefund(o) })
    if (kept.length === snap.sales.length) continue
    const month = `${snap.period_start.slice(0, 7)}-01`
    const now = sum(snap.machines, (m) => c(calcMachine(m, month, kept).due))
    const taken = sum(locked, (x) => sum((x.snapshot?.corrections ?? []).filter((k) => k.statement_id === s.id), (k) => c(k.amount)))
    const off = Math.min(left, c(snap.commission) + taken - now)
    if (off <= 0) continue
    left -= off
    out.push({ statement_id: s.id, label: `Refunds after the ${s.label} statement`, amount: d(-off) })
  }
  return out
}

/** Everything the money part of a statement needs, for one contract and one month. */
export function buildMonth(machines: MachineInput[], orders: Order[], month: string, through: string, locked: LockedStatement[]) {
  const last = endOfMonth(month) < through ? endOfMonth(month) : through
  const live = machines.filter((m) => m.liveFrom <= last)
  const s = salesFor(live, orders, month, last)
  const calcs = live.map((m) => calcMachine(m, month, s.sales))
  const start = calcs.map((m) => m.from).sort()[0] ?? month
  const commission = d(sum(calcs, (m) => c(m.due)))
  const corrections = correctionsFor(month, locked, orders, commission)
  return {
    period_start: start, period_end: last, machines: calcs, ...s, cats: categories(calcs, s.sales), weeks: weeksOf(s.sales, start, last),
    commission, corrections, due: d(c(commission) + sum(corrections, (k) => c(k.amount))),
  }
}
