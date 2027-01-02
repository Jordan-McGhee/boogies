// Money section: reads, writes and the sums behind Overview, P&L and the health score.
// Every table here is owner-only in the database (see supabase/migrations/*_ops_money.sql).
import { callFunction, supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, longDate, shortDate, today, when } from "@/ops/lib/format"
import { listMachines, listProducts, type Machine, type Product } from "@/ops/lib/api"
import { nextDue as dueAfter } from "../../../supabase/functions/_shared/due.ts"
import { cardBillFor } from "../../../supabase/functions/money-ai/filing.ts"
import { investorOwed, readInvestors } from "@/ops/lib/investors"
export { cardBillFor }

export const MONEY_BUCKET = "ops-money"

export type Account = {
  id: string; name: string; kind: "bank" | "card" | "loan"; feed: "mercury" | "statement" | "manual"
  last4: string | null; credit_limit: number | null; original_amount: number | null; rate_note: string | null
  payoff_note: string | null; ends_on: string | null; is_personal: boolean; statement_day: number | null; active: boolean; sort: number
  balance: number | null; balance_as_of: string | null; balance_source: string | null; balance_updated_at: string | null
}
export type CategoryKind = "income" | "cogs" | "expense" | "transfer" | "loan" | "owner" | "tax" | "commission" | "investor" | "equipment"
export type MoneyCategory = { id: string; label: string; kind: CategoryKind; sort: number }
export type Txn = {
  id: string; account_id: string; posted_on: string; description: string; counterparty: string | null; amount: number
  category_id: string | null; machine_id: string | null; personal: boolean; pending: boolean
  source: "mercury" | "statement" | "manual" | "trips"; receipt_id: string | null; notes: string | null; statement_id?: string | null
}
export type ReceiptLine = { name: string; qty: number; amount: number; type: "stock" | "personal" | "supplies" | "other"; matched_product: string | null; category: "drink" | "snack" | null; shelf_life_days: number | null
  /** Single units in one pack on this line (24 for a 24pk), when the receipt shows it. */
  units_per_pack?: number | null }
export type Receipt = {
  id: string; storage_path: string | null; media_type: string | null; via: "photo" | "upload" | "email"; vendor: string | null
  receipt_date: string | null; total: number | null; tax: number | null; card_last4: string | null; category_id: string | null
  personal_amount: number; lines: ReceiptLine[] | null; status: "reading" | "review" | "done" | "personal" | "error"
  txn_id: string | null; stock_added_at: string | null; error: string | null; created_at: string
  /** The shopping run it was bought on (missing until the shopping-runs SQL is run). */
  trip_id?: string | null
  /** Missing until the files SQL is run. */
  file_name?: string | null; account_id?: string | null
}
export type StatementLine = { date: string; description: string; amount: number; category_id: string | null; already?: boolean; pending?: boolean }
/** A dropped card file: a screenshot taken any day, or a statement. */
export type Statement = {
  id: string; account_id: string | null; storage_path: string; period_start: string | null; period_end: string | null
  closing_balance: number | null; status: "reading" | "review" | "done" | "error"; lines: StatementLine[] | null
  added: number; skipped: number; error: string | null; created_at: string
  /** Read off the statement (missing until the statement-due SQL is run). */
  payment_due?: string | null; minimum_due?: number | null
  file_name?: string | null; kind?: "screen" | "statement" | "other" | null; as_of?: string | null
}
/** Something a file or the bank changed, waiting to be checked off. It's already in the books. */
export type Update = {
  id: string; account_id: string | null; statement_id: string | null; txn_id: string | null; bill_id: string | null; kind: "line" | "balance" | "bill" | "ask"
  title: string; note: string | null; before: string | null; after: string | null; amount: number | null; needs: boolean; checked_at: string | null; created_at: string
}
export type BillPayment = { bill_id: string; due_on: string; paid_on: string; amount: number | null; txn_id: string | null
  /** The bill as it is now, one-offs that are finished included. */
  bill: Bill | null }
export type BillKind = "tax" | "license" | "loan" | "card" | "commission" | "investor" | "rent" | "software" | "insurance" | "other"
export type Bill = {
  id: string; name: string; kind: BillKind; amount: number | null; amount_is_estimate: boolean; next_due: string
  repeat: "none" | "weekly" | "monthly" | "quarterly" | "yearly"; account_id: string | null; autopay: boolean
  remind_days: number[]; active: boolean; notes: string | null
  /** The amount is worked out from sales (or a card's balance) each time, not typed. */
  live?: "sales" | "pace" | "balance"
}
export type SalesDay = { machine_id: string; day: string; source: "haha" | "vtm"; gross: number; tax: number; refunds: number; orders: number; units: number; cogs: number; cogs_missing_units: number; updated_at: string }
export type Terms = { machine_id: string; commission: "none" | "pct_net_sales" | "pct_profit" | "pct_profit_min"; pct: number; monthly_min: number; processing_pct: number; per_order_fee: number; monthly_fee: number; equipment_cost: number | null; notes: string | null
  /** Owner-set go-live day (settings.checks.live_from), when it differs from the first real sale. */
  live_from?: string | null
  /** Later deals, newest first. Each starts on the 1st of a month; earlier months keep the terms above. */
  changes?: CommissionChange[] }
export type CommissionChange = { id: string; machine_id: string; starts_on: string; commission: Terms["commission"]; pct: number; monthly_min: number; note: string | null }

/** The deal in force on a day. */
export function termsOn(t: Terms, day: string): Terms {
  const c = t.changes?.find((x) => x.starts_on <= day)
  return c ? { ...t, commission: c.commission, pct: c.pct, monthly_min: c.monthly_min } : t
}
export type Settings = { free_cash_floor: number; sales_tax_rate: number; remind_to: string; checks: Record<string, unknown> }

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
export const noTable = (e: { code?: string }) => e.code === "42P01" || e.code === "PGRST205"
const nn = (v: unknown) => (v === null || v === undefined ? null : n(v))
export const usd = (v: number | null | undefined, cents = true) => {
  const x = n(v)
  return (x < 0 ? "−" : "") + "$" + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })
}
/** Whole dollars, for averages and chart axes. */
export const dollars = (v: number) => usd(v, false)
export const monthStart = (iso: string) => iso.slice(0, 7) + "-01"
export const monthEnd = (iso: string) => { const d = new Date(monthStart(iso) + "T12:00"); d.setMonth(d.getMonth() + 1); d.setDate(0); return d.toLocaleDateString("en-CA") }
export const addMonths = (iso: string, k: number) => { const d = new Date(monthStart(iso) + "T12:00"); d.setMonth(d.getMonth() + k); return d.toLocaleDateString("en-CA") }
export const monthLabel = (iso: string) => new Date(monthStart(iso) + "T12:00").toLocaleDateString("en-US", { month: "long", year: "numeric" })
export const monthShort = (iso: string) => new Date(monthStart(iso) + "T12:00").toLocaleDateString("en-US", { month: "short" })

// ───────────── Loads ─────────────

