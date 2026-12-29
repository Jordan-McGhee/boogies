// Contracts and venue commission statements. Owner only (row level security enforces it).
// The sums live in statementMath.ts; this file loads, saves and files things.
import { callFunction, supabase } from "@/ops/lib/supabase"
import { addDays, daysBetween, shortDate, today } from "@/ops/lib/format"
import { listAccountTrips } from "@/ops/lib/accounts"
import { addMonths, firstSales, getSettings, listSales, listTerms, monthEnd, monthShort, monthStart, MONEY_BUCKET, noTable, termsOn, upload, type CommissionChange, type SalesDay, type Terms } from "@/ops/lib/money"
import { listMachines, type Machine } from "@/ops/lib/api"
import { buildMonth, type LockedStatement, type MachineInput, type Order, type SectionId, type Snapshot } from "@/ops/lib/statementMath"

export type KeyTerm = { k: string; v: string }
export type Flag = { t: string; b: string }
export type FileKind = "contract" | "statement" | "report"
export const FILE_KIND: Record<FileKind, string> = { contract: "Contract", statement: "Statement", report: "Report" }
export type ContractFile = { id: string; contract_id: string; kind: FileKind; name: string; note: string | null; sha256: string | null; storage_path: string | null; created_at: string }
export type VenueStatement = {
  id: string; contract_id: string; number: string; period_start: string; period_end: string; status: "draft" | "locked"; source: "ops" | "imported"
  amount: number | null; check_number: string | null; message: string | null; snapshot: Snapshot | null; file_id: string | null; locked_at: string | null
}
export type Contract = {
  id: string; name: string; code: string; pay_to: string | null; deal_note: string | null; key_terms: KeyTerm[]; flags: Flag[]
  sites: Record<string, { label?: string; address?: string }>; list_required: boolean; layout: { order: SectionId[]; on: SectionId[] } | null; bill_id: string | null
  account_ids: string[]; files: ContractFile[]; statements: VenueStatement[]
  machines: (Machine & { liveFrom: string | null; terms: Terms | null })[]
}
export type Check = { posted_on: string; amount: number; number: string | null }
export type VenueData = { contracts: Contract[]; checks: Check[]; sales: SalesDay[]; taxRate: number; missingSql: boolean }

