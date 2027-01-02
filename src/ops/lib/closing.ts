// Closing a month: the four steps, what's left in each, and the copy that gets locked.
import { plural, shortDate, today } from "@/ops/lib/format"
import { supabase } from "@/ops/lib/supabase"
import { addMonths, catKind, closeMonth, costLines, expensesBetween, listSales, listTxns, machinePnl, monthEnd, termsOn, type MachinePnl, type MoneyData } from "@/ops/lib/money"
import { loadVenue, lockedFor, paysCommission, type Contract } from "@/ops/lib/venue"

/** Business costs for a month: categorized lines, monthly costs that are due but not charged yet
 *  (counted, so profit isn't flattered by timing), and what's left out. */
export function pnlCosts(d: MoneyData, from: string, to: string, isCurrent: boolean) {
  const kind = catKind(d.cats)
  const label = new Map(d.cats.map((c) => [c.id, c.label]))
  const lines = costLines(d)
  const inMonth = lines.filter((x) => x.posted_on >= from && x.posted_on <= to && !x.personal)
  const groups = [...new Set(inMonth.filter((x) => x.category_id && kind.get(x.category_id) === "expense").map((x) => x.category_id!))]
    .map((id) => { const lines = inMonth.filter((x) => x.category_id === id); return { id, label: label.get(id) ?? id, lines, total: -lines.reduce((s, x) => s + x.amount, 0) } })
    .sort((a, b) => b.total - a.total)
  // Costs with no category yet: not counted, because they may be stock, commissions or card payments.
  const skip = /card payment|epayment|autopay|transfer/i
  const loose = inMonth.filter((x) => x.amount < 0 && !x.category_id && !skip.test(x.description))
  const expected: { id: string; label: string; amount: number; why: string }[] = []
  if (isCurrent) {
    // Monthly costs seen in each of the last 2 months but not yet this month (e.g. the storage unit). Restocker pay isn't one: it's as needed.
    const prev = [addMonths(from, -1), addMonths(from, -2)]
    const spent = (id: string, m: string) => -d.txns.filter((x) => x.category_id === id && x.posted_on >= m && x.posted_on <= monthEnd(m) && !x.personal).reduce((s, x) => s + x.amount, 0)
    for (const id of new Set(d.txns.filter((x) => x.category_id && kind.get(x.category_id) === "expense" && x.posted_on >= prev[1]).map((x) => x.category_id!))) {
      if (groups.some((g) => g.id === id) || !prev.every((m) => spent(id, m) > 0)) continue
      expected.push({ id, label: label.get(id) ?? id, amount: (spent(id, prev[0]) + spent(id, prev[1])) / 2, why: "charged every month, not yet this month" })
    }
    // Overhead bills due this month that haven't posted (unless a line or estimate above already covers them).
    const word = (x: string) => x.toLowerCase().split(/[^a-z]+/).find((w) => w.length > 3) ?? x.toLowerCase()
    const seen = (name: string) => [...groups.map((g) => g.label), ...expected.map((e) => e.label), ...inMonth.map((x) => x.description)].some((t) => t.toLowerCase().includes(word(name)))
    for (const b of d.bills.filter((b) => ["rent", "software", "insurance", "other"].includes(b.kind) && b.amount && b.next_due >= from && b.next_due <= monthEnd(from))) {
      if (!seen(b.name)) expected.push({ id: `bill-${b.id}`, label: b.name, amount: b.amount!, why: `bill due ${shortDate(b.next_due)}` })
    }
  }
  // Cards fed by statements with no file reaching this month: their spending (Amazon and the like) isn't in yet.
  const noStatement = d.accounts.filter((a) => a.kind === "card" && a.feed === "statement" && !d.statements.some((st) => st.account_id === a.id && st.status === "done" && (st.as_of ?? st.period_end ?? "") >= from))
  const total = groups.reduce((s, g) => s + g.total, 0) + expected.reduce((s, e) => s + e.amount, 0)
  return { groups, loose, expected, noStatement, total }
}

export type CloseData = { month: string; d: MoneyData; contracts: Contract[]; taxFiled: string | null; closedAt: string | null }
/** The month's books, loaded whole even when it's older than the 120 days the other pages keep. */
export async function loadClose(base: MoneyData, month: string): Promise<CloseData> {
  const end = monthEnd(month)
  const taxBills = base.bills.filter((b) => b.kind === "tax").map((b) => b.id)
  const due = addMonths(month, 1)
  const [txns, sales, venue, pays, row] = await Promise.all([
    listTxns(addMonths(month, -2), end), listSales("2000-01-01", end), loadVenue(),
    taxBills.length ? supabase.from("ops_money_bill_payments").select("paid_on").in("bill_id", taxBills).gte("due_on", due).lte("due_on", monthEnd(due)).limit(1) : Promise.resolve({ data: [], error: null }),
    supabase.from("ops_money_months").select("closed_at").eq("month", month).maybeSingle(),
  ])
  if (pays.error) throw pays.error
  if (row.error) throw row.error
  return { month, d: { ...base, txns, sales }, contracts: venue.contracts, taxFiled: (pays.data?.[0]?.paid_on as string | undefined) ?? null, closedAt: (row.data?.closed_at as string | undefined) ?? null }
}