export async function listAccounts(): Promise<Account[]> {
  const [{ data: a, error }, { data: b, error: e2 }] = await Promise.all([
    supabase.from("ops_money_accounts").select("*").eq("active", true).in("kind", ["bank", "card", "loan"]).order("sort").order("name"),
    supabase.from("ops_money_balances").select("account_id, as_of, balance, source, updated_at").order("as_of", { ascending: false }).limit(2000),
  ])
  if (error) throw error
  if (e2) throw e2
  const latest = new Map<string, { as_of: string; balance: number; source: string; updated_at: string }>()
  for (const r of b ?? []) if (!latest.has(r.account_id)) latest.set(r.account_id, r)
  return (a ?? []).map((x) => {
    const l = latest.get(x.id)
    return {
      ...x, credit_limit: nn(x.credit_limit), original_amount: nn(x.original_amount),
      balance: l ? n(l.balance) : null, balance_as_of: l?.as_of ?? null, balance_source: l?.source ?? null, balance_updated_at: l?.updated_at ?? null,
    } as Account
  })
}

export async function listCategories(): Promise<MoneyCategory[]> {
  const { data, error } = await supabase.from("ops_money_categories").select("*").order("sort")
  if (error) throw error
  return data as MoneyCategory[]
}

export async function listTxns(from: string, to = "9999-12-31"): Promise<Txn[]> {
  const out: Txn[] = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from("ops_money_txns").select("*").gte("posted_on", from).lte("posted_on", to)
      .order("posted_on", { ascending: false }).order("created_at", { ascending: false }).range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data ?? []).map((t) => ({ ...t, amount: n(t.amount) }) as Txn))
    if ((data ?? []).length < 1000) break
  }
  return out
}

/** The books start here. Older bank lines came in with the first sync and were never sorted. */
export const BOOKS_START = "2026-09-01"
export async function countOld(): Promise<number> {
  const { count, error } = await supabase.from("ops_money_txns").select("id", { count: "exact", head: true }).is("category_id", null).eq("personal", false).lt("posted_on", BOOKS_START)
  if (error) throw error
  return count ?? 0
}
/** Lines from before the books start that still have no category. */
export async function listOld(): Promise<Txn[]> {
  return (await listTxns("2000-01-01", addDays(BOOKS_START, -1))).filter((t) => !t.category_id && !t.personal)
}
/** Receipt id to the account whose charge it matches. */
export async function receiptAccounts(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("ops_money_txns").select("receipt_id, account_id").not("receipt_id", "is", null).order("posted_on", { ascending: false }).limit(1000)
  if (error) throw error
  return new Map((data ?? []).map((t) => [t.receipt_id as string, t.account_id as string]))
}

/** Supabase returns at most 1,000 rows a request, so long ranges are read a page at a time. */
export async function listSales(from: string, to = "9999-12-31"): Promise<SalesDay[]> {
  const out: SalesDay[] = []
  for (let page = 0; page < 50; page++) {
    const { data, error } = await supabase.from("ops_money_sales_daily").select("*").gte("day", from).lte("day", to)
      .order("day").order("machine_id").order("source").range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data ?? []).map((r) => ({ ...r, gross: n(r.gross), tax: n(r.tax), refunds: n(r.refunds), cogs: n(r.cogs) }) as SalesDay))
    if ((data ?? []).length < 1000) break
  }
  return out
}

/** Every sales day and ledger line, for the all-time P&L. */
export async function loadHistory() {
  const [sales, txns] = await Promise.all([listSales("2000-01-01"), listTxns("2000-01-01")])
  return { sales, txns }
}

export type MachineTotals = Omit<MachinePnl, "margin"> & { margin: number | null }

/**
 * Machine results over several months, worked out month by month so each month's venue minimum, monthly
 * fees and go-live day apply as they would in that month. A month before a machine went live adds nothing,
 * not even fees or commission.
 */
export function machinePnlRange(machines: Machine[], sales: SalesDay[], terms: Map<string, Terms>, months: string[], today: string, taxRate: number): MachineTotals[] {
  const cur = monthStart(today)
  const by = new Map<string, MachineTotals>()
  for (const m of machines) by.set(m.id, { machine: m, gross: 0, tax: 0, net: 0, cogs: 0, fees: 0, cardFees: 0, commission: 0, contrib: 0, margin: null, cogsMissing: 0, hasSales: false, live: false, liveFrom: null })
  for (const month of months) {
    const to = month === cur ? today : monthEnd(month)
    for (const r of machinePnl(machines, sales, terms, month, to, taxRate, month !== cur)) {
      const t = by.get(r.machine.id)!
      t.liveFrom = r.liveFrom
      if (!r.live) continue
      t.live = true
      t.hasSales ||= r.hasSales
      for (const k of ["gross", "tax", "net", "cogs", "fees", "cardFees", "commission", "contrib", "cogsMissing"] as const) t[k] += r[k]
    }
  }
  return [...by.values()].map((t) => ({ ...t, margin: t.net > 0 ? t.contrib / t.net : null }))
}

export async function listBills(): Promise<Bill[]> {
  const { data, error } = await supabase.from("ops_money_bills").select("*").eq("active", true).order("next_due")
  if (error) throw error
  return (data ?? []).map((b) => ({ ...b, amount: nn(b.amount) }) as Bill)
}

export async function listTerms(): Promise<Map<string, Terms>> {
  const [{ data, error }, ch] = await Promise.all([
    supabase.from("ops_money_machine_terms").select("*"),
    supabase.from("ops_commission_changes").select("*").order("starts_on", { ascending: false }),
  ])
  if (error) throw error
  // Before the contracts SQL is run that table doesn't exist. Any other failure must show, or the wrong deal would be used.
  if (ch.error && !noTable(ch.error)) throw ch.error
  const changes = ((ch.data ?? []) as CommissionChange[]).map((c) => ({ ...c, pct: n(c.pct), monthly_min: n(c.monthly_min) }))
  return new Map((data ?? []).map((t) => [t.machine_id, { ...t, changes: changes.filter((c) => c.machine_id === t.machine_id), pct: n(t.pct), monthly_min: n(t.monthly_min), processing_pct: n(t.processing_pct), per_order_fee: n(t.per_order_fee), monthly_fee: n(t.monthly_fee), equipment_cost: nn(t.equipment_cost) } as Terms]))
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await supabase.from("ops_money_settings").select("*").maybeSingle()
  if (error) throw error
  return { free_cash_floor: n(data?.free_cash_floor ?? 1500), sales_tax_rate: n(data?.sales_tax_rate ?? 0.089), remind_to: data?.remind_to ?? "", checks: data?.checks ?? {} }
}
export async function saveChecks(checks: Record<string, unknown>) {
  const { error } = await supabase.from("ops_money_settings").update({ checks, updated_at: new Date().toISOString() }).eq("id", true)
  if (error) throw error
}