export async function loadVenue(): Promise<VenueData> {
  const [c, st, tx, machines, terms, settings, sales] = await Promise.all([
    supabase.from("ops_contracts").select("*, ops_contract_accounts(account_id, ops_accounts(ops_account_machines(machine_id))), ops_contract_files(*)").order("name"),
    supabase.from("ops_venue_statements").select("*").order("period_start", { ascending: false }).limit(1000),
    supabase.from("ops_money_txns").select("posted_on, amount, description").lt("amount", 0).ilike("description", "%check%").order("posted_on", { ascending: false }).limit(500),
    listMachines("all"), listTerms(), getSettings(), listSales("2000-01-01"),
  ])
  if (c.error && noTable(c.error)) return { contracts: [], checks: [], sales, taxRate: settings.sales_tax_rate, missingSql: true }
  for (const r of [c, st, tx]) if (r.error) throw r.error
  const first = firstSales(sales)
  const liveFrom = (settings.checks.live_from ?? {}) as Record<string, string>
  const statements = (st.data ?? []).map((s) => ({ ...s, amount: s.amount === null ? null : Number(s.amount) }) as VenueStatement)
  type Row = Omit<Contract, "account_ids" | "files" | "statements" | "machines"> & {
    ops_contract_accounts: { account_id: string; ops_accounts: { ops_account_machines: { machine_id: string }[] } | null }[]; ops_contract_files: ContractFile[]
  }
  const contracts = (c.data as unknown as Row[]).map(({ ops_contract_accounts: accs, ops_contract_files: files, ...x }) => {
    const ids = accs.flatMap((a) => a.ops_accounts?.ops_account_machines.map((m) => m.machine_id) ?? [])
    return {
      ...x, account_ids: accs.map((a) => a.account_id), files: files.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name)),
      statements: statements.filter((s) => s.contract_id === x.id),
      machines: machines.filter((m) => ids.includes(m.id)).map((m) => ({ ...m, liveFrom: liveFrom[m.id] ?? first.get(m.id) ?? null, terms: terms.get(m.id) ?? null })),
    }
  })
  const checks = (tx.data ?? []).map((t) => ({ posted_on: t.posted_on as string, amount: -Number(t.amount), number: /check\s*#?\s*0*(\d+)/i.exec(t.description as string)?.[1] ?? null }))
  return { contracts, checks, sales, taxRate: settings.sales_tax_rate, missingSql: false }
}

// ───────────── The deal ─────────────

export const pctText = (p: number) => `${Number((p * 100).toFixed(2))}%`
type DealLike = Pick<Terms, "commission" | "pct" | "monthly_min">
export function dealText(t: DealLike | null): string {
  if (!t || t.commission === "none") return "No commission. You keep all sales."
  if (t.commission === "pct_net_sales") return `${pctText(t.pct)} of sales after tax`
  if (t.commission === "pct_profit") return `${pctText(t.pct)} of net profit`
  return `The greater of ${pctText(t.pct)} of net profit or $${t.monthly_min}, for each machine, each month`
}
/** Each different deal under a contract on a day, with the machines it covers when they differ. */
export function dealsOn(c: Contract, day: string): { text: string; machines: string[] }[] {
  const by = new Map<string, string[]>()
  for (const m of c.machines) { const t = dealText(m.terms && termsOn(m.terms, day)); by.set(t, [...(by.get(t) ?? []), siteLabel(c, m)]) }
  return [...by].map(([text, machines]) => ({ text, machines }))
}
export const siteLabel = (c: Contract, m: Pick<Machine, "id" | "name">) => c.sites[m.id]?.label?.trim() || m.name
export const paysCommission = (c: Contract) => c.machines.some((m) => m.terms && (m.terms.commission !== "none" || m.terms.changes?.some((x) => x.commission !== "none")))

/** First month whose terms can still change: the one after the last locked statement, or the month it opened. */
export function firstOpenMonth(c: Contract): string {
  const locked = c.statements.filter((s) => s.status === "locked").map((s) => s.period_end).sort().at(-1)
  if (locked) return addMonths(locked, 1)
  return monthStart(c.machines.map((m) => m.liveFrom).filter((x): x is string => !!x).sort()[0] ?? today())
}

export async function saveDeal(machineIds: string[], starts_on: string, deal: DealLike, note: string) {
  const { error } = await supabase.from("ops_commission_changes").upsert(
    machineIds.map((machine_id) => ({ machine_id, starts_on, commission: deal.commission, pct: deal.pct, monthly_min: deal.monthly_min, note: note.trim() || null })), { onConflict: "machine_id,starts_on" })
  if (error) throw error
}
export async function removeDeal(ids: string[]) {
  const { error } = await supabase.from("ops_commission_changes").delete().in("id", ids)
  if (error) throw error
}
/** Later deals, the same change to several machines shown once, newest first. */
export function dealHistory(c: Contract): { starts_on: string; text: string; note: string | null; ids: string[]; machines: string[] }[] {
  const out: ReturnType<typeof dealHistory> = []
  for (const m of c.machines) for (const x of (m.terms?.changes ?? []) as CommissionChange[]) {
    const text = dealText(x)
    const same = out.find((o) => o.starts_on === x.starts_on && o.text === text && o.note === x.note)
    if (same) { same.ids.push(x.id); same.machines.push(siteLabel(c, m)) }
    else out.push({ starts_on: x.starts_on, text, note: x.note, ids: [x.id], machines: [siteLabel(c, m)] })
  }
  return out.sort((a, b) => b.starts_on.localeCompare(a.starts_on))
}

export type ContractPatch = Partial<Pick<Contract, "name" | "code" | "pay_to" | "deal_note" | "key_terms" | "flags" | "sites" | "list_required" | "layout">>
export async function saveContract(id: string, patch: ContractPatch) {
  const { error } = await supabase.from("ops_contracts").update(patch).eq("id", id)
  if (error) throw error
}
export async function addContract(accountId: string, name: string) {
  const code = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5).padEnd(2, "X")
  let row = await supabase.from("ops_contracts").insert({ name, code }).select("id").single()
  if (row.error?.code === "23505") row = await supabase.from("ops_contracts").insert({ name, code: `${code}${Math.floor(10 + Math.random() * 90)}` }).select("id").single()
  if (row.error) throw row.error
  const { error } = await supabase.from("ops_contract_accounts").insert({ account_id: accountId, contract_id: row.data!.id })
  if (error) { await supabase.from("ops_contracts").delete().eq("id", row.data!.id); throw error }
}

export type ContractRead = { commission: Terms["commission"]; percent: number | null; monthly_minimum: number | null; deal_note: string; key_terms: KeyTerm[]; flags: Flag[] }
export const readContract = (path: string) => callFunction<ContractRead>("money-ai", { mode: "contract", path })

// ───────────── Files ─────────────

async function sha256(file: File) {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export type Unplaced = { file: File; sha: string }
/** Puts each file on the row waiting for it. Returns what it filed, what was already there, and what it doesn't know. */
export async function placeFiles(files: File[], contracts: Contract[]) {
  const rows = contracts.flatMap((c) => c.files)
  const filed: ContractFile[] = [], already: string[] = [], unknown: Unplaced[] = []
  for (const file of files) {
    const sha = await sha256(file)
    if (filed.some((f) => f.sha256 === sha) || unknown.some((u) => u.sha === sha)) continue
    const row = rows.find((r) => r.sha256 === sha)
    if (!row) unknown.push({ file, sha })
    else if (row.storage_path) already.push(row.name)
    else {
      const path = await upload("contracts", file)
      const { error } = await supabase.from("ops_contract_files").update({ storage_path: path }).eq("id", row.id)
      if (error) { await supabase.storage.from(MONEY_BUCKET).remove([path]); throw error }
      filed.push(row)
    }
  }
  return { filed, already, unknown }
}
export async function fileUnder(u: Unplaced, contract_id: string, kind: FileKind, name: string) {
  const path = await upload("contracts", u.file)
  const { error } = await supabase.from("ops_contract_files").insert({ contract_id, kind, name: name.trim(), sha256: u.sha, storage_path: path })
  if (error) { await supabase.storage.from(MONEY_BUCKET).remove([path]); throw error }
}
export async function deleteFile(f: ContractFile) {
  const { error } = await supabase.from("ops_contract_files").delete().eq("id", f.id)
  if (error) throw error
  if (f.storage_path) await supabase.storage.from(MONEY_BUCKET).remove([f.storage_path])
}

// ───────────── Statements ─────────────

const overlaps = (s: VenueStatement, month: string) => s.period_start <= monthEnd(month) && s.period_end >= month
/** The sent or locked statement that covers a month, if there is one. */
export const lockedFor = (c: Contract, month: string) => c.statements.find((s) => s.status === "locked" && overlaps(s, month)) ?? null
export const draftFor = (c: Contract, month: string) => c.statements.find((s) => s.status === "draft" && s.period_start.slice(0, 7) === month.slice(0, 7)) ?? null
export const isOpenMonth = (month: string, t = today()) => monthEnd(month) >= t

/** Months with sales and no locked statement yet, oldest first, this month included. */
export function openMonths(c: Contract, t = today()): string[] {
  const start = c.machines.map((m) => m.liveFrom).filter((x): x is string => !!x).sort()[0]
  if (!start || !paysCommission(c)) return []
  const out: string[] = []
  for (let m = monthStart(start); m <= t; m = addMonths(m, 1)) {
    const owes = c.machines.some((x) => x.liveFrom && x.liveFrom <= monthEnd(m) && x.terms && termsOn(x.terms, monthEnd(m)).commission !== "none")
    if (owes && !lockedFor(c, m)) out.push(m)
  }
  return out
}

/** The check that paid a statement: by its number and amount, or by the exact amount if no number was typed. */
export function paidBy(s: VenueStatement, checks: Check[]): Check | null {
  if (s.status !== "locked" || s.amount === null) return null
  const same = checks.filter((k) => Math.abs(k.amount - s.amount!) < 0.005 && k.posted_on >= s.period_end)
  return (s.check_number ? same.find((k) => k.number === s.check_number!.replace(/^0+/, "")) : same.at(-1)) ?? null
}

export async function listOrders(machineIds: string[], from: string): Promise<Order[]> {
  const out: Order[] = []
  if (!machineIds.length) return out
  for (let page = 0; page < 100; page++) {
    const { data, error } = await supabase.from("ops_vtm_orders").select("order_number, machine_id, bought_at, day, product_name, quantity, price, paid, cogs, status")
      .in("machine_id", machineIds).gte("day", from).order("order_number").range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data ?? []).map((o) => ({ ...o, quantity: Number(o.quantity) || 1, price: Number(o.price), paid: Number(o.paid), cogs: Number(o.cogs) }) as Order))
    if ((data ?? []).length < 1000) break
  }
  return out
}
/** How far back orders are needed: last month for the comparison, and earlier locked months for late refunds. */
export function ordersFrom(c: Contract, month: string): string {
  const back = c.statements.filter((s) => s.snapshot && s.period_start < month && s.period_start >= addMonths(month, -3)).map((s) => monthStart(s.period_start))
  return [addMonths(month, -1), ...back].sort()[0]
}
/** Re-reads VTM for the days a statement needs, so late refunds are in. */
export async function refreshOrders(from: string) {
  const days = Math.min(120, Math.max(4, daysBetween(from, today()) + 1))
  const r = await callFunction<{ vtm: { skipped?: string; orders_saved?: number | string } }>("money-sync", { mode: "vtm", days })
  if (r.vtm.skipped) throw new Error(r.vtm.skipped)
  if (typeof r.vtm.orders_saved === "string") throw new Error(r.vtm.orders_saved)
}

