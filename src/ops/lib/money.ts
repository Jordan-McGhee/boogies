// Money section: reads, writes and the sums behind Overview, P&L and the health score.
// Every table here is owner-only in the database (see supabase/migrations/*_ops_money.sql).
import { callFunction, supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { listMachines, listProducts, type Machine, type Product } from "@/ops/lib/api"

export const MONEY_BUCKET = "ops-money"

export type Account = {
  id: string; name: string; kind: "bank" | "card" | "loan" | "processor"; feed: "mercury" | "statement" | "manual"
  last4: string | null; credit_limit: number | null; original_amount: number | null; rate_note: string | null
  payoff_note: string | null; ends_on: string | null; is_personal: boolean; statement_day: number | null; active: boolean; sort: number
  balance: number | null; balance_as_of: string | null; balance_source: string | null; balance_updated_at: string | null
}
export type CategoryKind = "income" | "cogs" | "expense" | "transfer" | "loan" | "owner" | "tax" | "commission" | "investor" | "equipment"
export type MoneyCategory = { id: string; label: string; kind: CategoryKind; sort: number }
export type Txn = {
  id: string; account_id: string; posted_on: string; description: string; counterparty: string | null; amount: number
  category_id: string | null; machine_id: string | null; personal: boolean; pending: boolean
  source: "mercury" | "statement" | "manual" | "trips"; receipt_id: string | null; notes: string | null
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
}
export type StatementLine = { date: string; description: string; amount: number; category_id: string | null; already?: boolean }
export type Statement = {
  id: string; account_id: string; storage_path: string; period_start: string | null; period_end: string | null
  closing_balance: number | null; status: "reading" | "review" | "done" | "error"; lines: StatementLine[] | null
  added: number; skipped: number; error: string | null; created_at: string
  /** Read off the statement (missing until the statement-due SQL is run). */
  payment_due?: string | null; minimum_due?: number | null
}
export type BillKind = "tax" | "license" | "loan" | "card" | "commission" | "investor" | "rent" | "software" | "insurance" | "other"
export type Bill = {
  id: string; name: string; kind: BillKind; amount: number | null; amount_is_estimate: boolean; next_due: string
  repeat: "none" | "weekly" | "monthly" | "quarterly" | "yearly"; account_id: string | null; autopay: boolean
  remind_days: number[]; active: boolean; notes: string | null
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
    supabase.from("ops_money_accounts").select("*").eq("active", true).order("sort").order("name"),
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
  for (const m of machines) by.set(m.id, { machine: m, gross: 0, tax: 0, net: 0, cogs: 0, fees: 0, commission: 0, contrib: 0, margin: null, cogsMissing: 0, hasSales: false, live: false, liveFrom: null })
  for (const month of months) {
    const to = month === cur ? today : monthEnd(month)
    for (const r of machinePnl(machines, sales, terms, month, to, taxRate, month !== cur)) {
      const t = by.get(r.machine.id)!
      t.liveFrom = r.liveFrom
      if (!r.live) continue
      t.live = true
      t.hasSales ||= r.hasSales
      for (const k of ["gross", "tax", "net", "cogs", "fees", "commission", "contrib", "cogsMissing"] as const) t[k] += r[k]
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

/** Everything Overview and Home need, in one go. */
export async function loadMoney() {
  const t = today()
  const from = addDays(t, -120)
  const [accounts, txns, sales, bills, terms, settings, machines, receipts, statements, cats] = await Promise.all([
    listAccounts(), listTxns(from), listSales(addMonths(t, -4)), listBills(), listTerms(), getSettings(), listMachines("all"),
    listReceipts(), listStatements(), listCategories(),
  ])
  // Owner-set go-live days (e.g. a venue's terms start before its first real sale).
  const liveFrom = (settings.checks.live_from ?? {}) as Record<string, string>
  for (const [id, day] of Object.entries(liveFrom)) {
    const t = terms.get(id)
    terms.set(id, { ...(t ?? { machine_id: id, commission: "none", pct: 0, monthly_min: 0, processing_pct: 0, per_order_fee: 0, monthly_fee: 0, equipment_cost: null, notes: null }), live_from: day })
  }
  const marked = await autoPayFromCharges(bills, txns)
  if (marked.length) {
    // Keep the last 20, for the "marked paid from Mercury" notice on Home and Money.
    const prev = Array.isArray(settings.checks.auto_paid) ? (settings.checks.auto_paid as AutoPaid[]) : []
    settings.checks = { ...settings.checks, auto_paid: [...marked, ...prev].slice(0, 20) }
    await saveChecks(settings.checks).catch(() => null)
  }
  return { accounts, txns, sales, bills, terms, settings, machines, receipts, statements, cats, teamOwed: await teamOwed() }
}

export type AutoPaid = { bill_id: string; name: string; due_on: string; paid_on: string; amount: number; at: string }

/**
 * Bills whose charge has already shown up in the synced ledger (same account, within 3% of the amount,
 * from 12 days before the due day to 3 days after) are marked paid and moved to their next due date, so a
 * charge that lands early stops showing as upcoming. Changes the list in place and returns what it marked;
 * a failed write just leaves that bill as it was.
 */
async function autoPayFromCharges(bills: Bill[], txns: Txn[]): Promise<AutoPaid[]> {
  const t = today()
  const out: AutoPaid[] = []
  for (const b of bills) {
    if (!b.active || !b.amount || !b.account_id) continue
    const amt = b.amount
    const hit = txns.find((x) => x.account_id === b.account_id && x.amount < 0 && x.posted_on <= t
      && x.posted_on >= addDays(b.next_due, -12) && x.posted_on <= addDays(b.next_due, 3)
      && Math.abs(-x.amount - amt) <= Math.max(1, amt * 0.03))
    if (!hit) continue
    const next = nextDue(b)
    const due = b.next_due
    const { error } = await supabase.from("ops_money_bill_payments").upsert({ bill_id: b.id, due_on: due, paid_on: hit.posted_on, amount: -hit.amount }, { onConflict: "bill_id,due_on" })
    if (error) continue
    const { error: e2 } = await supabase.from("ops_money_bills").update(next ? { next_due: next } : { active: false }).eq("id", b.id).eq("next_due", due)
    if (e2) continue
    if (next) b.next_due = next
    else b.active = false
    out.push({ bill_id: b.id, name: b.name, due_on: due, paid_on: hit.posted_on, amount: -hit.amount, at: new Date().toISOString() })
  }
  return out
}

/** Restocker pay logged on trips in the last 60 days and not paid yet. Jordan's own trips are never owed.
 *  Older unpaid trips are left out: they're from before the tracker and are settled or stale. */
async function teamOwed(): Promise<number> {
  const { data, error } = await supabase.from("ops_trips").select("owed, ops_members(role)").is("paid_at", null).is("archived_at", null).gte("trip_date", addDays(today(), -60))
  if (error) return 0
  return (data ?? []).filter((r) => (r.ops_members as { role?: string } | null)?.role !== "owner").reduce((s, r) => s + n(r.owed), 0)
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

/** Uploads receipts, then reads each one in the background. Returns the new receipt ids. */
export async function addReceipts(files: File[], via: "photo" | "upload", products: Product[]) {
  const ids: string[] = []
  for (const f of files) {
    const path = await upload("receipts", f)
    const { data, error } = await supabase.from("ops_money_receipts").insert({ storage_path: path, media_type: f.type || null, via, status: "reading" }).select("id").single()
    if (error) throw error
    ids.push(data.id)
  }
  const names = products.map((p) => p.name)
  // Read them a few at a time; the page polls for status changes.
  void Promise.all(ids.map((id) => callFunction("money-ai", { mode: "receipt", id, products: names }).catch(() => null)))
  return ids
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

export type StatementGuess = {
  is_statement: boolean; account_id: string | null; issuer: string | null; card_last4: string | null
  period_end: string | null; payment_due_date: string | null; minimum_payment: number | null; closing_balance: number | null; reason: string
}

/** Uploads a file and asks the AI what it is (statement or not, which card, when it's due). Files nothing yet. */
export async function detectStatement(file: File): Promise<{ path: string; guess: StatementGuess }> {
  const path = await upload("statements", file)
  try {
    const guess = await callFunction<StatementGuess>("money-ai", { mode: "detect", path })
    return { path, guess }
  } catch (e) {
    await supabase.storage.from(MONEY_BUCKET).remove([path]).catch(() => null)
    throw e
  }
}

/** Removes an uploaded file that was never filed under a card. */
export const discardUpload = async (path: string) => { await supabase.storage.from(MONEY_BUCKET).remove([path]) }

export async function addStatement(accountId: string, file: File | string) {
  const path = typeof file === "string" ? file : await upload("statements", file)
  const { data, error } = await supabase.from("ops_money_statements").insert({ account_id: accountId, storage_path: path, status: "reading" }).select("id").single()
  if (error) throw error
  void callFunction("money-ai", { mode: "statement", id: data.id }).catch(() => null)
  return data.id as string
}

/** The card's recurring statement bill (named after the card), if there is one. */
export function cardBillFor(a: Account, bills: Bill[], accounts: Account[] = []) {
  const words = (x: string) => x.toLowerCase().replace(/[()]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !["card", "personal", "in", "full", "statement", "minimum", "autopay"].includes(w))
  const mine = new Set(words(a.name))
  // Words that name a different card (like "shield") count against a bill.
  const others = new Set(accounts.filter((x) => x.id !== a.id).flatMap((x) => words(x.name)).filter((w) => !mine.has(w)))
  const scored = bills.filter((b) => b.active && b.kind === "card" && b.repeat !== "none").map((b) => {
    const bw = words(b.name)
    return { b, score: bw.filter((w) => mine.has(w)).length - bw.filter((w) => others.has(w)).length }
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score || x.b.next_due.localeCompare(y.b.next_due))
  return scored[0]?.b ?? null
}

/** What a statement would change on the card's bill: pay-in-full cards owe the closing balance, 0% cards the minimum. */
export function statementBillUpdate(s: Statement, a: Account | undefined, bills: Bill[], accounts: Account[]) {
  if (!a || !s.payment_due) return null
  const bill = cardBillFor(a, bills, accounts)
  if (!bill) return null
  const promo = !!(a.ends_on && a.ends_on > (s.period_end ?? today()))
  const amount = promo ? s.minimum_due ?? null : s.closing_balance
  if (amount === null || amount === undefined) return null
  return { bill, next_due: s.payment_due, amount: Math.max(0, amount), promo }
}

/** Adds the statement's new lines to the ledger, records the closing balance, and (if given) updates the card's bill. */
export async function confirmStatement(s: Statement, lines: StatementLine[], bill?: { id: string; next_due: string; amount: number } | null) {
  const fresh = lines.filter((l) => !l.already && l.amount)
  const seen = new Map<string, number>()
  const rows = fresh.map((l) => {
    const base = `${l.date}|${l.amount.toFixed(2)}|${l.description.toLowerCase().replace(/\s+/g, " ").trim()}`
    const k = (seen.get(base) ?? 0) + 1
    seen.set(base, k)
    return {
      account_id: s.account_id, posted_on: l.date, description: l.description.slice(0, 300), amount: Math.round(l.amount * 100) / 100,
      category_id: l.category_id, source: "statement", external_id: `stmt:${base}#${k}`, statement_id: s.id,
    }
  })
  let added = 0
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await supabase.from("ops_money_txns").upsert(rows.slice(i, i + 200), { onConflict: "account_id,external_id", ignoreDuplicates: true }).select("id")
    if (error) throw error
    added += data?.length ?? 0
  }
  if (s.closing_balance !== null && s.period_end) {
    const { error } = await supabase.from("ops_money_balances").upsert({ account_id: s.account_id, as_of: s.period_end, balance: s.closing_balance, source: "statement", updated_at: new Date().toISOString() })
    if (error) throw error
  }
  if (bill) {
    const { error } = await supabase.from("ops_money_bills").update({ next_due: bill.next_due, amount: bill.amount, amount_is_estimate: false }).eq("id", bill.id)
    if (error) throw error
  }
  const { error } = await supabase.from("ops_money_statements").update({ status: "done", lines, added, skipped: lines.length - added }).eq("id", s.id)
  if (error) throw error
  return added
}

export async function updateTxn(id: string, patch: Partial<Pick<Txn, "category_id" | "personal" | "notes" | "machine_id" | "description">>) {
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

export const nextDue = (b: Pick<Bill, "next_due" | "repeat">) => {
  if (b.repeat === "none") return null
  const d = new Date(b.next_due + "T12:00")
  if (b.repeat === "weekly") d.setDate(d.getDate() + 7)
  if (b.repeat === "monthly") d.setMonth(d.getMonth() + 1)
  if (b.repeat === "quarterly") d.setMonth(d.getMonth() + 3)
  if (b.repeat === "yearly") d.setFullYear(d.getFullYear() + 1)
  return d.toLocaleDateString("en-CA")
}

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
  const { error } = b.id ? await supabase.from("ops_money_bills").update(row).eq("id", b.id) : await supabase.from("ops_money_bills").insert(row)
  if (error) throw error
}

// ───────────── Sums ─────────────

export type MachinePnl = {
  machine: Machine; gross: number; tax: number; net: number; cogs: number; fees: number; commission: number; contrib: number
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
      machine: m, gross, tax, net, cogs, fees, commission, contrib, margin: net > 0 ? contrib / net : null,
      cogsMissing: rows.reduce((s, r) => s + r.cogs_missing_units, 0), hasSales: rows.length > 0, live, liveFrom,
    }
  })
}

export const catKind = (cats: MoneyCategory[]) => new Map(cats.map((c) => [c.id, c.kind]))

/** Business costs in the ledger for [from, to] that aren't goods, loans or transfers. */
export function expensesBetween(txns: Txn[], cats: MoneyCategory[], from: string, to: string) {
  const kind = catKind(cats)
  const label = new Map(cats.map((c) => [c.id, c.label]))
  const by = new Map<string, number>()
  for (const t of txns) {
    if (t.posted_on < from || t.posted_on > to || t.personal || t.amount >= 0) continue
    if (!t.category_id || kind.get(t.category_id) !== "expense") continue
    by.set(t.category_id, (by.get(t.category_id) ?? 0) - t.amount)
  }
  return [...by].map(([id, amount]) => ({ id, label: label.get(id) ?? id, amount })).sort((a, b) => b.amount - a.amount)
}

/** The month a bill on `due` pays for: sales tax and commissions are paid the month after. */
const coveredMonth = (due: string) => addMonths(due, -1)

export function overview(d: MoneyData) {
  const t = today()
  const banks = d.accounts.filter((a) => a.kind === "bank" && !a.is_personal)
  const cash = banks.reduce((s, a) => s + (a.balance ?? 0), 0)
  const inTransit = d.accounts.filter((a) => a.kind === "processor").reduce((s, a) => s + (a.balance ?? 0), 0)
  const cards = d.accounts.filter((a) => a.kind === "card" && a.credit_limit)
  const cardUsed = cards.reduce((s, a) => s + (a.balance ?? 0), 0)
  const cardLimit = cards.reduce((s, a) => s + (a.credit_limit ?? 0), 0)
  const debt = d.accounts.filter((a) => a.kind === "card" || a.kind === "loan").reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)

  // Sales tax still to file: from the month the next sales tax bill covers, to today.
  const taxBill = d.bills.filter((b) => b.kind === "tax").sort((a, b) => a.next_due.localeCompare(b.next_due))[0]
  const taxFrom = taxBill ? coveredMonth(taxBill.next_due) : monthStart(t)
  const pnlTax = machinePnl(d.machines, d.sales, d.terms, taxFrom, t, d.settings.sales_tax_rate, false)
  const salesTax = pnlTax.reduce((s, r) => s + r.tax, 0)
  // Commissions still to pay, same idea.
  const commBill = d.bills.filter((b) => b.kind === "commission").sort((a, b) => a.next_due.localeCompare(b.next_due))[0]
  const commFrom = commBill ? coveredMonth(commBill.next_due) : monthStart(t)
  const commissions = commFrom < monthStart(t)
    ? machinePnl(d.machines, d.sales, d.terms, commFrom, monthEnd(commFrom), d.settings.sales_tax_rate, true).reduce((s, r) => s + r.commission, 0)
      + machinePnl(d.machines, d.sales, d.terms, monthStart(t), t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.commission, 0)
    : machinePnl(d.machines, d.sales, d.terms, commFrom, t, d.settings.sales_tax_rate, false).reduce((s, r) => s + r.commission, 0)
  // Business card balances (personal cards stay out), and bills due in the next 14 days.
  // Tax, commission and card bills are left out of the bills part: they're already counted above.
  // Cards on a 0% promo (an end date still ahead) only count their minimum, through the bills; the rest isn't due yet.
  const cardOwed = d.accounts.filter((a) => a.kind === "card" && !a.is_personal && !(a.ends_on && a.ends_on > t)).reduce((s, a) => s + Math.max(0, a.balance ?? 0), 0)
  const promo = new Set(d.accounts.filter((a) => a.kind === "card" && a.ends_on && a.ends_on > t).map((a) => a.name.toLowerCase()))
  const isPromoMin = (b: Bill) => b.kind === "card" && [...promo].some((n) => b.name.toLowerCase().includes(n.split(" ").slice(0, 2).join(" ")))
  const billsSoon = d.bills.filter((b) => b.next_due <= addDays(t, 14) && (!["tax", "commission", "card", "investor"].includes(b.kind) || isPromoMin(b))).reduce((s, b) => s + (b.amount ?? 0), 0)
  // Investor pool: moved to savings on the 1st, so it's set aside from now until then.
  const investorPool = d.bills.filter((b) => b.kind === "investor" && b.next_due <= addDays(t, 31)).reduce((s, b) => s + (b.amount ?? 0), 0)
  // Free cash, as the financial health dashboard defines it: Mercury minus what's set aside for
  // sales tax, commissions and the investor pool. Cards and upcoming bills are shown next to it
  // ("after cards and bills"), not taken out of it.
  // Restocker pay logged but not paid yet is owed too.
  const teamOwed = d.teamOwed ?? 0
  const setAside = salesTax + commissions + investorPool + teamOwed
  const free = cash - setAside
  const afterCards = free - cardOwed - billsSoon

  const lastSync = banks.map((a) => a.balance_updated_at).filter(Boolean).sort().pop() ?? null
  return { cash, inTransit, cardUsed, cardLimit, cardPct: cardLimit ? cardUsed / cardLimit : null, debt, salesTax, commissions, investorPool, teamOwed, cardOwed, billsSoon, afterCards, setAside, free, floor: d.settings.free_cash_floor, lastSync, taxFrom, commFrom }
}

export type SetAsideLine = { group: "owed" | "cards" | "bills"; label: string; amount: number; note: string; due: string | null }

/**
 * Everything that has to come out of Mercury in the next 30 days, in one list: money already earned
 * but owed out (sales tax, commissions, investor pool, restocker pay), cards paid in full, and bills.
 * Bills charged to a card are left out (they're inside that card's payoff), and so are card statement
 * bills, except the minimum on a 0% card.
 */
export function setAsideMonth(d: MoneyData) {
  const t = today()
  const end = addDays(t, 30)
  const o = overview(d)
  const lines: SetAsideLine[] = []
  const firstDue = (kind: BillKind) => d.bills.filter((b) => b.active && b.kind === kind).sort((a, b) => a.next_due.localeCompare(b.next_due))[0]?.next_due ?? null
  if (o.salesTax > 0) lines.push({ group: "owed", label: "Sales tax", amount: o.salesTax, note: `Collected since ${shortDay(o.taxFrom)}`, due: firstDue("tax") })
  if (o.commissions > 0) lines.push({ group: "owed", label: "Venue commissions", amount: o.commissions, note: `Earned since ${shortDay(o.commFrom)}`, due: firstDue("commission") })
  if (o.investorPool > 0) lines.push({ group: "owed", label: "Investor pool", amount: o.investorPool, note: "Moves to savings", due: firstDue("investor") })
  if (o.teamOwed > 0) lines.push({ group: "owed", label: "Restocker pay", amount: o.teamOwed, note: "Logged trips not paid yet", due: null })
  const promo = (a: Account) => !!(a.ends_on && a.ends_on > t)
  for (const a of d.accounts) {
    if (a.kind !== "card" || a.is_personal || promo(a) || !(a.balance && a.balance > 0)) continue
    // Its next statement bill that asks for money (a $0 statement bill doesn't say when this balance is due).
    const bills = d.bills.filter((b) => b.active && b.kind === "card" && b.name.toLowerCase().includes(a.name.toLowerCase().split(" ")[0])).sort((x, y) => x.next_due.localeCompare(y.next_due))
    const bill = bills.find((b) => (b.amount ?? 0) > 0) ?? bills[0]
    lines.push({ group: "cards", label: `${a.name} in full`, amount: a.balance, note: a.rate_note ?? "Pay the whole balance", due: bill?.next_due ?? null })
  }
  const promoNames = d.accounts.filter((a) => a.kind === "card" && promo(a)).map((a) => a.name.toLowerCase().split(" ").slice(0, 2).join(" "))
  for (const b of d.bills) {
    if (!b.active || !b.amount || b.next_due > end) continue
    if (["tax", "commission", "investor"].includes(b.kind)) continue
    if (b.kind === "card" && !promoNames.some((n) => b.name.toLowerCase().includes(n))) continue
    if (d.accounts.find((a) => a.id === b.account_id)?.kind === "card") continue
    lines.push({ group: "bills", label: b.name, amount: b.amount, note: b.autopay ? "Autopay" : "Pay by hand", due: b.next_due })
  }
  const total = lines.reduce((s, l) => s + l.amount, 0)
  return { lines, total, cash: o.cash, left: o.cash - total, end }
}
const shortDay = (iso: string) => new Date(iso + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })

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

/** Statements to upload: card accounts fed by statements whose last one is over 35 days old. */
export function statementsDue(accounts: Account[], statements: Statement[]) {
  const t = today()
  return accounts.filter((a) => a.feed === "statement" && (a.kind === "card" || a.kind === "loan")).map((a) => {
    const last = statements.filter((s) => s.account_id === a.id && s.status === "done").map((s) => s.period_end ?? s.created_at.slice(0, 10)).sort().pop() ?? null
    return { account: a, last, late: !last || daysBetween(last, t) > 35 }
  })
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
  if (hasBank && o.free < o.floor) items.push({ key: "floor", icon: "wallet", urgent: true, title: "Free cash is under your floor", sub: `${usd(o.free)} free vs ${usd(o.floor)} floor`, to: "/money", action: "See" })
  const toCheck = d.receipts.filter((r) => r.status === "review")
  if (toCheck.length) items.push({ key: "receipts", icon: "receipt", title: `${toCheck.length} receipt${toCheck.length === 1 ? "" : "s"} to check`, sub: toCheck.some((r) => r.personal_amount > 0) ? "Some have personal items split off. Confirm them." : "Confirm what the AI read", to: "/money/receipts", action: "Review" })
  const failed = d.receipts.filter((r) => r.status === "error")
  if (failed.length) items.push({ key: "receipts-err", icon: "receipt-bad", title: `${failed.length} receipt${failed.length === 1 ? "" : "s"} couldn't be read`, sub: "Try again or fill them in by hand", to: "/money/receipts", action: "Open" })
  const kind = catKind(d.cats)
  const att = needsAttention(d.txns, d.cats)
  const uncategorized = att.filter((x) => !x.category_id).length
  const noReceipt = att.filter((x) => x.category_id && ["cogs", "expense", "equipment"].includes(kind.get(x.category_id) ?? "")).length
  if (uncategorized) items.push({ key: "uncat", icon: "file", title: `${uncategorized} ledger line${uncategorized === 1 ? "" : "s"} with no category`, sub: "Pick one so the P&L and score are right", to: "/money/ledger", action: "Open" })
  if (noReceipt) items.push({ key: "noreceipt", icon: "file-muted", title: `${noReceipt} cost${noReceipt === 1 ? "" : "s"} over $25 with no receipt`, sub: "Snap the receipt or mark it personal", to: "/money/ledger", action: "Open" })
  for (const s of statementsDue(d.accounts, d.statements).filter((x) => x.late)) {
    items.push({ key: `stmt-${s.account.id}`, icon: "calendar", title: `Upload the ${s.account.name} statement`, sub: s.last ? `Last one ended ${shortDate(s.last)}` : "None uploaded yet", to: "/money/statements", action: "Upload" })
  }
  const reading = d.statements.filter((s) => s.status === "review")
  for (const s of reading) items.push({ key: `stmt-review-${s.id}`, icon: "file", title: "A statement is ready to check", sub: `${d.accounts.find((a) => a.id === s.account_id)?.name ?? "Card"} · ${(s.lines ?? []).length} lines`, to: "/money/statements", action: "Review" })
  return items
}

export { listProducts }