export async function closedMonths(): Promise<Set<string>> {
  const { data, error } = await supabase.from("ops_money_months").select("month")
  if (error) throw error
  return new Set((data ?? []).map((m) => m.month))
}
export async function closeMonth(month: string, snapshot: unknown, notes?: string) {
  const { error } = await supabase.from("ops_money_months").insert({ month: monthStart(month), snapshot, notes: notes ?? null })
  if (error) throw error
}
export async function reopenMonth(month: string) {
  const { error } = await supabase.from("ops_money_months").delete().eq("month", monthStart(month))
  if (error) throw error
}

export async function listReceipts(): Promise<Receipt[]> {
  const { data, error } = await supabase.from("ops_money_receipts").select("*").order("created_at", { ascending: false }).limit(300)
  if (error) throw error
  return (data ?? []).map((r) => ({ ...r, total: nn(r.total), tax: nn(r.tax), personal_amount: n(r.personal_amount) }) as Receipt)
}
export async function listStatements(): Promise<Statement[]> {
  const { data, error } = await supabase.from("ops_money_statements").select("*").order("created_at", { ascending: false }).limit(100)
  if (error) throw error
  return (data ?? []).map((s) => ({ ...s, closing_balance: nn(s.closing_balance) }) as Statement)
}

/** Everything waiting to be checked off. null = the files SQL hasn't been run yet. */
export async function listUpdates(): Promise<Update[] | null> {
  const { data, error } = await supabase.from("ops_money_updates").select("*").is("checked_at", null).order("created_at", { ascending: false }).order("id").limit(1000)
  if (error) { if (noTable(error)) return null; throw error }
  return (data ?? []).map((u) => ({ ...u, amount: nn(u.amount) }) as Update)
}

export async function listBillPayments(from = addDays(today(), -60)): Promise<BillPayment[]> {
  const { data, error } = await supabase.from("ops_money_bill_payments").select("bill_id, due_on, paid_on, amount, txn_id, ops_money_bills(*)").gte("paid_on", from).order("paid_on", { ascending: false })
  if (error) throw error
  return (data as unknown as (Omit<BillPayment, "bill"> & { ops_money_bills: Bill | null })[]).map(({ ops_money_bills: b, ...p }) => ({ ...p, amount: nn(p.amount), bill: b && { ...b, amount: nn(b.amount) } }))
}

/** Which machines each commission bill pays for, and the statements already locked for it. */
export type Deal = { name: string; bill_id: string; machine_ids: string[]; locked: { month: string; amount: number }[] }
async function listDeals(): Promise<Deal[]> {
  const [c, st] = await Promise.all([
    supabase.from("ops_contracts").select("id, name, bill_id, ops_contract_accounts(account_id, ops_accounts(ops_account_machines(machine_id)))").not("bill_id", "is", null),
    supabase.from("ops_venue_statements").select("contract_id, period_start, period_end, amount").eq("status", "locked").gte("period_end", addDays(today(), -120)),
  ])
  if (c.error) { if (noTable(c.error)) return []; throw c.error }
  if (st.error) throw st.error
  type Row = { id: string; name: string; bill_id: string; ops_contract_accounts: { ops_accounts: { ops_account_machines: { machine_id: string }[] } | null }[] }
  return (c.data as unknown as Row[]).map((x) => ({
    name: x.name, bill_id: x.bill_id, machine_ids: x.ops_contract_accounts.flatMap((a) => a.ops_accounts?.ops_account_machines.map((m) => m.machine_id) ?? []),
    locked: (st.data ?? []).filter((v) => v.contract_id === x.id && v.amount !== null && v.period_start.slice(0, 7) === v.period_end.slice(0, 7)).map((v) => ({ month: monthStart(v.period_start), amount: n(v.amount) })),
  }))
}

/** Everything the Money pages and Home need, in one go. */
export async function loadMoney() {
  const t = today()
  const from = addDays(t, -120)
  const [accounts, txns, sales, bills, terms, settings, machines, receipts, statements, cats, updates, payments, deals] = await Promise.all([
    listAccounts(), listTxns(from), listSales(addMonths(t, -4)), listBills(), listTerms(), getSettings(), listMachines("all"),
    listReceipts(), listStatements(), listCategories(), listUpdates(), listBillPayments(), listDeals(),
  ])
  // Owner-set go-live days (e.g. a venue's terms start before its first real sale).
  const liveFrom = (settings.checks.live_from ?? {}) as Record<string, string>
  for (const [id, day] of Object.entries(liveFrom)) {
    const t = terms.get(id)
    terms.set(id, { ...(t ?? { machine_id: id, commission: "none", pct: 0, monthly_min: 0, processing_pct: 0, per_order_fee: 0, monthly_fee: 0, equipment_cost: null, notes: null }), live_from: day })
  }
  const investors = readInvestors(settings)
  if (investors) for (let i = bills.length - 1; i >= 0; i--) if (bills[i].kind === "investor") bills.splice(i, 1)
  await amountsFromSales({ bills, machines, sales, terms, deals, rate: settings.sales_tax_rate })
  const marked = await autoPayFromCharges(bills, txns, accounts, updates)
  if (marked.length) {
    // Keep the last 20, for the "marked paid from Mercury" notice on Home and Money.
    const prev = Array.isArray(settings.checks.auto_paid) ? (settings.checks.auto_paid as AutoPaid[]) : []
    settings.checks = { ...settings.checks, auto_paid: [...marked, ...prev].slice(0, 20) }
    await saveChecks(settings.checks).catch(() => null)
  }
  const { held, landed } = heldPayments({ payments, txns, accounts, checks: settings.checks })
  return { accounts, txns, sales, bills, terms, settings, machines, receipts, statements, cats, updates: updates ?? [], filesReady: updates !== null, payments, deals, held, landed, investors, ...await teamPay() }
}

/** The month a bill on `due` pays for: sales tax and commissions are paid the month after. */
const coveredMonth = (due: string) => addMonths(due, -1)
const daysIn = (month: string) => daysBetween(monthStart(month), monthEnd(month)) + 1

type SalesSide = { machines: Machine[]; sales: SalesDay[]; terms: Map<string, Terms>; rate: number }
/** A finished month is exact. This month, or one ahead, is the pace so far (or last month's while it's young), never under the minimums. */
function monthAmount(x: SalesSide, month: string, ids: Set<string> | null, pick: "tax" | "commission") {
  const t = today()
  const ms = x.machines.filter((m) => !ids || ids.has(m.id))
  const sum = (m: string, to: string, full: boolean) => machinePnl(ms, x.sales, x.terms, m, to, x.rate, full).reduce((s, r) => s + r[pick], 0)
  const cur = monthStart(t)
  if (month < cur) return sum(month, monthEnd(month), true)
  const gone = daysBetween(cur, t) + 1
  const last = addMonths(cur, -1)
  const paceSales = gone >= 10 ? sum(cur, t, false) * daysIn(cur) / gone : sum(last, monthEnd(last), true)
  return Math.max(paceSales, sum(cur, monthEnd(cur), true))
}
const cents = (v: number) => Math.round(v * 100) / 100

/**
 * Sales tax and commission bills follow sales instead of a typed amount. When the month they cover has ended the
 * amount is saved too, so the reminder email says the same thing. A locked venue statement always wins.
 */