export const inputsFor = (c: Contract, month: string): MachineInput[] => c.machines.filter((m) => m.liveFrom && m.terms).map((m) => {
  const t = termsOn(m.terms!, monthEnd(month))
  return {
    machine_id: m.id, label: siteLabel(c, m), model: m.type, address: c.sites[m.id]?.address ?? "", liveFrom: m.liveFrom!,
    deal: { commission: t.commission, pct: t.pct, monthly_min: t.monthly_min }, processing_pct: t.processing_pct, per_order_fee: t.per_order_fee,
  }
}).filter((m) => m.deal.commission !== "none")

export const statementNumber = (c: Pick<Contract, "code">, month: string) => `${c.code}-${month.slice(0, 7)}`
const spanLabel = (s: Pick<VenueStatement, "period_start" | "period_end">) => {
  const a = monthShort(s.period_start), b = monthShort(s.period_end)
  return a === b ? new Date(`${s.period_start}T12:00`).toLocaleDateString("en-US", { month: "long" }) : `${a} to ${b}`
}
export { spanLabel }

export const SECTIONS: { id: SectionId; label: string; hint: string; fixed?: boolean }[] = [
  { id: "calc", label: "How it's worked out", hint: "Follows the account's deal. Always on.", fixed: true },
  { id: "cats", label: "By category", hint: "Items and net sales for each type" },
  { id: "weeks", label: "Net sales by week", hint: "Small bar chart" },
  { id: "pay", label: "Payment", hint: "Check number, amount and payee" },
  { id: "trend", label: "Compared with last month", hint: "Net sales, items and commission" },
  { id: "past", label: "Statements this year", hint: "Each statement so far and its check" },
  { id: "visits", label: "Service this period", hint: "Restock dates, from Trips" },
  { id: "message", label: "A note from you", hint: "Anything you want to tell the venue" },
  { id: "notes", label: "Notes", hint: "Terms and tax wording. Always on.", fixed: true },
  { id: "list", label: "Sale-by-sale list", hint: "Extra pages with every sale" },
]
const DEFAULT_ON: SectionId[] = ["calc", "cats", "weeks", "pay", "notes"]
export function layoutOf(c: Contract): { order: SectionId[]; on: SectionId[] } {
  const all = SECTIONS.map((s) => s.id)
  const saved = (c.layout?.order ?? []).filter((x) => all.includes(x))
  const on = new Set<SectionId>(["calc", "notes", ...(c.layout?.on ?? DEFAULT_ON), ...(c.list_required ? ["list" as const] : [])])
  return { order: [...saved, ...all.filter((x) => !saved.includes(x))], on: all.filter((x) => on.has(x)) }
}