export type Left = { text: string; to: string; action: string }
export type Step = { key: "files" | "sales" | "venues" | "tax"; title: string; done: boolean; left: Left[]; ok: string }
/** Contracts that owe a commission for the month. */
export const owedFor = (c: Contract[], month: string) => c.filter((x) => paysCommission(x) && x.machines.some((m) => m.liveFrom && m.liveFrom <= monthEnd(month) && m.terms && termsOn(m.terms, monthEnd(month)).commission !== "none"))

export function closeSteps(x: CloseData): Step[] {
  const { d, month } = x
  const end = monthEnd(month)
  const files: Left[] = []
  for (const a of d.accounts.filter((a) => a.kind === "card" && a.feed === "statement" && !a.is_personal && a.balance !== 0)) {
    const seen = [a.balance_source === "statement" ? a.balance_as_of : null, ...d.statements.filter((s) => s.account_id === a.id && s.status === "done").map((s) => s.as_of ?? s.period_end)].filter((v): v is string => !!v).sort().pop()
    if (!seen || seen < end) files.push({ text: `${a.name}: ${seen ? `last file is from ${shortDate(seen)}` : "no file yet"}`, to: "/money/drop", action: "Drop" })
  }
  const unfiled = d.statements.filter((s) => s.status === "review" || s.status === "error").length
  if (unfiled) files.push({ text: `${plural(unfiled, "file")} not in the books yet`, to: "/money/drop", action: "Open" })
  const inMonth = new Set(d.txns.filter((t) => t.posted_on >= month).map((t) => t.id))
  const checks = d.updates.filter((u) => !u.txn_id || inMonth.has(u.txn_id)).length
  if (checks) files.push({ text: `${plural(checks, "update")} to check off`, to: "/money/check", action: "Check off" })
  const loose = d.txns.filter((t) => t.posted_on >= month && !t.category_id && !t.personal && !t.pending).length
  if (loose) files.push({ text: `${plural(loose, "line")} with no category`, to: `/money/ledger?show=needs`, action: "Open" })
  const receipts = d.receipts.filter((r) => r.status === "review" && r.receipt_date && r.receipt_date >= month && r.receipt_date <= end).length
  if (receipts) files.push({ text: `${plural(receipts, "receipt")} to check`, to: "/money/check", action: "Open" })

  const rows = monthRows(x)
  const sales: Left[] = today() <= end ? [{ text: "The month isn't over", to: "/money/pnl", action: "P&L" }] : []
  const noCost = rows.reduce((s, r) => s + r.cogsMissing, 0)
  if (noCost) sales.push({ text: `${plural(noCost, "unit")} sold with no cost price in HaHa, so goods cost is a little low`, to: "/money/pnl", action: "P&L" })

  const venues = owedFor(x.contracts, month).filter((c) => !lockedFor(c, month)).map((c): Left => ({ text: `${c.name}: not sent`, to: `/accounts/statements/${c.id}/${month.slice(0, 7)}`, action: "Make it" }))
  const tax: Left[] = x.taxFiled ? [] : [{ text: `Due ${shortDate(addMonths(month, 1).slice(0, 8) + "20")}. File it, then tick it off on the Plan`, to: "/money/tax", action: "Numbers" }]
  return [
    { key: "files", title: "Everything is in", left: files, done: !files.length, ok: "Every card is filed and every line is sorted" },
    // Missing costs are worth knowing, but only the calendar holds this step open.
    { key: "sales", title: "Sales by venue", left: sales, done: today() > end, ok: "Final numbers from HaHa and VTM" },
    { key: "venues", title: "Send venue statements", left: venues, done: !venues.length, ok: "All sent" },
    { key: "tax", title: "File sales tax", left: tax, done: !!x.taxFiled, ok: x.taxFiled ? `Paid ${shortDate(x.taxFiled)}` : "" },
  ]
}
export const monthRows = (x: CloseData): MachinePnl[] => machinePnl(x.d.machines, x.d.sales, x.d.terms, x.month, monthEnd(x.month), x.d.settings.sales_tax_rate, true).filter((r) => r.live)
export const monthProfit = (x: CloseData) => monthRows(x).reduce((s, r) => s + r.contrib, 0) - pnlCosts(x.d, x.month, monthEnd(x.month), false).total

/** Locks the month and keeps a copy of its P&L. */
export async function lockMonth(x: CloseData) {
  await closeMonth(x.month, {
    machines: monthRows(x).map((r) => ({ machine_id: r.machine.id, name: r.machine.name, gross: r.gross, tax: r.tax, net: r.net, cogs: r.cogs, fees: r.fees, commission: r.commission, profit: r.contrib })),
    expenses: expensesBetween(costLines(x.d), x.d.cats, x.month, monthEnd(x.month)), operating_profit: monthProfit(x),
  })
}
