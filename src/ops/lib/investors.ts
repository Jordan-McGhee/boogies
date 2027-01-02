// Investors: a share of the nicotine machines' profit, worked out one month at a time.
// The terms (who, how much, when it drops) are private, so they live in ops_money_settings.checks.investors,
// never in this repo. Everyone is paid the same until all of them reach the limit, then the share drops.
//
//   profit = sales less tax, goods, card fees, venue shares, machine payments and machine software.
//   Nothing else comes off. Zero or less means no payout, and the loss isn't carried forward.
import { addDays, today } from "@/ops/lib/format"
import { addMonths, getSettings, machinePnl, monthEnd, monthStart, saveChecks, type MoneyData, type Settings } from "@/ops/lib/money"

export type Investor = { id: string; name: string; full_name?: string; put_in: number; put_in_note?: string; /** ACH, check or Zelle. */ pay_by?: string | null; w9?: boolean }
export type Check = { id: string; text: string; note?: string; done?: boolean }
export type ReportRow = { machine_id: string; name: string; gross: number; tax: number; cogs: number; cardFees: number; venue: number; software: number; payment: number; profit: number }
export type Share = { id: string; name: string; rate: number; amount: number; /** Received before this month. */ before: number }
export type Report = { month: string; rows: ReportRow[]; total: Omit<ReportRow, "machine_id" | "name">; pool: number; shares: Share[] }
/** A report that was sent: its numbers are frozen. */
export type SentReport = Report & { sent_on: string; limit: number; paid: Record<string, string> }
export type InvestorSetup = {
  /** All investors together, as a fraction. */
  pool: number
  /** Each one's share after the drop, as a fraction. */
  after: number
  /** What each one receives before the drop. */
  limit: number
  /** First month that counts. */
  start: string
  signed_on: string | null
  people: Investor[]
  /** Bills that come off profit: machine loans and machine software. */
  costs: string[]
  checklist: Check[]
  /** Buying one out: open after this many payouts, for this many months of them, paid within this many days. */
  exit?: { after: number; months: number; days: number }
  reports: Record<string, SentReport>
}

const r2 = (v: number) => Math.round(v * 100) / 100
const KEYS = ["gross", "tax", "cogs", "cardFees", "venue", "software", "payment", "profit"] as const

export function readInvestors(s: Pick<Settings, "checks">): InvestorSetup | null {
  const x = s.checks.investors as Partial<InvestorSetup> | undefined
  if (!x?.people?.length || !x.start || !x.limit) return null
  return { pool: 0, after: 0, signed_on: null, costs: [], checklist: [], reports: {}, ...x } as InvestorSetup
}

/** Changes the saved setup. Reads it fresh first, so another tab's changes aren't lost. */
export async function saveInvestors(change: (x: InvestorSetup) => InvestorSetup) {
  const s = await getSettings()
  const x = readInvestors(s)
  if (!x) throw new Error("The investor terms aren't set up yet")
  await saveChecks({ ...s.checks, investors: change(x) })
}

/** What an investor has been allocated in sent reports, before a month when one is given. Practice months don't count. */
export const received = (x: InvestorSetup, id: string, before = "9999-12-31") =>
  r2(Object.values(x.reports).filter((r) => r.month >= x.start && r.month < before).reduce((s, r) => s + (r.shares.find((p) => p.id === id)?.amount ?? 0), 0))

/** Splits an amount evenly to the cent: the first ones carry the odd pennies. */
const split = (amount: number, k: number) => { const c = Math.round(amount * 100), q = Math.floor(c / k); return Array.from({ length: k }, (_, i) => (q + (i < c - q * k ? 1 : 0)) / 100) }

/** A month's report from today's numbers. A month that isn't over counts the full venue minimums and machine payments. */
export function buildReport(d: MoneyData, x: InvestorSetup, month: string): Report {
  const end = monthEnd(month)
  const pnl = machinePnl(d.machines.filter((m) => m.kind === "nicotine_tobacco"), d.sales, d.terms, month, end, d.settings.sales_tax_rate, true).filter((r) => r.live)
  const cost = (kind: "loan" | "other") => d.bills.concat(d.payments.flatMap((p) => (p.bill && !d.bills.some((b) => b.id === p.bill_id) ? [p.bill] : [])))
    .filter((b, i, all) => x.costs.includes(b.id) && all.findIndex((y) => y.id === b.id) === i && (b.kind === "loan") === (kind === "loan"))
    .reduce((s, b) => {
      const paid = d.payments.filter((p) => p.bill_id === b.id && monthStart(p.due_on) === month)
      return s + (paid.length ? paid.reduce((t, p) => t + (p.amount ?? b.amount ?? 0), 0) : b.active ? b.amount ?? 0 : 0)
    }, 0)
  const loan = split(cost("loan"), pnl.length || 1), soft = split(cost("other"), pnl.length || 1)
  const rows = pnl.map((r, i): ReportRow => {
    const v = { gross: r2(r.gross), tax: r2(r.tax), cogs: r2(r.cogs), cardFees: r2(r.cardFees), venue: r2(r.commission), software: soft[i], payment: loan[i] }
    return { machine_id: r.machine.id, name: r.machine.name, ...v, profit: r2(v.gross - v.tax - v.cogs - v.cardFees - v.venue - v.software - v.payment) }
  })
  const total = Object.fromEntries(KEYS.map((k) => [k, r2(rows.reduce((s, r) => s + r[k], 0))])) as Report["total"]
  const before = x.people.map((p) => received(x, p.id, month))
  const rate = before.every((v) => v >= x.limit) ? x.after : x.pool / x.people.length
  const shares = x.people.map((p, i): Share => ({ id: p.id, name: p.name, rate, amount: r2(Math.max(0, total.profit) * rate), before: before[i] }))
  return { month, rows, total, pool: r2(shares.reduce((s, p) => s + p.amount, 0)), shares }
}

/** Reports go out by the 20th of the next month. */
export const reportDue = (month: string) => addMonths(month, 1).slice(0, 8) + "20"

/** What a month's payout comes to, paid or not. Zero until the deal is signed. */
export function investorPayout(d: MoneyData, month: string): number {
  const x = d.investors
  if (!x?.signed_on || month < x.start) return 0
  return x.reports[month]?.pool ?? (month >= monthStart(addDays(today(), -95)) ? buildReport(d, x, month).pool : 0)
}

/** What's owed right now: finished months, sent or not, less what's been paid. Nothing until the deal is signed. */
export function investorOwed(d: MoneyData): { month: string; due: string; amount: number }[] {
  const x = d.investors
  if (!x?.signed_on) return []
  const out: { month: string; due: string; amount: number }[] = []
  const last = addMonths(monthStart(today()), -1)
  for (let m = x.start; m <= last; m = addMonths(m, 1)) {
    const r = x.reports[m] ?? (m >= monthStart(addDays(today(), -95)) ? buildReport(d, x, m) : null)
    const amount = r2(r?.shares.filter((s) => !x.reports[m]?.paid[s.id]).reduce((s, p) => s + p.amount, 0) ?? 0)
    if (amount > 0) out.push({ month: m, due: reportDue(m), amount })
  }
  return out
}