/** Why a section can't be used on this statement, or null. */
export function blockedBy(id: SectionId, s: Snapshot): string | null {
  if (id === "trend" && !s.trend) return "No earlier month to compare with"
  if (id === "past" && !s.past.length) return "No earlier statements this year"
  if (id === "visits" && !s.visits.length) return "No restocks logged this period"
  return null
}

export type BuildExtras = { orders: Order[]; visits: string[] }
export async function loadExtras(c: Contract, month: string): Promise<BuildExtras> {
  const ids = c.machines.map((m) => m.id)
  const [orders, trips] = await Promise.all([listOrders(ids, ordersFrom(c, month)), listAccountTrips(ids, daysBetween(month, today()) + 1)])
  return { orders, visits: [...new Set(trips.map((t) => t.trip_date))].filter((x) => x >= month && x <= monthEnd(month)).sort() }
}

/** Works out a statement from today's data. Locking keeps the result as it is. */
export function makeSnapshot(c: Contract, month: string, x: BuildExtras, taxRate: number, checks: Check[]): Snapshot {
  const locked: LockedStatement[] = c.statements.filter((s) => s.status === "locked").map((s) => ({ id: s.id, period_start: s.period_start, label: spanLabel(s), snapshot: s.snapshot }))
  const now = buildMonth(inputsFor(c, month), x.orders, month, today(), locked)
  const prev = addMonths(month, -1)
  const before = inputsFor(c, prev).some((m) => m.liveFrom <= monthEnd(prev)) ? buildMonth(inputsFor(c, prev), x.orders, prev, today(), []) : null
  const l = layoutOf(c)
  return {
    v: 1, venue: c.name, number: statementNumber(c, month), pay_to: c.pay_to || c.name, tax_rate: taxRate, ...now,
    trend: before && before.sales.length ? { label: monthShort(prev), items: before.sales.reduce((s, y) => s + y.qty, 0), net: before.machines.reduce((s, m) => s + m.net, 0), commission: before.commission } : null,
    past: c.statements.filter((s) => s.status === "locked" && s.period_start < month && s.period_end.slice(0, 4) === month.slice(0, 4)).sort((a, b) => a.period_start.localeCompare(b.period_start))
      .map((s) => ({ label: spanLabel(s), check: s.check_number ?? paidBy(s, checks)?.number ?? null, amount: s.amount ?? 0 })),
    visits: x.visits, sections: l.order.filter((id) => l.on.includes(id)),
  }
}

