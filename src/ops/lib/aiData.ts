// Compact summaries of numbers the app already worked out, for the AI page reviews.
// Kept small on purpose: totals and trends, not raw rows.
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { loadMoney, addMonths, dueSoon, machinePnl, monthEnd, monthStart, overview, type MoneyData } from "@/ops/lib/money"
import { buildPlan, readPlan } from "@/ops/lib/plan"
import { isDue, loadRestock } from "@/ops/lib/restock"
import { stockSummary, type StockData } from "@/ops/lib/stock"
import type { Machine, ParMachine } from "@/ops/lib/api"
import { rowsFor } from "@/ops/lib/parCalc"
import { vtmName, aisleStatus, type VtmMachine } from "@/ops/lib/vtm"

const r2 = (n: number) => Math.round(n * 100) / 100

/** Gross sales per week (Mon–Sun) per machine for the last 8 weeks, newest last. */
export function weeklySales(d: MoneyData, weeks = 8) {
  const t = today()
  const dow = (new Date(t + "T12:00").getDay() + 6) % 7
  const monday = addDays(t, -dow)
  const starts = Array.from({ length: weeks }, (_, i) => addDays(monday, -7 * (weeks - 1 - i)))
  const name = new Map(d.machines.map((m) => [m.id, m.name]))
  const out: Record<string, number[]> = {}
  for (const s of d.sales) {
    if (s.day < starts[0]) continue
    const i = starts.findIndex((w, k) => s.day >= w && (k === starts.length - 1 || s.day < starts[k + 1]))
    if (i < 0) continue
    const k = name.get(s.machine_id) ?? "Other"
    ;(out[k] ??= Array(weeks).fill(0))[i] += s.gross // refunds are already out of gross
  }
  for (const k of Object.keys(out)) out[k] = out[k].map(r2)
  return { week_starts: starts, note: "the last week is this week so far", gross_by_machine: out }
}

export function moneyBrief(d: MoneyData) {
  const o = overview(d)
  return {
    cash_in_mercury: r2(o.cash), free_cash: r2(o.free), free_cash_floor: o.floor, set_aside: { sales_tax: r2(o.salesTax), commissions: r2(o.commissions), investor_pool: r2(o.investorPool), paid_but_not_cleared: r2(o.held), team_pay_owed: r2(o.teamOwed) },
    card_balances_owed: r2(o.cardOwed), bills_next_14_days: r2(o.billsSoon), safe_to_spend_after_bills_and_floor: r2(o.safe), in_transit_from_processors: r2(o.inTransit),
    due_next_30_days: dueSoon(d.bills, 30).map((b) => ({ bill: b.name, amount: b.amount, due: b.next_due, autopay: b.autopay })),
    weekly_sales: weeklySales(d),
    by_machine: pnlBrief(d),
  }
}

/** Month to date vs all of last month, per live machine. */
function pnlBrief(d: MoneyData) {
  const t = today(), last = addMonths(t, -1)
  const rows = (from: string, to: string, full: boolean) => machinePnl(d.machines, d.sales, d.terms, from, to, d.settings.sales_tax_rate, full)
    .filter((r) => r.live).map((r) => ({ machine: r.machine.name, gross: r2(r.gross), goods: r2(r.cogs), fees: r2(r.fees), venue_commission: r2(r.commission), contribution: r2(r.contrib), margin_pct: r.margin === null ? null : Math.round(r.margin * 100), goods_cost_missing: r2(r.cogsMissing) }))
  return { this_month_to_date: rows(monthStart(t), t, false), last_month: rows(monthStart(last), monthEnd(last), true) }
}

export function stockBrief(s: StockData) {
  const sum = stockSummary(s)
  return {
    last_storage_count: s.lastCount, storage_count_age_days: sum.countAge,
    short_for_next_trips: sum.buy.map((r) => ({ item: r.name, short: r.short, need: r.need, in_storage: r.have })),
    not_counted_but_needed: s.rows.filter((r) => r.status === "uncounted").slice(0, 40).map((r) => ({ item: r.name, need: r.need })),
    dating_out: sum.dating.map((x) => ({ item: x.name, qty: x.qty, where: x.where, expires_on: x.expires_on, days_left: x.days })),
    unit_cost_changes: s.costs.slice(0, 15).map((c) => ({ item: c.name, store: c.vendor, from: c.from, to: c.to, since: c.fromDate })),
  }
}

export function machinesBrief(machines: Machine[], vtm: VtmMachine[]) {
  return {
    mini_markets: machines.filter((m) => m.kind === "mini_market").map((m) => ({ name: m.name, coming_soon: !!m.soon })),
    nicotine: vtm.map((m) => ({
      name: vtmName(m.name), status: m.status, last_seen: m.last_seen,
      empty_or_faulted: m.aisles.filter((a) => ["out", "fault"].includes(aisleStatus(a))).map((a) => a.product_name ?? `Aisle ${a.aisle_no}`),
      low: m.aisles.filter((a) => aisleStatus(a) === "low").map((a) => a.product_name ?? `Aisle ${a.aisle_no}`),
    })),
  }
}

/** Links a review may point to, by page. */
export const LINKS = {
  par: [{ path: "/par", label: "Par" }, { path: "/par?v=nicotine", label: "Nicotine aisles" }, { path: "/shopping", label: "Shopping list" }, { path: "/stock", label: "Stock" }],
  stock: [{ path: "/shopping", label: "Shopping list" }, { path: "/stock/log", label: "Log stock" }, { path: "/money/records/receipts", label: "Receipts" }, { path: "/par", label: "Par" }],
  home: [{ path: "/money", label: "Money plan" }, { path: "/money/bills", label: "Bills" }, { path: "/stock", label: "Stock" }, { path: "/shopping", label: "Shopping list" }, { path: "/trips", label: "Trips" }, { path: "/par", label: "Par" }, { path: "/requests", label: "Requests" }],
  money: [{ path: "/money", label: "Plan" }, { path: "/money/check", label: "Check off updates" }, { path: "/money/pnl", label: "P&L" }, { path: "/money/bills", label: "Bills" }, { path: "/money/ledger", label: "Ledger" }, { path: "/money/records/receipts", label: "Receipts" }],
}

