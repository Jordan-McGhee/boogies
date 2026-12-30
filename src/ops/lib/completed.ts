// Everything that has been finished, newest first: typed tasks plus the records other pages already
// keep (reminders, bill payments, customer requests, locked venue statements). Owner only.
import { supabase } from "@/ops/lib/supabase"
import { reminderTitle, setReminderDone, type Entry } from "@/ops/lib/accounts"
import { shortDate, tsDay } from "@/ops/lib/format"
import { monthLabel, usd } from "@/ops/lib/money"
import { statusOf, type ReqKind } from "@/ops/lib/requests"
import { setTodoDone } from "@/ops/lib/todos"

export type DoneKind = "task" | "reminder" | "bill" | "request" | "statement"
export type DoneItem = {
  key: string; kind: DoneKind; title: string; sub: string; day: string; sort: string
  to?: string
  /** Tasks and reminders can go back on the list. The rest are undone on their own page. */
  putBack?: () => Promise<void>
}
const REQ: Record<ReqKind, string> = { product: "Product request", refund: "Refund", overcharge: "Overcharge", issue: "Machine problem" }
const CLOSED = ["stocked", "declined", "refunded", "denied", "fixed"]

/** Reads every row, 1,000 at a time (the most one request returns). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < 20; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999)
    if (error) throw error
    out.push(...(data as T[]))
    if ((data as T[]).length < 1000) break
  }
  return out
}

/** One source failing never hides the others: its name comes back in `missing`. */
export async function loadCompleted(): Promise<{ items: DoneItem[]; missing: string[] }> {
  type Todo = { id: string; body: string; done_at: string; due_on: string | null }
  type Rem = Pick<Entry, "id" | "account_id" | "kind" | "body"> & { done_at: string; ops_accounts: { name: string } | null }
  type Pay = { id: string; paid_on: string; due_on: string; amount: number | null; created_at: string; ops_money_bills: { name: string } | null }
  type Req = { id: string; kind: ReqKind; status: string; product: string | null; issue: string | null; status_changed_at: string; machine: { venue: string } | null }
  type Stmt = { id: string; contract_id: string; period_start: string; amount: number | null; locked_at: string; ops_contracts: { name: string } | null }
  const at = (ts: string) => ({ day: tsDay(ts), sort: ts })
  const sources: [string, () => Promise<DoneItem[]>][] = [
    ["your tasks", async () => (await all<Todo>((a, b) => supabase.from("ops_todos").select("id, body, due_on, done_at").not("done_at", "is", null).order("done_at", { ascending: false }).order("id").range(a, b)))
      .map((t) => ({ key: `task-${t.id}`, kind: "task", title: t.body, sub: t.due_on ? `Your task · was due ${shortDate(t.due_on)}` : "Your task", ...at(t.done_at), putBack: () => setTodoDone(t.id, false) }))],
    ["account reminders", async () => (await all<Rem>((a, b) => supabase.from("ops_account_entries").select("id, account_id, kind, body, done_at, ops_accounts(name)").not("done_at", "is", null).order("done_at", { ascending: false }).order("id").range(a, b)))
      .map((r) => ({ key: `rem-${r.id}`, kind: "reminder", title: reminderTitle(r), sub: `Reminder · ${r.ops_accounts?.name ?? "Account"}`, ...at(r.done_at), to: `/accounts/${r.account_id}`, putBack: () => setReminderDone([r.id], false) }))],
    ["bills", async () => (await all<Pay>((a, b) => supabase.from("ops_money_bill_payments").select("id, paid_on, due_on, amount, created_at, ops_money_bills(name)").order("paid_on", { ascending: false }).order("id").range(a, b)))
      .map((x) => ({ key: `bill-${x.id}`, kind: "bill", title: `${x.ops_money_bills?.name ?? "Bill"} paid`, sub: `${x.amount ? `${usd(Number(x.amount), true)} · ` : ""}was due ${shortDate(x.due_on)}`, day: x.paid_on, sort: `${x.paid_on}T${x.created_at.slice(11)}`, to: "/money/bills" }))],
    ["customer requests", async () => (await all<Req>((a, b) => supabase.from("customer_requests").select("id, kind, status, product, issue, status_changed_at, machine:machines(venue)").in("status", CLOSED).not("status_changed_at", "is", null).order("status_changed_at", { ascending: false }).order("id").range(a, b)))
      .map((r) => ({ key: `req-${r.id}`, kind: "request", title: `${r.product ?? r.issue ?? REQ[r.kind]}: ${statusOf(r.kind, r.status).label.toLowerCase()}`, sub: `${REQ[r.kind]} · ${r.machine?.venue ?? "Machine"}`, ...at(r.status_changed_at), to: "/requests" }))],
    ["venue statements", async () => (await all<Stmt>((a, b) => supabase.from("ops_venue_statements").select("id, contract_id, period_start, amount, locked_at, ops_contracts(name)").eq("source", "ops").not("locked_at", "is", null).order("locked_at", { ascending: false }).order("id").range(a, b)))
      .map((s) => ({ key: `stmt-${s.id}`, kind: "statement", title: `${s.ops_contracts?.name ?? "Venue"}: ${monthLabel(s.period_start)} statement locked`, sub: s.amount ? usd(Number(s.amount), true) : "Venue statement", ...at(s.locked_at), to: `/accounts/statements/${s.contract_id}/${s.period_start.slice(0, 7)}` }))],
  ]
  const got = await Promise.allSettled(sources.map(([, load]) => load()))
  return {
    items: got.flatMap((g) => (g.status === "fulfilled" ? g.value : [])).sort((a, b) => b.day.localeCompare(a.day) || b.sort.localeCompare(a.sort)),
    missing: sources.flatMap(([name], i) => (got[i].status === "rejected" ? [name] : [])),
  }
}