/** Orders and the Money pages come from the same sync, so their totals should match. Returns the gap in dollars. */
export function gapToMoney(s: Snapshot, sales: SalesDay[]): number {
  const daily = s.machines.reduce((t, m) => t + sales.filter((x) => x.machine_id === m.machine_id && x.day >= m.from && x.day <= s.period_end).reduce((a, x) => a + x.gross, 0), 0)
  return Math.round((s.machines.reduce((t, m) => t + m.gross, 0) - daily) * 100) / 100
}

export async function saveDraft(c: Contract, month: string, message: string) {
  const row = draftFor(c, month)
  const { error } = row
    ? await supabase.from("ops_venue_statements").update({ message: message.trim() || null }).eq("id", row.id)
    : await supabase.from("ops_venue_statements").insert({ contract_id: c.id, number: statementNumber(c, month), period_start: month, period_end: monthEnd(month), message: message.trim() || null })
  if (error) throw error
}

/** Freezes a statement and sets the account's commission bill to it. Returns the bill's name if it was updated. */
export async function lockStatement(c: Contract, month: string, s: Snapshot, message: string): Promise<string | null> {
  const { error } = await supabase.from("ops_venue_statements").upsert({
    contract_id: c.id, number: s.number, period_start: s.period_start, period_end: s.period_end, status: "locked", amount: s.due, snapshot: s,
    message: message.trim() || null, locked_at: new Date().toISOString(),
  }, { onConflict: "number" })
  if (error) throw error
  if (!c.bill_id) return null
  // Commission is paid the month after. Only touch the bill if that's the payment it's waiting on.
  const next = addMonths(month, 1)
  const { data, error: e2 } = await supabase.from("ops_money_bills").update({ amount: s.due, amount_is_estimate: false })
    .eq("id", c.bill_id).eq("active", true).gte("next_due", next).lte("next_due", monthEnd(next)).select("name")
  if (e2) throw new Error(`The statement is locked, but its bill in Money didn't update: ${e2.message}`)
  return data?.[0]?.name ?? null
}
/** Why a locked statement can't be opened again, or null. */
export function cantUnlock(c: Contract, s: VenueStatement, checks: Check[]): string | null {
  if (s.source === "imported") return "This one was sent before ops made statements."
  if (paidBy(s, checks)) return "Its check has cleared."
  if (c.statements.some((x) => x.id !== s.id && x.status === "locked" && x.snapshot?.corrections.some((k) => k.statement_id === s.id))) return "A later statement already corrects it."
  return null
}
export async function unlockStatement(s: VenueStatement) {
  const { error } = await supabase.from("ops_venue_statements").update({ status: "draft", snapshot: null, amount: null, locked_at: null }).eq("id", s.id)
  if (error) throw error
}
export async function saveCheckNumber(id: string, v: string) {
  const { error } = await supabase.from("ops_venue_statements").update({ check_number: v.trim() || null }).eq("id", id)
  if (error) throw error
}

/** Finished months with no locked statement yet, for "Needs you" on Home. */
export async function statementsToDo(): Promise<{ contract_id: string; name: string; month: string }[]> {
  const v = await loadVenue()
  return v.contracts.flatMap((c) => openMonths(c).filter((m) => !isOpenMonth(m)).map((month) => ({ contract_id: c.id, name: c.name, month })))
}

const range = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7) ? (a === b ? shortDate(a) : `${shortDate(a)}–${Number(b.slice(8))}`) : `${shortDate(a)} – ${shortDate(b)}`
export { range as dayRange }
export const longRange = (a: string, b: string) => {
  const M = (x: string) => new Date(`${x}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })
  return a.slice(0, 7) === b.slice(0, 7) ? `${M(a)}${a === b ? "" : `–${Number(b.slice(8))}`}, ${b.slice(0, 4)}` : `${M(a)} – ${M(b)}, ${b.slice(0, 4)}`
}
export const nextMonthFirst = (month: string) => addDays(monthEnd(month), 1)