async function amountsFromSales(x: SalesSide & { bills: Bill[]; deals: Deal[] }) {
  if (!x.sales.length) return
  const cur = monthStart(today())
  for (const b of x.bills) {
    if (!b.active || b.repeat !== "monthly" || (b.kind !== "tax" && b.kind !== "commission")) continue
    const month = coveredMonth(b.next_due)
    const deal = x.deals.find((c) => c.bill_id === b.id)
    if (b.kind === "commission" && !deal) continue
    // Sales are loaded four months back; anything older keeps its typed amount.
    if (month < addMonths(cur, -3)) continue
    const locked = deal?.locked.find((l) => l.month === month)
    const amount = cents(locked ? locked.amount : monthAmount(x, month, deal ? new Set(deal.machine_ids) : null, b.kind))
    const over = month < cur
    const was = b.amount
    b.amount = amount; b.amount_is_estimate = !over; b.live = over ? "sales" : "pace"
    if (over && (was === null || Math.abs(was - amount) >= 0.01)) await supabase.from("ops_money_bills").update({ amount }).eq("id", b.id)
  }
}

export type AutoPaid = { bill_id: string; name: string; due_on: string; paid_on: string; amount: number; at: string }

const billWords = (x: string) => x.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length > 1 && !["card", "statement", "minimum", "autopay", "in", "full", "pay", "the", "bank"].includes(w))
/** A card payment in the bank that names this bill's card, whatever its amount. */
const isCardPayment = (b: Bill, x: Txn) => b.kind === "card" && x.category_id === "card_payment" && billWords(b.name).some((w) => ` ${x.description.toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `.includes(` ${w} `))

/**
 * Bills whose charge has already shown up in the synced ledger (same account, within 3% of the amount,
 * from 12 days before the due day to 3 days after) are marked paid and moved to their next due date, so a
 * charge that lands early stops showing as upcoming. A card autopay with a guessed amount is matched by its
 * name instead. Changes the list in place and returns what it marked; a failed write leaves that bill as it was.
 */
async function autoPayFromCharges(bills: Bill[], txns: Txn[], accounts: Account[], updates: Update[] | null): Promise<AutoPaid[]> {
  const t = today()
  const out: AutoPaid[] = []
  for (const b of bills) {
    if (!b.active || !b.amount || !b.account_id) continue
    const amt = b.amount
    const hit = txns.find((x) => x.account_id === b.account_id && x.amount < 0 && x.posted_on <= t
      && x.posted_on >= addDays(b.next_due, -12) && x.posted_on <= addDays(b.next_due, 3)
      && (Math.abs(-x.amount - amt) <= Math.max(1, amt * 0.03) || (b.autopay && b.amount_is_estimate && x.posted_on >= addDays(b.next_due, -4) && isCardPayment(b, x))))
    if (!hit) continue
    const next = nextDue(b)
    const due = b.next_due
    const { error } = await supabase.from("ops_money_bill_payments").upsert({ bill_id: b.id, due_on: due, paid_on: hit.posted_on, amount: -hit.amount, txn_id: hit.id }, { onConflict: "bill_id,due_on" })
    if (error) continue
    const { error: e2 } = await supabase.from("ops_money_bills").update(next ? { next_due: next } : { active: false }).eq("id", b.id).eq("next_due", due)
    if (e2) continue
    if (next) b.next_due = next
    else b.active = false
    out.push({ bill_id: b.id, name: b.name, due_on: due, paid_on: hit.posted_on, amount: -hit.amount, at: new Date().toISOString() })
    if (updates && Math.abs(-hit.amount - amt) >= 0.01) {
      const row = { account_id: b.account_id, bill_id: b.id, txn_id: hit.id, kind: "bill", title: `${b.name}, ${shortDate(hit.posted_on)}`, note: `Paid from ${accounts.find((a) => a.id === b.account_id)?.name ?? "the bank"}. Ops expected a different amount`, before: usd(amt), after: usd(-hit.amount), amount: -hit.amount, needs: false }
      const { data } = await supabase.from("ops_money_updates").insert(row).select("*").single()
      if (data) updates.unshift(data as Update)
    }
  }
  return out
}

export type Held = BillPayment & { name: string; key: string }
/** Bills marked paid that the bank hasn't shown yet, like a mailed check. The money is spent, so it stays held until it clears. */
function heldPayments(x: { payments: BillPayment[]; txns: Txn[]; accounts: Account[]; checks: Record<string, unknown> }): { held: Held[]; landed: Record<string, string> } {
  const cleared = new Set(Array.isArray(x.checks.cleared) ? (x.checks.cleared as string[]) : [])
  const bank = new Set(x.accounts.filter((a) => a.kind === "bank" && !a.is_personal).map((a) => a.id))
  const used = new Set<string>()
  const out: Held[] = []
  // When each payment showed up in the bank or on its card.
  const landed: Record<string, string> = {}
  for (const p of x.payments) {
    const b = p.bill
    const key = `${p.bill_id}:${p.due_on}`
    if (p.txn_id) landed[key] = x.txns.find((t) => t.id === p.txn_id)?.posted_on ?? p.paid_on
    else if (b && p.amount && b.account_id && !bank.has(b.account_id)) {
      const amt = p.amount
      const hit = x.txns.find((t) => !used.has(t.id) && t.account_id === b.account_id && t.amount < 0 && t.posted_on >= addDays(p.due_on, -12) && t.posted_on <= addDays(p.due_on, 3) && Math.abs(-t.amount - amt) <= Math.max(1, amt * 0.03))
      if (hit) { used.add(hit.id); landed[key] = hit.posted_on }
    }
    if (!b || !p.amount || p.txn_id || cleared.has(key) || !b.account_id || !bank.has(b.account_id)) continue
    const amt = p.amount
    const hit = x.txns.find((t) => !used.has(t.id) && bank.has(t.account_id) && t.amount < 0 && t.posted_on >= addDays(p.paid_on, -12)
      && (Math.abs(-t.amount - amt) < 0.01
        // Autopays and tax payments post for a slightly different amount, or in two parts.
        || (Math.abs(daysBetween(p.paid_on, t.posted_on)) <= 5 && (isCardPayment(b, t) || (b.kind === "tax" && t.category_id === "sales_tax") || (b.autopay && Math.abs(-t.amount - amt) <= amt * 0.03)))))
    if (hit) { used.add(hit.id); landed[key] = hit.posted_on; continue }
    out.push({ ...p, name: b.name, key })
  }
  return { held: out, landed }
}
export async function markCleared(d: MoneyData, h: Held) {
  const now = Array.isArray(d.settings.checks.cleared) ? (d.settings.checks.cleared as string[]) : []
  await saveChecks({ ...d.settings.checks, cleared: [h.key, ...now].slice(0, 60) })
}

/** Restocker pay, from Trips. The owner pays it in cash or Venmo and takes the money back as an owner draw,
 *  so the bank never shows it as a cost: each trip is one here, on the day of the trip. The owner's own trips are never owed.
 *  Still owed: unpaid trips from the last 60 days. Older ones are from before the tracker and are settled or stale. */
