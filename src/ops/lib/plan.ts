// The plan: what comes in and goes out of the bank over the next 8 weeks, worked out fresh every time
// the page loads. The Plan page, the shopping list and Ask Boogie all read it from here.
//
// Each dollar counts once:
//   in   = average machine payouts over the last 8 weeks. Owner and investor money isn't income.
//   out  = every dated bill, repeats included, plus the stock that sells and everyday costs as they happen.
//   A card paid in full is charged its balance today, then only the bills that are charged to it, because
//   new stock and everyday costs are already counted in the week they're bought.
// Settings live in ops_money_settings.checks.plan (no extra table).
import { supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { cardBillFor, catKind, DEFAULT_STEPS, floorOn, getSettings, machinePnl, monthEnd, monthLabel, monthStart, nextDue, onCard, overview, saveChecks, type Account, type Bill, type BillPayment, type MoneyData } from "@/ops/lib/money"
import { investorOwed } from "@/ops/lib/investors"

export type PlanTarget = { account_id: string; carry: number }
export type PlanSettings = {
  /** Floor changes ahead, e.g. raise it to $2,500 on Feb 1. The base floor is settings.free_cash_floor. */
  steps: { from: string; floor: number }[]
  /** Cards to pay down, first to last. Each is paid down to its carry before the next gets anything. */
  targets: PlanTarget[]
  /** Kept above the floor before the second and later cards get extra. */
  cushion: number
  /** Stock and everyday spending per week. null = worked out from what sells and the last 8 weeks. */
  spend: number | null
  /** Card paydowns ticked off on this page. */
  paid: { key: string; account_id: string; amount: number; paid_on: string }[]
}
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
    steps: raw?.steps ?? DEFAULT_STEPS,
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

export async function undoBillPayment(p: BillPayment) {
  const { error: e1 } = await supabase.from("ops_money_bill_payments").delete().eq("bill_id", p.bill_id).eq("due_on", p.due_on)
  if (e1) throw e1
  // Ticked again later, it has to be held again.
  const { checks } = await getSettings(), key = `${p.bill_id}:${p.due_on}`
  if (Array.isArray(checks.cleared) && checks.cleared.includes(key)) await saveChecks({ ...checks, cleared: checks.cleared.filter((k) => k !== key) })
  const { error } = await supabase.from("ops_money_bills").update({ next_due: p.due_on, active: true }).eq("id", p.bill_id)
  if (error) throw error
}

/** The Friday on or after a date. */
export const fridayOf = (iso: string) => addDays(iso, (5 - new Date(iso + "T12:00").getDay() + 7) % 7)

export type LatePayout = { category_id: string; amount: number; expected: string }
/**
 * A weekly machine payout (Nayax) that should have landed by now and hasn't, like when banks close for a holiday.
 * Its size is the middle of the last four. After two weeks without one it isn't called late any more.
 */
export function latePayouts(d: MoneyData): LatePayout[] {
  const t = today()
  const bank = new Set(d.accounts.filter((a) => a.kind === "bank" && !a.is_personal).map((a) => a.id))
  const mid = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
  return d.cats.filter((c) => c.id.startsWith("payout_")).flatMap((c) => {
    const rows = d.txns.filter((x) => x.category_id === c.id && bank.has(x.account_id) && x.amount > 0 && x.posted_on <= t).sort((a, b) => b.posted_on.localeCompare(a.posted_on)).slice(0, 5)
    if (rows.length < 5) return []
    const gap = mid(rows.slice(1).map((x, i) => daysBetween(x.posted_on, rows[i].posted_on)))
    const since = daysBetween(rows[0].posted_on, t)
    if (gap < 6 || gap > 8 || since < 7 || since >= 14) return []
    return [{ category_id: c.id, amount: Math.round(mid(rows.slice(0, 4).map((x) => x.amount)) * 100) / 100, expected: addDays(rows[0].posted_on, 7) }]
  })
}

/** Weekly pace from machine sales and the last 8 weeks of the ledger. */
export function pace(d: MoneyData, plan: PlanSettings) {
  const t = today()
  const from = addDays(t, -LOOKBACK), weeks = LOOKBACK / 7
  const kind = catKind(d.cats)
  const own = new Map(d.accounts.filter((a) => a.kind === "bank" || a.kind === "card").map((a) => [a.id, a]))
  const rows = d.txns.filter((x) => own.has(x.account_id) && !x.personal && x.posted_on > from && x.posted_on <= t)
  // A late payout still belongs to these 8 weeks, or one bank holiday would lower every week ahead.
  // Machine payouts and other income only. Owner and investor money, loans and transfers don't count.
  const cashIn = rows.filter((x) => own.get(x.account_id)!.kind === "bank" && x.amount > 0 && x.category_id && kind.get(x.category_id) === "income").reduce((s, x) => s + x.amount, latePayouts(d).reduce((s, x) => s + x.amount, 0)) / weeks
  // Replacing what sells, at cost, over the last 4 weeks.
  const recent = machinePnl(d.machines, d.sales, d.terms, addDays(t, -27), t, d.settings.sales_tax_rate, false)
  const stock = recent.reduce((s, r) => s + r.cogs, 0) / 4
  // Everyday costs (gas, supplies, software) on any account, less refunds and the regular bills the plan already lists.
  // Restocker pay isn't averaged in: help is only booked when it's needed. What's owed today is set aside on its own.
  const costs = -rows.filter((x) => x.category_id && kind.get(x.category_id) === "expense").reduce((s, x) => s + x.amount, 0) / weeks
  const perWeek = { weekly: 1, monthly: 12 / 52, quarterly: 4 / 52, yearly: 1 / 52, none: 0 }
  const billed = d.bills.filter((b) => b.active && ["rent", "software", "insurance", "license", "other"].includes(b.kind)).reduce((s, b) => s + (b.amount ?? 0) * perWeek[b.repeat], 0)
  const everyday = Math.max(0, costs - billed)
  // Sales tax and commissions build up with sales. They're in the bank but not free.
  const tax = recent.reduce((s, r) => s + r.tax, 0) / 4
  const comm = recent.reduce((s, r) => s + r.commission, 0) / 4
  const spendAuto = stock + everyday
  return { cashIn, stock, everyday, spendAuto, spend: plan.spend ?? spendAuto, tax, comm, setAside: tax + comm }
}

export type PlanItem = {
  key: string; what: string; amount: number; due: string; kind: "must" | "setaside" | "paydown"
  bill?: Bill; account?: Account; paid?: boolean; paidOn?: string
}
export type PlanWeek = {
  friday: string; start: string; floor: number; cashIn: number; /** The part of cashIn that should already have landed. */ late: number; spend: number; items: PlanItem[]; out: number
  paydowns: PlanItem[]
  /** Left in the bank at the end of the week, and the part of it that's really free. */
  bank: number; freeAfter: number; under: boolean; balances: Record<string, number>
}

/** The card a bill pays. */
export function cardOf(d: MoneyData, b: Bill): Account | null {
  if (b.kind !== "card") return null
  const cards = d.accounts.filter((a) => a.kind === "card")
  const named = cards.find((a) => cardBillFor(a, d.bills, d.accounts)?.id === b.id)
  if (named) return named
  const w = (x: string) => x.toLowerCase().split(/[^a-z0-9.]+/).filter((y) => y.length > 1)
  const bw = new Set(w(b.name))
  return cards.map((a) => ({ a, hit: w(a.name).filter((x) => bw.has(x)).length, miss: w(a.name).filter((x) => !bw.has(x)).length })).filter((x) => x.hit).sort((x, y) => y.hit - x.hit || x.miss - y.miss)[0]?.a ?? null
}

/** Every payment that leaves the bank by `end`, on the day it's due. */
export function outgoings(d: MoneyData, end: string): PlanItem[] {
  const t = today()
  const out: PlanItem[] = []
  const p = { key: "", kind: "must" as const }
  const days = (b: Bill) => { const xs: string[] = []; for (let due: string | null = b.next_due, k = 0; due && due <= end && k < 60; k++) { xs.push(due); due = nextDue({ next_due: due, repeat: b.repeat, kind: b.kind }) } return xs }
  const live = d.bills.filter((b) => b.active)
  for (const x of investorOwed(d)) out.push({ ...p, key: `investors:${x.month}`, what: `Investor payout, ${monthLabel(x.month)}`, amount: x.amount, due: x.due < t ? t : x.due, kind: "setaside" })
  for (const h of d.held) out.push({ ...p, key: `held:${h.key}`, what: `${h.name}, not cleared`, amount: h.amount ?? 0, due: t, kind: "setaside" })
  if (d.teamOwed) out.push({ ...p, key: "team", what: "Restocker pay", amount: d.teamOwed, due: t, kind: "setaside" })

  const rate = d.settings.sales_tax_rate
  const month = (ids: Set<string> | null, pick: "tax" | "commission") => {
    // A usual month: the last 4 weeks, scaled up, and never under the venue minimums.
    const ms = d.machines.filter((m) => !ids || ids.has(m.id))
    const r = machinePnl(ms, d.sales, d.terms, addDays(t, -27), t, rate, false).reduce((s, x) => s + x[pick], 0) * 30.4 / 28
    return Math.max(r, machinePnl(ms, d.sales, d.terms, monthStart(t), monthEnd(t), rate, true).reduce((s, x) => s + x[pick], 0))
  }
  for (const b of live) {
    if (b.kind === "card" || onCard(d, b)) continue
    const deal = d.deals.find((x) => x.bill_id === b.id)
    days(b).forEach((due, k) => {
      const usual = k > 0 && b.live ? month(deal ? new Set(deal.machine_ids) : null, b.kind === "tax" ? "tax" : "commission") : null
      const amount = usual ?? b.amount ?? 0
      if (amount > 0) out.push({ ...p, key: `${b.id}:${due}`, what: b.name, amount, due, bill: b, kind: ["tax", "commission"].includes(b.kind) || (b.kind === "investor" && k === 0 && due <= addDays(t, 31)) ? "setaside" : "must" })
    })
  }

  // Cards, one at a time.
  const byCard = new Map<string, Bill[]>()
  for (const b of live) if (b.kind === "card") {
    const a = cardOf(d, b)
    if (a) byCard.set(a.id, [...(byCard.get(a.id) ?? []), b])
    else for (const due of days(b)) if (b.amount) out.push({ ...p, key: `${b.id}:${due}`, what: b.name, amount: b.amount, due, bill: b })
  }
  for (const a of d.accounts) {
    if (a.kind !== "card") continue
    const bills = byCard.get(a.id) ?? []
    const main = bills.filter((b) => b.repeat !== "none").sort((x, y) => x.next_due.localeCompare(y.next_due))[0]
    const charged = live.filter((b) => onCard(d, b) && b.account_id === a.id && b.amount)
    // 0% cards, and personal ones, only owe the minimum each month.
    if ((a.ends_on && a.ends_on > t) || a.is_personal) {
      for (const b of bills) for (const due of days(b)) if (b.amount) out.push({ ...p, key: `${b.id}:${due}`, what: b.name, amount: b.amount, due, bill: b })
      continue
    }
    const dues = main ? days(main) : []
    const at = new Map<string, number>()
    const add = (due: string, amount: number) => at.set(due, (at.get(due) ?? 0) + amount)
    let left = Math.max(0, a.balance ?? 0)
    for (const b of bills.filter((x) => x.repeat === "none" && x.next_due <= end)) { const v = b.amount ?? 0; out.push({ ...p, key: `${b.id}:${b.next_due}`, what: b.name, amount: v, due: b.next_due, bill: b }); left -= v }
    // A statement amount is what's due first. Anything charged since then lands on the next one.
    const first = main && !main.amount_is_estimate && main.amount !== null ? main.amount : left
    if (dues[0] && first > 0) { add(dues[0], first); left -= first }
    if (left > 0.5) add(dues[first > 0 ? 1 : 0] ?? dues[0] ?? addDays(t, 30), left)
    for (const c of charged) for (const due of days(c)) {
      // A bill charged to the card is paid with the next payoff after it: about 25 days on a statement card.
      const on = dues.find((x) => x >= addDays(due, a.feed === "mercury" ? 1 : 25))
      if (on || !main) add(on ?? due, c.amount!)
    }
    for (const [due, amount] of at) if (due <= end) out.push({ ...p, key: `${main?.id ?? a.id}:${due}`, what: main?.name ?? `${a.name} payoff`, amount, due, bill: due === main?.next_due ? main : undefined, account: a })
  }
  return out.sort((x, y) => x.due.localeCompare(y.due))
}

/** Works the plan out week by week. salesPct scales cash in (1 = usual, 0.8 = 20% low). */
export function buildPlan(d: MoneyData, plan: PlanSettings, salesPct = 1) {
  const t = today()
  const ov = overview(d)
  const p = pace(d, plan)
  const acct = new Map(d.accounts.map((a) => [a.id, a]))
  const fri0 = fridayOf(t)
  const fridays = Array.from({ length: WEEKS }, (_, i) => addDays(fri0, i * 7))
  const end = fridays[WEEKS - 1]

  const items: PlanItem[][] = fridays.map(() => [])
  for (const x of outgoings(d, end)) items[x.due <= fri0 ? 0 : Math.ceil(daysBetween(fri0, x.due) / 7)].push(x)

  // Card balances, less paydowns ticked since the balance was last set.
  const bal: Record<string, number> = {}
  for (const tg of plan.targets) {
    const a = acct.get(tg.account_id)
    const since = plan.paid.filter((x) => x.account_id === tg.account_id && (!a?.balance_as_of || x.paid_on >= a.balance_as_of)).reduce((s, x) => s + x.amount, 0)
    bal[tg.account_id] = Math.max(0, (a?.balance ?? 0) - since)
  }
  // Extra payments ticked here that the bank hasn't shown yet.
  const posted = (amount: number, on: string) => d.txns.some((x) => x.amount < 0 && Math.abs(-x.amount - amount) < 0.01 && x.posted_on >= on)
  const sent = plan.paid.filter((x) => x.paid_on >= addDays(t, -7) && !posted(x.amount, x.paid_on)).reduce((s, x) => s + x.amount, 0)

  // Late payouts land in the first week with a bank day left: today may already be its Friday.
  const late = latePayouts(d).reduce((s, x) => s + x.amount, 0), lateWeek = t === fri0 ? 1 : 0

  let bank = ov.cash - sent, mine = ov.setAside
  const path = fridays.map((_, i) => {
    const part = (i === 0 ? daysBetween(t, fri0) : 7) / 7
    const cashIn = p.cashIn * salesPct * part + (i === lateWeek ? late : 0), spend = p.spend * part
    const due = items[i].reduce((s, x) => s + x.amount, 0)
    bank += cashIn - spend - due
    // What isn't yours grows with sales and shrinks as it's paid.
    mine = Math.max(0, mine + p.setAside * salesPct * part - items[i].filter((x) => x.kind === "setaside").reduce((s, x) => s + x.amount, 0))
    return { cashIn, spend, out: spend + due, bank, free: bank - mine }
  })
  const floors = fridays.map((fr) => floorOn(d.settings, fr))

  // Paydowns: each Friday, pay only what keeps every later week at its floor too.
  let cum = 0
  const weeks: PlanWeek[] = fridays.map((fr, i) => {
    let room = Math.max(0, Math.min(...path.slice(i).map((v, j) => v.free - floors[i + j])) - cum)
    const paydowns: PlanItem[] = []
    plan.targets.forEach((tg, k) => {
      const a = acct.get(tg.account_id)
      const key = `${fr}:${tg.account_id}`
      const done = plan.paid.find((x) => x.key === key)
      if (done) { paydowns.push({ key, what: `${a?.name ?? "Card"}, extra`, amount: done.amount, due: fr, kind: "paydown", account: a, paid: true, paidOn: done.paid_on }); return }
      // Cards paid in full are already in the weeks above.
      if (!a || !(a.ends_on && a.ends_on > t)) return
      const pay = Math.max(0, Math.min(Math.floor(room - (k > 0 ? plan.cushion : 0)), Math.floor(bal[tg.account_id] - tg.carry)))
      if (pay < 25) return
      bal[tg.account_id] -= pay; room -= pay; cum += pay
      paydowns.push({ key, what: `${a.name}, extra`, amount: pay, due: fr, kind: "paydown", account: a })
    })
    const freeAfter = path[i].free - cum
    return { friday: fr, start: i === 0 ? t : addDays(fr, -6), floor: floors[i], cashIn: path[i].cashIn, late: i === lateWeek ? late : 0, spend: path[i].spend, items: items[i], out: path[i].out, paydowns, bank: path[i].bank - cum, freeAfter, under: freeAfter < floors[i] - 0.5, balances: { ...bal } }
  })
  /** The most that can be spent once, today, with every week still at its floor. Negative = already short. */
  const room = Math.min(...path.map((v, i) => v.free - floors[i]))
  return { weeks, pace: p, ov, room, late: latePayouts(d) }
}

/** What each target needs per month to hit its carry before its 0% ends. */
export function promoPace(a: Account, balance: number, carry: number) {
  if (!a.ends_on || a.ends_on <= today()) return null
  const months = Math.max(1, Math.floor(daysBetween(today(), a.ends_on) / 30.4))
  return { months, perMonth: Math.max(0, balance - carry) / months }
}
