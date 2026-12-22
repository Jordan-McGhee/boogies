// Payment plan: a Friday-by-Friday plan that pays every must-pay, keeps free cash at the floor,
// and sends whatever is safely left to the cards in the owner's chosen order.
// It's worked out fresh from the live books every time the page loads, so it moves with sales and spending.
// Settings live in ops_money_settings.checks.plan (no extra table).
import { supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { catKind, machinePnl, nextDue, overview, saveChecks, type Account, type Bill, type MoneyData } from "@/ops/lib/money"

export type PlanTarget = { account_id: string; carry: number }
export type PlanSettings = {
  /** Floor changes ahead, e.g. raise it to $2,500 on Feb 1. The base floor is settings.free_cash_floor. */
  steps: { from: string; floor: number }[]
  /** Cards to pay down, first to last. Each is paid down to its carry before the next gets anything. */
  targets: PlanTarget[]
  /** Kept above the floor before the second and later cards get extra. */
  cushion: number
  /** Everyday spending per week (stock, gas, supplies). null = worked out from the last 8 weeks. */
  spend: number | null
  /** Card paydowns ticked off on this page. */
  paid: { key: string; account_id: string; amount: number; paid_on: string }[]
}
export type BillPayment = { bill_id: string; due_on: string; paid_on: string; amount: number | null }

const WEEKS = 8
const LOOKBACK = 56

/** Cards worth paying down: ones with a limit and a balance. Interest cards first, then 0% cards by promo end. */
export function candidates(accounts: Account[]) {
  const t = today()
  const cards = accounts.filter((a) => a.kind === "card" && a.credit_limit && (a.balance ?? 0) > 0)
  const promo = (a: Account) => !!(a.ends_on && a.ends_on > t)
  return cards.sort((a, b) => Number(promo(a)) - Number(promo(b)) || (a.ends_on ?? "").localeCompare(b.ends_on ?? ""))
}

export function readPlan(d: MoneyData): PlanSettings {
  const raw = (d.settings.checks as Record<string, unknown>).plan as Partial<PlanSettings> | undefined
  const known = new Set(d.accounts.map((a) => a.id))
  const targets = raw?.targets?.filter((x) => known.has(x.account_id))
    ?? candidates(d.accounts).map((a, i) => ({ account_id: a.id, carry: i === 0 && a.ends_on ? 1500 : 0 }))
  return {
    steps: raw?.steps ?? [{ from: "2027-02-01", floor: 2500 }],
    targets,
    cushion: raw?.cushion ?? 500,
    spend: raw?.spend ?? null,
    paid: raw?.paid ?? [],
  }
}

export async function savePlan(d: MoneyData, plan: PlanSettings, floor?: number) {
  // Keep only the last 60 days of ticks.
  const keep = addDays(today(), -60)
  await saveChecks({ ...d.settings.checks, plan: { ...plan, paid: plan.paid.filter((p) => p.paid_on >= keep) } })
  if (floor !== undefined && floor !== d.settings.free_cash_floor) {
    const { error } = await supabase.from("ops_money_settings").update({ free_cash_floor: floor }).eq("id", true)
    if (error) throw error
  }
}

export async function recentBillPayments(): Promise<BillPayment[]> {
  const { data, error } = await supabase.from("ops_money_bill_payments").select("bill_id, due_on, paid_on, amount").gte("paid_on", addDays(today(), -14))
  if (error) throw error
  return (data ?? []).map((p) => ({ ...p, amount: p.amount === null ? null : Number(p.amount) }))
}
export async function undoBillPayment(p: BillPayment) {
  await supabase.from("ops_money_bill_payments").delete().eq("bill_id", p.bill_id).eq("due_on", p.due_on)
  const { error } = await supabase.from("ops_money_bills").update({ next_due: p.due_on, active: true }).eq("id", p.bill_id)
  if (error) throw error
}

/** The Friday on or after a date. */
export const fridayOf = (iso: string) => addDays(iso, (5 - new Date(iso + "T12:00").getDay() + 7) % 7)

export function floorOn(d: MoneyData, plan: PlanSettings, day: string) {
  let f = d.settings.free_cash_floor
  for (const s of [...plan.steps].sort((a, b) => a.from.localeCompare(b.from))) if (s.from <= day) f = s.floor
  return f
}

/** Weekly pace from the last 8 weeks of Mercury and machine sales. */
export function pace(d: MoneyData, plan: PlanSettings) {
  const t = today()
  const from = addDays(t, -LOOKBACK)
  const kind = catKind(d.cats)
  const bank = new Set(d.accounts.filter((a) => a.kind === "bank" && !a.is_personal).map((a) => a.id))
  const rows = d.txns.filter((x) => bank.has(x.account_id) && !x.personal && x.posted_on >= from && x.posted_on <= t)
  // Cash in: machine payouts and other income only. Owner and investor money, loans and transfers don't count.
  const cashIn = rows.filter((x) => x.amount > 0 && x.category_id && kind.get(x.category_id) === "income").reduce((s, x) => s + x.amount, 0) / (LOOKBACK / 7)
  // Everyday spending: stock and costs paid straight from Mercury. Uncategorized lines count too,
  // unless they look like checks, transfers or card payments (those are bills or commissions).
  const skip = /check|transfer|send money|payment|autopay|epayment|cashback/i
  const spent = rows.filter((x) => x.amount < 0 && (x.category_id ? ["cogs", "expense"].includes(kind.get(x.category_id) ?? "") : !skip.test(x.description)))
    .reduce((s, x) => s - x.amount, 0) / (LOOKBACK / 7)
  // Regular expense bills paid from Mercury are already in the plan as must-pays; take them out of the pace.
  const perWeek = { weekly: 1, monthly: 12 / 52, quarterly: 4 / 52, yearly: 1 / 52, none: 0 }
  const billed = d.bills.filter((b) => ["rent", "software", "insurance", "other"].includes(b.kind) && !chargedToCard(d, b)).reduce((s, b) => s + (b.amount ?? 0) * perWeek[b.repeat], 0)
  const spendAuto = Math.max(0, spent - billed)
  // Sales tax and commissions build up with sales; they move into "set aside", not free cash.
  const tax = machinePnl(d.machines, d.sales, d.terms, from, t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.tax, 0) / (LOOKBACK / 7)
  const comm = machinePnl(d.machines, d.sales, d.terms, addDays(t, -27), t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.commission, 0) / 4
  return { cashIn, spendAuto, spend: plan.spend ?? spendAuto, setAside: tax + comm, tax, comm }
}

const chargedToCard = (d: MoneyData, b: Bill) => d.accounts.find((a) => a.id === b.account_id)?.kind === "card"

export type PlanItem = {
  key: string; what: string; amount: number; due: string; kind: "must" | "setaside" | "card" | "paydown"
  bill?: Bill; account?: Account; paid?: boolean; paidOn?: string; payment?: BillPayment
}
export type PlanWeek = {
  friday: string; start: string; floor: number; cashIn: number; items: PlanItem[]
  mustOut: number; paydowns: PlanItem[]; freeAfter: number; under: boolean; balances: Record<string, number>
}

/** Works the plan out week by week. salesPct scales cash in (1 = usual, 0.8 = 20% low). */
export function buildPlan(d: MoneyData, plan: PlanSettings, payments: BillPayment[], salesPct = 1) {
  const t = today()
  const ov = overview(d)
  const p = pace(d, plan)
  const acct = new Map(d.accounts.map((a) => [a.id, a]))
  const fri0 = fridayOf(t)
  const weekStart = addDays(fri0, -6)
  const fridays = Array.from({ length: WEEKS }, (_, i) => addDays(fri0, i * 7))

  // Ticks made on this page that Mercury hasn't caught up with yet still come off free cash.
  const posted = (amount: number, on: string) => d.txns.some((x) => x.amount < 0 && Math.abs(-x.amount - amount) < 0.01 && x.posted_on >= on)
  const recentPaid = payments.filter((x) => x.amount && x.paid_on >= addDays(t, -3) && !posted(x.amount, x.paid_on))
  const unpostedBills = recentPaid.filter((x) => { const b = d.bills.find((y) => y.id === x.bill_id); return b && !["tax", "commission"].includes(b.kind) && !chargedToCard(d, b) })
    .reduce((s, x) => s + (x.amount ?? 0), 0)
  const unpostedPaydowns = plan.paid.filter((x) => x.paid_on >= addDays(t, -3) && !posted(x.amount, x.paid_on)).reduce((s, x) => s + x.amount, 0)

  // Card balances, less paydowns ticked since the balance was last set.
  const bal: Record<string, number> = {}
  for (const tg of plan.targets) {
    const a = acct.get(tg.account_id)
    const since = plan.paid.filter((x) => x.account_id === tg.account_id && (!a?.balance_as_of || x.paid_on >= a.balance_as_of)).reduce((s, x) => s + x.amount, 0)
    bal[tg.account_id] = Math.max(0, (a?.balance ?? 0) - since)
  }

  // Bills by week, repeats rolled forward. Overdue ones land in this week.
  const items: PlanItem[][] = fridays.map(() => [])
  const end = fridays[WEEKS - 1]
  for (const b of d.bills) {
    let due = b.next_due
    for (let k = 0; k < 20 && due <= end; k++) {
      const i = due <= fri0 ? 0 : Math.ceil(daysBetween(fri0, due) / 7)
      const kind: PlanItem["kind"] = chargedToCard(d, b) ? "card" : ["tax", "commission"].includes(b.kind) || (b.kind === "investor" && b.next_due <= addDays(t, 31) && k === 0) ? "setaside" : "must"
      const amount = k === 0 && b.kind === "tax" && b.amount === null ? ov.salesTax : b.amount ?? 0
      items[i].push({ key: `${b.id}:${due}`, what: b.name, amount, due, kind, bill: b })
      const n = nextDue({ next_due: due, repeat: b.repeat })
      if (!n) break
      due = n
    }
  }
  // Bills already ticked off this week stay on the list, ticked.
  for (const x of payments.filter((x) => x.paid_on >= weekStart && x.due_on <= fri0)) {
    const b = d.bills.find((y) => y.id === x.bill_id) ?? null
    if (!b) continue
    const kind: PlanItem["kind"] = chargedToCard(d, b) ? "card" : ["tax", "commission", "investor"].includes(b.kind) ? "setaside" : "must"
    items[0].unshift({ key: `${b.id}:${x.due_on}`, what: b.name, amount: x.amount ?? b.amount ?? 0, due: x.due_on, kind, bill: b, paid: true, paidOn: x.paid_on, payment: x })
  }

  // Free cash path with no paydowns: f[i] is free cash after week i's must-pays.
  const f: number[] = []
  const cashIn: number[] = []
  let free = ov.free - unpostedBills - unpostedPaydowns
  for (let i = 0; i < WEEKS; i++) {
    const days = i === 0 ? Math.max(0, daysBetween(t, fri0)) : 7
    cashIn[i] = (p.cashIn - p.setAside) * salesPct * (days / 7)
    const out = items[i].filter((x) => x.kind === "must" && !x.paid).reduce((s, x) => s + x.amount, 0)
    free += cashIn[i] - p.spend * (days / 7) - out
    f[i] = free
  }
  const floors = fridays.map((fr) => floorOn(d, plan, fr))

  // Paydowns: each Friday, pay only what keeps every later week at its floor too.
  let cum = 0
  const weeks: PlanWeek[] = fridays.map((fr, i) => {
    let room = Math.max(0, Math.min(...f.slice(i).map((v, j) => v - floors[i + j])) - cum)
    const paydowns: PlanItem[] = []
    plan.targets.forEach((tg, k) => {
      const a = acct.get(tg.account_id)
      const key = `${fr}:${tg.account_id}`
      const done = plan.paid.find((x) => x.key === key)
      if (done) { paydowns.push({ key, what: `${a?.name ?? "Card"} paydown`, amount: done.amount, due: fr, kind: "paydown", account: a, paid: true, paidOn: done.paid_on }); return }
      const avail = Math.floor(room - (k > 0 ? plan.cushion : 0))
      const pay = Math.max(0, Math.min(avail, Math.floor(bal[tg.account_id] - tg.carry)))
      if (pay <= 0) return
      bal[tg.account_id] -= pay
      room -= pay
      cum += pay
      paydowns.push({ key, what: `${a?.name ?? "Card"} paydown`, amount: pay, due: fr, kind: "paydown", account: a })
    })
    const freeAfter = f[i] - cum
    return {
      friday: fr, start: i === 0 ? t : addDays(fr, -6), floor: floors[i], cashIn: cashIn[i], items: items[i],
      mustOut: items[i].filter((x) => x.kind === "must").reduce((s, x) => s + x.amount, 0), paydowns, freeAfter,
      under: freeAfter < floors[i] - 0.5, balances: { ...bal },
    }
  })
  return { weeks, pace: p, ov, start: ov.free - unpostedBills - unpostedPaydowns }
}

/** What each target needs per month to hit its carry before its 0% ends. */
export function promoPace(a: Account, balance: number, carry: number) {
  if (!a.ends_on || a.ends_on <= today()) return null
  const months = Math.max(1, Math.floor(daysBetween(today(), a.ends_on) / 30.4))
  return { months, perMonth: Math.max(0, balance - carry) / months }
}