async function teamPay(): Promise<{ teamOwed: number; teamPay: Txn[] }> {
  const { data, error } = await supabase.from("ops_trips").select("id, trip_date, owed, paid_at, ops_members(role)").is("archived_at", null).gt("owed", 0).order("trip_date", { ascending: false }).limit(1000)
  if (error) return { teamOwed: 0, teamPay: [] }
  const rows = (data ?? []).filter((r) => (r.ops_members as { role?: string } | null)?.role !== "owner")
  const recent = addDays(today(), -60)
  return {
    teamOwed: rows.filter((r) => !r.paid_at && r.trip_date >= recent).reduce((s, r) => s + n(r.owed), 0),
    teamPay: rows.filter((r) => r.paid_at || r.trip_date >= recent).map((r) => ({
      id: `trip-${r.id}`, account_id: "", posted_on: r.trip_date, description: r.paid_at ? "Restock trip" : "Restock trip, not paid yet", counterparty: null, amount: -n(r.owed),
      category_id: LABOR, machine_id: null, personal: false, pending: false, source: "trips", receipt_id: null, notes: null,
    })),
  }
}
const LABOR = "labor"
/** The ledger plus restocker pay. In a month where the ledger has its own labor lines, those are used instead, so nothing counts twice. */
export function costLines(d: Pick<MoneyData, "txns" | "teamPay">): Txn[] {
  const inLedger = new Set(d.txns.filter((x) => x.category_id === LABOR && !x.personal).map((x) => monthStart(x.posted_on)))
  return [...d.txns, ...d.teamPay.filter((x) => !inLedger.has(monthStart(x.posted_on)))]
}
export type MoneyData = Awaited<ReturnType<typeof loadMoney>>

// ───────────── Writes ─────────────

export async function syncNow(days?: number) {
  return callFunction<{ mercury?: { error?: string; skipped?: string; added?: number }; haha?: { error?: string; skipped?: string }; vtm?: { error?: string; skipped?: string } }>("money-sync", { mode: "sync", ...(days ? { days } : {}) })
}