/** Mini market sales per restock cycle, per machine and product, for trend reading. */
export function parBrief(machines: Machine[], sales: Record<string, ParMachine>, overrides: Map<string, number>, vtm: VtmMachine[]) {
  return {
    note: "sold_per_cycle = units sold in each of the last complete restock cycles, oldest first; this_cycle = sold since the last restock; par = slot capacity",
    mini_markets: machines.filter((m) => sales[m.id]).map((m) => {
      const d = sales[m.id]
      const { rows } = rowsFor(m, d, overrides, "now")
      return {
        machine: m.name, last_restock: d.last_restock, cycle_days: d.cycle_days,
        products: rows.filter((r) => r.par > 0 || r.sold > 0).map((r) => ({ item: r.name, par: r.par, sold_per_cycle: r.recent, this_cycle: r.sold, left_now: r.left, status: r.status, needs_more_space: r.need > r.par })),
      }
    }),
    nicotine_aisles: vtm.map((m) => ({ machine: vtmName(m.name), aisles: m.aisles.filter((a) => a.product_name).map((a) => ({ item: a.product_name, stock: a.current_stock, max: a.max_stock, price: a.price })) })),
  }
}

/** What Ask Boogie answers money questions from. Ops does the sums here, so the answer never depends on the AI's math. */
export async function possibleFacts() {
  const d = await loadMoney()
  const restock = await loadRestock(d).catch(() => null)
  const o = overview(d), plan = readPlan(d), { weeks, pace, room, late } = buildPlan(d, plan), t = today()
  const due = restock?.minis.filter((v) => isDue(v, t)) ?? []
  const runs = restock ? r2(due.reduce((s, v) => s + v.cost, 0) + restock.nicotineCost) : null
  return {
    available_now: {
      in_mercury: r2(o.cash), not_yours_yet: { sales_tax: r2(o.salesTax), commissions: r2(o.commissions), investor_pool: r2(o.investorPool), restocker_pay: r2(o.teamOwed), paid_but_not_cleared: r2(o.held), total: r2(o.setAside) },
      bills_due_in_14_days: o.soon.map((b) => ({ bill: b.name, amount: b.amount, due: b.next_due })), bills_due_total: r2(o.billsSoon), floor: o.floor, safe_to_spend_now: r2(o.safe),
      late_payouts_not_in_safe_to_spend: late.map((x) => ({ payout: d.cats.find((c) => c.id === x.category_id)?.label, about: r2(x.amount), was_expected: x.expected })),
    },
    /** The real limit on a one-time spend: what every one of the next 8 weeks can lose and still hold its floor. */
    most_you_can_spend_once_and_keep_every_week_at_its_floor: r2(Math.max(0, Math.min(room, o.safe))),
    tightest_week_over_or_under_floor: r2(room),
    next_8_weeks: weeks.map((w) => ({ week_ending: w.friday, in: r2(w.cashIn), out: r2(w.out), left_in_mercury: r2(w.bank), yours_after_set_asides: r2(w.freeAfter), floor: w.floor, over_or_under_floor: r2(w.freeAfter - w.floor), bills: w.items.map((x) => `${x.what} ${r2(x.amount)}`), extra_card_payments_that_fit: w.paydowns.filter((x) => !x.paid).map((x) => `${x.what} ${r2(x.amount)}`) })),
    usual_week: { machine_payouts_in: r2(pace.cashIn), stock_to_replace_sales: r2(pace.stock), everyday_costs: r2(pace.everyday), tax_and_commissions_building_up: r2(pace.setAside) },
    accounts: d.accounts.filter((a) => a.balance !== null).map((a) => ({ name: a.name, kind: a.kind, balance: r2(a.balance!), room_left: a.credit_limit ? r2(a.credit_limit - a.balance!) : null, terms: a.rate_note, zero_percent_or_paid_off_by: a.ends_on, balance_from: a.balance_source === "mercury" ? "bank" : a.balance_source === "statement" ? "file" : "typed by hand", balance_day: a.balance_as_of, days_old: a.balance_as_of ? daysBetween(a.balance_as_of, t) : null })),
    pay_down_order: plan.targets.map((x) => ({ card: d.accounts.find((a) => a.id === x.account_id)?.name, down_to: x.carry })),
    restock: restock && {
      mini_markets: restock.minis.map((v) => ({ account: v.name, due_now: isDue(v, t), last_visit: v.last, usual_days_between: v.every, next_due: v.due, cost_to_replace_what_sold: v.cost })),
      nicotine_under_par: restock.nicotine.map((l) => ({ item: l.name, buy: `${l.packs} ${l.packLabel}`, cost: l.line, store: l.store })), nicotine_cost: r2(restock.nicotineCost),
      not_buying_no_sales_in_30_days: restock.slow.map((x) => x.name), everything_due_now_cost: runs, safe_to_spend_after_all_of_it: runs === null ? null : r2(o.safe - runs), storage_last_counted: restock.lastCount, storage_count_is_old: restock.countStale,
    },
    not_checked_off_yet: d.updates.length, need_an_answer: d.updates.filter((u) => u.needs).map((u) => `${u.title}: ${u.note ?? ""}`).slice(0, 20),
    by_machine: pnlBrief(d),
  }
}