export async function upload(folder: string, file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || (file.type === "application/pdf" ? "pdf" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "")
  const path = `${folder}/${today()}-${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(MONEY_BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (error) throw error
  return path
}

/** Puts a receipt on a ledger line right away. Reading it comes after, so a bad photo still stays attached. */
export async function attachReceipt(t: Txn, file: File): Promise<string> {
  const path = await upload("receipts", file)
  const { data, error } = await supabase.from("ops_money_receipts").insert({ storage_path: path, media_type: file.type || null, file_name: file.name.slice(0, 200), via: "upload", status: "reading", txn_id: t.id, category_id: t.category_id }).select("id").single()
  if (error) { await supabase.storage.from(MONEY_BUCKET).remove([path]).catch(() => null); throw error }
  const { error: e2 } = await supabase.from("ops_money_txns").update({ receipt_id: data.id }).eq("id", t.id)
  if (e2) { await supabase.from("ops_money_receipts").delete().eq("id", data.id); await supabase.storage.from(MONEY_BUCKET).remove([path]).catch(() => null); throw e2 }
  return data.id as string
}
/** Links a receipt that's already in the books to a ledger line. */
export async function linkReceipt(t: Txn, r: Receipt) {
  const { error } = await supabase.from("ops_money_txns").update({ receipt_id: r.id, ...(!t.category_id && r.category_id ? { category_id: r.category_id, personal: r.category_id === "owner_draw" } : {}) }).eq("id", t.id)
  if (error) throw error
  const { error: e2 } = await supabase.from("ops_money_receipts").update({ txn_id: t.id }).eq("id", r.id)
  if (e2) throw e2
}

export const rereadReceipt = (id: string, products: Product[]) =>
  callFunction("money-ai", { mode: "receipt", id, products: products.map((p) => p.name) })

export async function receiptUrl(path: string) {
  const { data } = await supabase.storage.from(MONEY_BUCKET).createSignedUrl(path, 600)
  return data?.signedUrl ?? null
}

/**
 * Confirms a receipt: links it to its ledger line, sets the category there, splits off
 * the personal part as an owner draw line, and adds stock lines to Stock when asked.
 */
export async function confirmReceipt(r: Receipt, opts: { txn_id: string | null; category_id: string | null; lines: ReceiptLine[]; addStock: boolean; products: Product[] }) {
  const personal = opts.lines.filter((l) => l.type === "personal").reduce((s, l) => s + n(l.amount), 0)
  const sub = opts.lines.reduce((s, l) => s + n(l.amount), 0)
  const personalWithTax = Math.round((sub > 0 && r.tax ? personal * (1 + n(r.tax) / sub) : personal) * 100) / 100
  const allPersonal = sub > 0 && personal >= sub - 0.01
  // Moved to another line, or off one: the old line lets go of it.
  if (r.txn_id && r.txn_id !== opts.txn_id) {
    const { error } = await supabase.from("ops_money_txns").update({ receipt_id: null }).eq("receipt_id", r.id)
    if (error) throw error
  }
  if (opts.txn_id) {
    const { error } = await supabase.from("ops_money_txns").update({
      receipt_id: r.id, category_id: allPersonal ? "owner_draw" : opts.category_id, personal: allPersonal,
      notes: personalWithTax > 0 && !allPersonal ? `Includes ${usd(personalWithTax, true)} personal (receipt split)` : null,
    }).eq("id", opts.txn_id)
    if (error) throw error
  }
  let stockAdded: string | null = null
  if (opts.addStock) {
    const stock = opts.lines.filter((l) => l.type === "stock")
    if (stock.length) { await addStockFromLines(stock, r.receipt_date ?? today(), r.storage_path, opts.products); stockAdded = new Date().toISOString() }
  }
  const { error } = await supabase.from("ops_money_receipts").update({
    txn_id: opts.txn_id, category_id: allPersonal ? "owner_draw" : opts.category_id, lines: opts.lines, personal_amount: personalWithTax,
    status: allPersonal ? "personal" : "done", ...(stockAdded ? { stock_added_at: stockAdded } : {}),
  }).eq("id", r.id)
  if (error) throw error
}

/** Units in one pack on a receipt line: the AI's read, else "24pk" / "48 ct" / "18 pack" in the name. */
function packSize(l: ReceiptLine): number | null {
  const ai = Number(l.units_per_pack)
  if (Number.isInteger(ai) && ai > 0 && ai <= 1000) return ai
  const m = l.name.match(/(\d{1,4})\s*-?\s*(pk|pack|ct|count)\b/i)
  const n = m ? Number(m[1]) : NaN
  return n > 0 && n <= 1000 ? n : null
}

async function addStockFromLines(lines: ReceiptLine[], purchased: string, receipt_path: string | null, products: Product[]) {
  const known = new Map(products.map((p) => [p.name.toLowerCase(), p]))
  const rows = []
  for (const l of lines) {
    const name = (l.matched_product ?? l.name).trim()
    let prod = known.get(name.toLowerCase()) ?? null
    if (!prod) {
      const { data, error } = await supabase.from("ops_products").upsert({ name, category: l.category, shelf_life_days: l.shelf_life_days }, { onConflict: "name" })
        .select("id, name, category, haha_product_id, shelf_life_days").single()
      if (error) throw error
      prod = data as Product
      known.set(name.toLowerCase(), prod)
    }
    // Storage counts single units: save the case size from the receipt when the product has none yet.
    const per = packSize(l)
    if (per && per > 1) await supabase.from("ops_products").update({ case_units: per }).eq("id", prod.id).is("case_units", null)
    const shelf = prod.shelf_life_days ?? l.shelf_life_days
    rows.push({
      product_id: prod.id, qty: Math.max(1, Math.round(n(l.qty))), purchased_on: purchased, location: "storage", receipt_path: null,
      expires_on: shelf ? addDays(purchased, shelf) : null, expiry_is_estimate: !!shelf,
    })
  }
  void receipt_path // the receipt itself lives in ops-money (owner only), not in the team photo bucket
  if (rows.length) { const { error } = await supabase.from("ops_stock_items").insert(rows); if (error) throw error }
}

export async function deleteReceipt(r: Receipt) {
  if (r.storage_path) await supabase.storage.from(MONEY_BUCKET).remove([r.storage_path])
  const { error } = await supabase.from("ops_money_receipts").delete().eq("id", r.id)
  if (error) throw error
}

// ───────────── Dropped files ─────────────

/** HaHa and VTM sales come in every hour, so their spreadsheets add nothing. */
export const isSalesExport = (f: File) => /\.(xlsx|xls)$/i.test(f.name) && /haha|vtm|vape/i.test(f.name)
export const isSheet = (f: File) => /\.(xlsx|xls)$/i.test(f.name)

export type Filed = { result: "filed"; added: number; updates: number } | { result: "receipt"; receipt_id: string } | { result: "ask"; reason: string } | { result: "read"; as_of: string }

/** Uploads one file and saves its row, so leaving the page doesn't lose it. Returns the row's id. */
export async function dropFile(file: File): Promise<string> {
  const path = await upload("statements", file)
  const { data, error } = await supabase.from("ops_money_statements").insert({ storage_path: path, file_name: file.name.slice(0, 200), status: "reading" }).select("id").single()
  if (error) { await supabase.storage.from(MONEY_BUCKET).remove([path]).catch(() => null); throw error }
  return data.id as string
}
/** Reads a dropped file without filing it yet. Receipts are finished here. */
export const readFile = (id: string, products: Product[]) => callFunction<Filed>("money-ai", { mode: "file", id, hold: true, products: products.map((p) => p.name) })
/** Files one that ops wasn't sure about: under an account, or as a receipt. */
export const fileTo = (id: string, to: { account_id?: string | null; as?: "receipt"; products?: Product[] } = {}) =>
  callFunction<Filed>("money-ai", { mode: "file_to", id, ...(to.account_id ? { account_id: to.account_id } : {}), ...(to.as ? { as: to.as } : {}), products: (to.products ?? []).map((p) => p.name) })

export async function removeFile(s: Statement) {
  const { error } = await supabase.from("ops_money_statements").delete().eq("id", s.id)
  if (error) throw error
  await supabase.storage.from(MONEY_BUCKET).remove([s.storage_path]).catch(() => null)
}

/** Checks updates off the list. Nothing else changes: they were already in the books. */
export async function checkOff(ids: string[], on = true) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from("ops_money_updates").update({ checked_at: on ? new Date().toISOString() : null }).in("id", ids.slice(i, i + 100))
    if (error) throw error
  }
}
export async function deleteTxn(id: string) {
  const { error } = await supabase.from("ops_money_txns").delete().eq("id", id)
  if (error) throw error
}
export async function setReceiptAccount(ids: string[], account_id: string) {
  const { error } = await supabase.from("ops_money_receipts").update({ account_id }).in("id", ids)
  if (error) throw error
}

export async function updateTxn(id: string, patch: Partial<Pick<Txn, "category_id" | "personal" | "notes" | "machine_id" | "description" | "amount" | "account_id" | "posted_on">>) {
  const { error } = await supabase.from("ops_money_txns").update(patch).eq("id", id)
  if (error) throw error
}
export async function addTxn(t: { account_id: string; posted_on: string; description: string; amount: number; category_id: string | null }) {
  const { error } = await supabase.from("ops_money_txns").insert({ ...t, source: "manual" })
  if (error) throw error
}
export async function setBalance(account_id: string, balance: number, as_of = today()) {
  const { error } = await supabase.from("ops_money_balances").upsert({ account_id, as_of, balance, source: "manual", updated_at: new Date().toISOString() })
  if (error) throw error
}

export const nextDue = (b: Pick<Bill, "next_due" | "repeat"> & { kind?: BillKind }) => dueAfter(b.next_due, b.repeat, b.kind)

/** Records a payment and moves the bill to its next due date (or retires a one-off). */
export async function payBill(b: Bill, amount: number | null) {
  const { error } = await supabase.from("ops_money_bill_payments").upsert({ bill_id: b.id, due_on: b.next_due, paid_on: today(), amount }, { onConflict: "bill_id,due_on" })
  if (error) throw error
  const next = nextDue(b)
  const { error: e2 } = await supabase.from("ops_money_bills").update(next ? { next_due: next } : { active: false }).eq("id", b.id)
  if (e2) throw e2
}
export async function undoPayBill(b: Bill) {
  await supabase.from("ops_money_bill_payments").delete().eq("bill_id", b.id).eq("due_on", b.next_due)
  const { error } = await supabase.from("ops_money_bills").update({ next_due: b.next_due, active: true }).eq("id", b.id)
  if (error) throw error
}
export async function saveBill(b: Partial<Bill> & { name: string; next_due: string }) {
  const row = { ...b }
  delete row.live
  const { error } = b.id ? await supabase.from("ops_money_bills").update(row).eq("id", b.id) : await supabase.from("ops_money_bills").insert(row)
  if (error) throw error
}

// ───────────── Sums ─────────────

export type MachinePnl = {
  machine: Machine; gross: number; tax: number; net: number; cogs: number; fees: number; /** The part of fees charged on each sale. */ cardFees: number; commission: number; contrib: number
  margin: number | null; cogsMissing: number; hasSales: boolean
  /** False when the machine hadn't made a real sale by the end of the period: shown greyed, left out of totals. */
  live: boolean; liveFrom: string | null
}

/** First day each machine made a real sale (over $1, so test vends don't count). */
export const firstSales = (sales: SalesDay[]) => {
  const first = new Map<string, string>()
  for (const s of sales) if (s.gross > 1 && (!first.has(s.machine_id) || s.day < first.get(s.machine_id)!)) first.set(s.machine_id, s.day)
  return first
}

/** Profit per machine for the days in [from, to], with each venue's terms applied.
 *  A machine counts only from its first real sale: monthly minimums and fees are prorated from that day,
 *  and a machine that wasn't live yet comes back with zeros and live: false. */
export function machinePnl(machines: Machine[], sales: SalesDay[], terms: Map<string, Terms>, from: string, to: string, taxRate: number, fullMonth: boolean): MachinePnl[] {
  const first = firstSales(sales)
  return machines.map((m) => {
    const liveFrom = terms.get(m.id)?.live_from ?? first.get(m.id) ?? null
    const live = !!liveFrom && liveFrom <= to
    // Test vends before the go-live day don't count.
    const rows = live ? sales.filter((s) => s.machine_id === m.id && s.day >= from && s.day <= to && s.day >= liveFrom!) : []
    const gross = rows.reduce((s, r) => s + r.gross, 0)
    // VTM rows may not carry tax; estimate it from the sales tax rate.
    const tax = rows.reduce((s, r) => s + (r.tax || (r.source === "vtm" ? r.gross - r.gross / (1 + taxRate) : 0)), 0)
    const net = gross - tax
    const cogs = rows.reduce((s, r) => s + r.cogs, 0)
    const base = terms.get(m.id)
    const t = base && termsOn(base, to)
    // Share of a month the period covers, counted from the day the machine went live.
    const start = live && liveFrom! > from ? liveFrom! : from
    const end = fullMonth ? monthEnd(to) : to
    // Calendar days live over days in that month: Brewhouse L5P live Dec 5 owes 27/31 of its $250 minimum for December.
    // Part of a month (this month so far) accrues only the days up to today.
    const share = !live ? 0 : fullMonth && start === from ? 1 : Math.min(1, (daysBetween(start, end) + 1) / (daysBetween(monthStart(end), monthEnd(end)) + 1))
    // Card processing (Nayax, HaHa) is charged on the full amount paid, plus a per-order fee.
    const orders = rows.reduce((s, r) => s + (r.orders ?? 0), 0)
    const cardFees = live ? gross * (t?.processing_pct ?? 0) + orders * (t?.per_order_fee ?? 0) : 0
    const fees = cardFees + (live ? (t?.monthly_fee ?? 0) * share : 0)
    const profit = net - cogs - fees
    // A venue's share is of net profit as the contracts define it: sales less tax, goods and card processing.
    // Our own monthly machine fee can't come off first.
    const venueProfit = net - cogs - cardFees
    let commission = 0
    if (t?.commission === "pct_net_sales") commission = t.pct * net
    if (t?.commission === "pct_profit") commission = Math.max(0, t.pct * venueProfit)
    if (t?.commission === "pct_profit_min") commission = Math.max(t.pct * venueProfit, t.monthly_min * share)
    const contrib = profit - commission
    return {
      machine: m, gross, tax, net, cogs, fees, cardFees, commission, contrib, margin: net > 0 ? contrib / net : null,
      cogsMissing: rows.reduce((s, r) => s + r.cogs_missing_units, 0), hasSales: rows.length > 0, live, liveFrom,
    }
  })
}

export const catKind = (cats: MoneyCategory[]) => new Map(cats.map((c) => [c.id, c.kind]))

/** Business costs in the ledger for [from, to] that aren't goods, loans or transfers. A refund comes off its category. */
export function expensesBetween(txns: Txn[], cats: MoneyCategory[], from: string, to: string) {
  const kind = catKind(cats)
  const label = new Map(cats.map((c) => [c.id, c.label]))
  const by = new Map<string, number>()
  for (const t of txns) {
    if (t.posted_on < from || t.posted_on > to || t.personal) continue
    if (!t.category_id || kind.get(t.category_id) !== "expense") continue
    by.set(t.category_id, (by.get(t.category_id) ?? 0) - t.amount)
  }
  return [...by].map(([id, amount]) => ({ id, label: label.get(id) ?? id, amount })).sort((a, b) => b.amount - a.amount)
}

/** The floor in force on a day. Changes ahead are set in Plan rules. */
export const DEFAULT_STEPS = [{ from: "2027-02-01", floor: 2500 }]
export function floorOn(settings: Settings, day: string) {
  const steps = (settings.checks.plan as { steps?: { from: string; floor: number }[] } | undefined)?.steps ?? DEFAULT_STEPS
  let f = settings.free_cash_floor
  for (const s of [...steps].sort((a, b) => a.from.localeCompare(b.from))) if (s.from <= day) f = s.floor
  return f
}

/** Paid from a card, so it reaches the bank inside that card's bill. */
export const onCard = (d: Pick<MoneyData, "accounts">, b: Bill) => d.accounts.find((a) => a.id === b.account_id)?.kind === "card"
const ownMoney = ["tax", "commission", "investor"]

/**
 * The one set of figures every page uses:
 *   in Mercury, less what isn't yours yet (sales tax, commissions, investor pool, team pay, payments that
 *   haven't cleared) = free cash. Less the bills due in the next 14 days and the floor = safe to spend.
 */
export function overview(d: MoneyData) {
  const t = today()
  const banks = d.accounts.filter((a) => a.kind === "bank" && !a.is_personal)
  const cash = banks.reduce((s, a) => s + (a.balance ?? 0), 0)
  const cards = d.accounts.filter((a) => a.kind === "card" && a.credit_limit)
  const cardUsed = cards.reduce((s, a) => s + (a.balance ?? 0), 0)
  const cardLimit = cards.reduce((s, a) => s + (a.credit_limit ?? 0), 0)
  const debt = d.accounts.filter((a) => a.kind === "card" || a.kind === "loan").reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)

  // Sales tax still to file: from the month the next sales tax bill covers, to today.
  const taxBill = d.bills.filter((b) => b.active && b.kind === "tax").sort((a, b) => a.next_due.localeCompare(b.next_due))[0]
  const taxFrom = taxBill ? [coveredMonth(taxBill.next_due), monthStart(t)].sort()[0] : monthStart(t)
  const salesTax = machinePnl(d.machines, d.sales, d.terms, taxFrom, t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.tax, 0)
  // Commissions: each finished month's bill that isn't paid, plus what this month's sales have earned so far.
  const commBills = d.bills.filter((b) => b.active && b.kind === "commission")
  const commDue = commBills.filter((b) => coveredMonth(b.next_due) < monthStart(t))
  const commSoFar = machinePnl(d.machines, d.sales, d.terms, monthStart(t), t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.commission, 0)
  const commissions = commDue.reduce((s, b) => s + (b.amount ?? 0), 0) + commSoFar
  // With the Investors tab set up, this is what the reports say is owed. Before that, the typed bill.
  const investorPool = d.investors ? investorOwed(d).reduce((s, x) => s + x.amount, 0) : d.bills.filter((b) => b.active && b.kind === "investor" && b.next_due <= addDays(t, 31)).reduce((s, b) => s + (b.amount ?? 0), 0)
  const teamOwed = d.teamOwed ?? 0
  const held = d.held.reduce((s, h) => s + (h.amount ?? 0), 0)
  const setAside = salesTax + commissions + investorPool + teamOwed + held
  const free = cash - setAside
  // Due in the next 14 days and paid from the bank. Tax, commissions and the pool are already out above.
  const soon = d.bills.filter((b) => b.active && b.amount && b.next_due <= addDays(t, 14) && !ownMoney.includes(b.kind) && !onCard(d, b)).sort((a, b) => a.next_due.localeCompare(b.next_due))
  const billsSoon = soon.reduce((s, b) => s + (b.amount ?? 0), 0)
  const floor = floorOn(d.settings, t)
  const cardOwed = d.accounts.filter((a) => a.kind === "card" && !a.is_personal && !(a.ends_on && a.ends_on > t)).reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)
  const lastSync = banks.map((a) => a.balance_updated_at).filter(Boolean).sort().pop() ?? null
  return { cash, cardUsed, cardLimit, cardPct: cardLimit ? cardUsed / cardLimit : null, debt, salesTax, commDue, commSoFar, commissions, investorPool, teamOwed, held, cardOwed, soon, billsSoon, setAside, free, floor, safe: free - billsSoon - floor, lastSync, taxFrom }
}

/** Where a balance came from, in words: "Screenshot or statement, Jan 1". */
export const sourceText = (a: Account) => a.balance === null ? "No balance yet"
  : a.balance_source === "mercury" ? `Bank, ${a.balance_updated_at ? when(a.balance_updated_at) : shortDate(a.balance_as_of!)}`
  : `${a.balance_source === "statement" ? "From a file" : "Typed"}, ${a.balance_as_of ? shortDate(a.balance_as_of) : ""}`

export type Due = Bill & { days: number; overdue: boolean }
export const dueSoon = (bills: Bill[], within = 30): Due[] => {
  const t = today()
  return bills.filter((b) => b.next_due <= addDays(t, within)).map((b) => ({ ...b, days: daysBetween(t, b.next_due), overdue: b.next_due < t }))
}

/** Lines that need the owner: no category, or a cost over $25 with no receipt. */
export function needsAttention(txns: Txn[], cats: MoneyCategory[]) {
  const kind = catKind(cats)
  return txns.filter((t) => !t.pending && (
    !t.category_id ||
    (t.amount <= -25 && !t.receipt_id && !t.personal && ["cogs", "expense", "equipment"].includes(kind.get(t.category_id) ?? ""))
  ))
}

/** Cards whose balance is older than 35 days: nothing live feeds them, so they need a fresh file. */
export function staleCards(accounts: Account[]) {
  const t = today()
  return accounts.filter((a) => a.feed === "statement" && a.kind === "card" && (!a.balance_as_of || daysBetween(a.balance_as_of, t) > 35))
}

export type NeedIcon = "alert" | "wallet" | "receipt" | "receipt-bad" | "file" | "file-muted" | "calendar" | "paid"

export function moneyNeeds(d: MoneyData) {
  const o = overview(d)
  const items: { key: string; icon: NeedIcon; title: string; sub: string; to: string; action: string; urgent?: boolean }[] = []
  // Bills the last sync found already charged: shown for 3 days, so a wrong match can be undone on Bills.
  const auto = Array.isArray(d.settings.checks.auto_paid) ? (d.settings.checks.auto_paid as AutoPaid[]) : []
  for (const a of auto.filter((x) => Date.now() - new Date(x.at).getTime() < 3 * 864e5)) {
    items.push({ key: `auto-${a.bill_id}-${a.due_on}`, icon: "paid", title: `${a.name} marked paid`, sub: `Found the ${usd(a.amount, true)} charge from ${shortDate(a.paid_on)} in the ledger · next one moved ahead`, to: "/money/bills", action: "Check" })
  }
  for (const b of dueSoon(d.bills, 3)) {
    items.push({ key: `bill-${b.id}`, icon: "alert", urgent: true,
      title: b.overdue ? `${b.name} is overdue` : b.days === 0 ? `${b.name} is due today` : `${b.name} due ${b.days === 1 ? "tomorrow" : `in ${b.days} days`}`,
      sub: `${b.amount ? usd(b.amount, true) : "Amount not set"} · ${longDate(b.next_due)}${b.autopay ? " · autopay" : ""}`, to: "/money/bills", action: "Open" })
  }
  const hasBank = d.accounts.some((a) => a.kind === "bank" && a.balance !== null)
  if (hasBank && o.free < o.floor) items.push({ key: "floor", icon: "wallet", urgent: true, title: "Free cash is under your floor", sub: `${usd(o.free)} free, and your floor is ${usd(o.floor)}`, to: "/money", action: "See" })
  const toCheck = d.receipts.filter((r) => r.status === "review")
  if (toCheck.length) items.push({ key: "receipts", icon: "receipt", title: `${toCheck.length} receipt${toCheck.length === 1 ? "" : "s"} to check`, sub: toCheck.some((r) => r.personal_amount > 0) ? "Some have personal items split off. Confirm them." : "Confirm what the AI read", to: "/money/records/receipts", action: "Review" })
  const failed = d.receipts.filter((r) => r.status === "error")
  if (failed.length) items.push({ key: "receipts-err", icon: "receipt-bad", title: `${failed.length} receipt${failed.length === 1 ? "" : "s"} couldn't be read`, sub: "Try again or fill them in by hand", to: "/money/records/receipts", action: "Open" })
  const kind = catKind(d.cats)
  const att = needsAttention(d.txns, d.cats)
  const uncategorized = att.filter((x) => !x.category_id).length
  const noReceipt = att.filter((x) => x.category_id && ["cogs", "expense", "equipment"].includes(kind.get(x.category_id) ?? "")).length
  if (uncategorized) items.push({ key: "uncat", icon: "file", title: `${uncategorized} ledger line${uncategorized === 1 ? "" : "s"} with no category`, sub: "Pick one so the P&L and score are right", to: "/money/ledger", action: "Open" })
  if (noReceipt) items.push({ key: "noreceipt", icon: "file-muted", title: `${noReceipt} cost${noReceipt === 1 ? "" : "s"} over $25 with no receipt`, sub: "Snap the receipt or mark it personal", to: "/money/ledger", action: "Open" })
  for (const a of staleCards(d.accounts)) {
    items.push({ key: `stmt-${a.id}`, icon: "calendar", title: `${a.name} needs a fresh screenshot`, sub: a.balance_as_of ? `Its balance is from ${shortDate(a.balance_as_of)}` : "No balance yet", to: "/money/drop", action: "Drop" })
  }
  const ask = d.statements.filter((s) => s.status === "review" || s.status === "error")
  if (ask.length) items.push({ key: "files", icon: "file", title: `${ask.length} file${ask.length === 1 ? "" : "s"} not filed yet`, sub: "Pick an account, or add it to the books", to: "/money/drop", action: "Open" })
  if (d.updates.length) items.push({ key: "updates", icon: "file", title: `${d.updates.length} ledger update${d.updates.length === 1 ? "" : "s"} to check off`, sub: d.updates.some((u) => u.needs) ? `${d.updates.filter((u) => u.needs).length} need an answer` : "Already in the books. Check what looks right", to: "/money/check", action: "Check off" })
  return items
}

export { listProducts }
