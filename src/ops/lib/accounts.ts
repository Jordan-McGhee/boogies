// Accounts: the venues, with their key dates, notes and reminders, read next to sales and trips.
// Owner only (row level security enforces it).
import { toast } from "sonner"
import { PHOTO_BUCKET, supabase } from "@/ops/lib/supabase"
import { addNotices, listMachines, type Machine } from "@/ops/lib/api"
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { firstSales, getSettings, listSales, listTerms, termsOn, type SalesDay, type Terms } from "@/ops/lib/money"
import { verticalOf, type Vertical } from "@/ops/lib/verticals"

export type EntryKind = "key_date" | "note" | "reminder"
export const ENTRY_LABEL: Record<EntryKind, string> = { key_date: "Key date", note: "Note", reminder: "Reminder" }

export type Entry = {
  id: string; account_id: string; kind: EntryKind; body: string; entry_on: string; trip_id: string | null
  photo_paths: string[]; remind_on: string | null; done_at: string | null; created_at: string
}
export type Account = {
  id: string; name: string; contact_name: string | null; contact_info: string | null; pinned_note: string | null
  machines: Machine[]; vertical: Vertical
  /** Go-live day: the one set in Money, else the first real sale. */
  opened: string | null
  /** Day -> sales after refunds, all of the account's machines together. */
  sales: Map<string, number>
  terms: Terms[]
}
export type AccountTrip = {
  id: string; trip_date: string; hours: number; miles: number; notes: string | null; who: string | null
  /** This account's machines on the trip, with the note each one got. */
  machines: { machine_id: string; note: string | null }[]
}

const ENTRY_SELECT = "id, account_id, kind, body, entry_on, trip_id, photo_paths, remind_on, done_at, created_at"

export async function listEntries(): Promise<Entry[]> {
  const out: Entry[] = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from("ops_account_entries").select(ENTRY_SELECT)
      .order("entry_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data as Entry[]))
    if (data.length < 1000) break
  }
  return out
}

/** Names and machines only: what the log form and the entry form need. */
export async function listAccountNames(): Promise<{ id: string; name: string; machine_ids: string[] }[]> {
  const { data, error } = await supabase.from("ops_accounts").select("id, name, ops_account_machines(machine_id)").order("name")
  if (error) throw error
  return (data as unknown as { id: string; name: string; ops_account_machines: { machine_id: string }[] }[])
    .map((a) => ({ id: a.id, name: a.name, machine_ids: a.ops_account_machines.map((m) => m.machine_id) }))
}

export async function loadAccounts(): Promise<Account[]> {
  const [rows, machines, sales, terms, settings] = await Promise.all([
    supabase.from("ops_accounts").select("id, name, contact_name, contact_info, pinned_note, ops_account_machines(machine_id)").order("name"),
    listMachines("all"), listSales("2000-01-01"), listTerms(), getSettings(),
  ])
  if (rows.error) throw rows.error
  const first = firstSales(sales)
  const liveFrom = (settings.checks.live_from ?? {}) as Record<string, string>
  type Row = Pick<Account, "id" | "name" | "contact_name" | "contact_info" | "pinned_note"> & { ops_account_machines: { machine_id: string }[] }
  return (rows.data as unknown as Row[]).map(({ ops_account_machines, ...a }) => {
    const ids = ops_account_machines.map((m) => m.machine_id)
    const ms = machines.filter((m) => ids.includes(m.id))
    return {
      ...a, machines: ms, vertical: verticalOf(ms[0]?.kind),
      opened: ids.map((id) => liveFrom[id] ?? first.get(id)).filter((x): x is string => !!x).sort()[0] ?? null,
      // Test sales before a machine's opening day don't count.
      sales: byDay(sales.filter((s) => ids.includes(s.machine_id) && s.day >= (liveFrom[s.machine_id] ?? ""))),
      terms: ids.map((id) => terms.get(id)).filter((x): x is Terms => !!x).map((x) => termsOn(x, today())),
    }
  }).filter((a) => a.machines.length > 0)
}

// Refunds are already out of gross (money-sync leaves them out), so they aren't taken off again here.
const byDay = (rows: SalesDay[]) => {
  const m = new Map<string, number>()
  for (const s of rows) m.set(s.day, (m.get(s.day) ?? 0) + s.gross)
  return m
}

/** Restocks at these machines, newest first. Looks back `days`. */
export async function listAccountTrips(machineIds: string[], days = 800): Promise<AccountTrip[]> {
  if (!machineIds.length) return []
  const { data, error } = await supabase.from("ops_trips")
    .select("id, trip_date, hours, miles, notes, ops_members(display_name), ops_trip_machines!inner(machine_id, note)")
    .is("archived_at", null).gte("trip_date", addDays(today(), -days)).in("ops_trip_machines.machine_id", machineIds)
    .order("trip_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000)
  if (error) throw error
  type Row = Omit<AccountTrip, "who" | "machines"> & { ops_members: { display_name: string } | null; ops_trip_machines: AccountTrip["machines"] }
  return (data as unknown as Row[]).map(({ ops_members, ops_trip_machines, ...t }) => ({
    ...t, hours: Number(t.hours), miles: Number(t.miles), who: ops_members?.display_name ?? null, machines: ops_trip_machines,
  }))
}

// ───────────── Saving ─────────────

export type EntryInput = Pick<Entry, "kind" | "body" | "entry_on" | "trip_id" | "photo_paths" | "remind_on">

export async function addEntries(rows: (EntryInput & { account_id: string })[]): Promise<Entry[]> {
  if (!rows.length) return []
  const { data, error } = await supabase.from("ops_account_entries").insert(rows).select(ENTRY_SELECT)
  if (error) throw error
  return data as Entry[]
}

/** Saves an edit. A moved reminder starts over: it can email again and is no longer done. */
export async function updateEntry(old: Entry, patch: Partial<EntryInput>) {
  const moved = patch.remind_on !== undefined && patch.remind_on !== old.remind_on
  const { error } = await supabase.from("ops_account_entries").update({ ...patch, ...(moved ? { reminded_at: null, done_at: null } : {}) }).eq("id", old.id)
  if (error) throw error
}

export async function deleteEntry(e: Entry) {
  const { error } = await supabase.from("ops_account_entries").delete().eq("id", e.id)
  if (error) throw error
  await removeEntryPhotos(e.photo_paths)
}

/** Removes photo files unless another entry still uses them (one save to several accounts shares its photos). */
export async function removeEntryPhotos(paths: string[]) {
  if (!paths.length) return
  const { data, error } = await supabase.from("ops_account_entries").select("photo_paths").overlaps("photo_paths", paths)
  if (error) return
  const used = new Set((data ?? []).flatMap((r) => r.photo_paths as string[]))
  const free = paths.filter((x) => !used.has(x))
  if (free.length) await supabase.storage.from(PHOTO_BUCKET).remove(free)
}

export async function setReminderDone(ids: string[], done: boolean) {
  const { error } = await supabase.from("ops_account_entries").update({ done_at: done ? new Date().toISOString() : null }).in("id", ids)
  if (error) throw error
}

export async function linkEntryToTrip(entryId: string, tripId: string) {
  const { error } = await supabase.from("ops_account_entries").update({ trip_id: tripId }).eq("id", entryId)
  if (error) throw error
}

export async function saveAccountDetails(id: string, patch: Pick<Account, "contact_name" | "contact_info" | "pinned_note">) {
  const { error } = await supabase.from("ops_accounts").update(patch).eq("id", id)
  if (error) throw error
}

/** Entries that currently show to restockers as a notice. */
export async function sharedEntryIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from("ops_machine_notices").select("entry_id").not("entry_id", "is", null).is("cleared_at", null)
  if (error) throw error
  return new Set((data ?? []).map((r) => r.entry_id as string))
}

/** Puts an entry on its machines as a notice for restockers, or takes it down. */
export async function shareEntry(entry: Pick<Entry, "id" | "body" | "trip_id">, machineIds: string[], on: boolean) {
  const { error } = await supabase.from("ops_machine_notices").delete().eq("entry_id", entry.id)
  if (error) throw error
  if (on) await addNotices(machineIds.map((machine_id) => ({ machine_id, body: entry.body, product_ids: [], trip_id: entry.trip_id, entry_id: entry.id })))
}

export async function uploadEntryPhotos(files: File[]): Promise<string[]> {
  if (!files.length) return []
  const { data: u } = await supabase.auth.getUser()
  if (!u.user) throw new Error("Not signed in")
  const paths: string[] = []
  for (const f of files) {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
    const path = `${u.user.id}/accounts/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, f, { contentType: f.type || "image/jpeg" })
    if (!up.error) paths.push(path)
  }
  return paths
}

// ───────────── Reminders ─────────────

export const CHECK_DAYS = 28
export const reminderTitle = (e: Pick<Entry, "kind" | "body">) => (e.kind === "key_date" ? `Check sales since: ${e.body}` : e.body)
export const openReminders = (entries: Entry[]) =>
  entries.filter((e) => e.remind_on && !e.done_at).sort((a, b) => a.remind_on!.localeCompare(b.remind_on!))

/** Open reminders whose day has come, for Home. */
export async function dueReminders(): Promise<(Entry & { account: string })[]> {
  const { data, error } = await supabase.from("ops_account_entries").select(`${ENTRY_SELECT}, ops_accounts(name)`)
    .is("done_at", null).lte("remind_on", today()).order("remind_on")
  if (error) throw error
  return (data as unknown as (Entry & { ops_accounts: { name: string } | null })[]).map((e) => ({ ...e, account: e.ops_accounts?.name ?? "Account" }))
}

// ───────────── Sales math. Every window ends yesterday, so a half-finished day never counts. ─────────────

export function sumDays(sales: Map<string, number>, from: string, days: number) {
  let s = 0
  for (let i = 0; i < days; i++) s += sales.get(addDays(from, i)) ?? 0
  return s
}

/** Average a week over the last 28 full days, or since opening if that's shorter. Null under a week. */
export function weeklyAverage(a: Pick<Account, "sales" | "opened">, t = today()): number | null {
  if (!a.opened) return null
  const days = Math.min(28, daysBetween(a.opened, t))
  return days < 7 ? null : (sumDays(a.sales, addDays(t, -days), days) / days) * 7
}

/** The last `n` seven-day blocks, oldest first, ending yesterday. */
export const weekBlocks = (sales: Map<string, number>, n: number, t = today()) =>
  Array.from({ length: n }, (_, i) => { const from = addDays(t, -7 * (n - i)); return { from, total: sumDays(sales, from, 7) } })

export type Compare = {
  before: { from: string; total: number }[]; after: { from: string; total: number; days: number }[]
  daysIn: number; ready: string; done: boolean; low: number; high: number; beforeAvg: number; afterAvg: number
  /** Same weeks at the other accounts in this vertical, as a fraction. Null until all 28 days are in. */
  others: number | null
}

/** Four weeks before a day against the four weeks from it. Null if the account opened less than a week before it. */
export function compareAround(a: Account, day: string, peers: Account[], t = today()): Compare | null {
  if (!a.opened) return null
  const before = [4, 3, 2, 1].map((w) => addDays(day, -7 * w)).filter((from) => from >= a.opened!)
    .map((from) => ({ from, total: sumDays(a.sales, from, 7) }))
  if (!before.length) return null
  const daysIn = Math.max(0, Math.min(CHECK_DAYS, daysBetween(day, t)))
  const after = [0, 1, 2, 3].map((w) => ({ from: addDays(day, 7 * w), days: Math.min(7, daysIn - 7 * w) }))
    .filter((w) => w.days > 0).map((w) => ({ ...w, total: sumDays(a.sales, w.from, w.days) }))
  const done = daysIn === CHECK_DAYS
  const totals = before.map((b) => b.total)
  const span = before.length * 7
  const same = peers.filter((x) => x.id !== a.id && x.vertical === a.vertical && x.opened && x.opened <= addDays(day, -span))
  const was = same.reduce((s, x) => s + sumDays(x.sales, addDays(day, -span), span), 0) / span
  const now = same.reduce((s, x) => s + sumDays(x.sales, day, CHECK_DAYS), 0) / CHECK_DAYS
  return {
    before, after, daysIn, ready: addDays(day, CHECK_DAYS), done, low: Math.min(...totals), high: Math.max(...totals),
    beforeAvg: totals.reduce((s, x) => s + x, 0) / totals.length, afterAvg: after.reduce((s, x) => s + x.total, 0) / 4,
    others: done && was > 0 ? now / was - 1 : null,
  }
}

/** Big sales-moving holidays from `from` to `to`, to list beside a comparison. */
export function holidaysBetween(from: string, to: string): { day: string; name: string }[] {
  const out: { day: string; name: string }[] = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const nov1 = new Date(`${y}-11-01T12:00`).getDay()
    const thanks = 22 + ((4 - nov1 + 7) % 7)
    out.push({ day: `${y}-01-01`, name: "New Year's Day" }, { day: `${y}-07-04`, name: "July 4th" }, { day: `${y}-11-${thanks}`, name: "Thanksgiving" }, { day: `${y}-12-25`, name: "Christmas" })
  }
  return out.filter((h) => h.day >= from && h.day <= to)
}

export function commissionText(terms: Terms[]): string {
  const one = (t: Terms) => {
    const pct = `${Number((t.pct * 100).toFixed(2))}%`
    if (t.commission === "pct_net_sales") return `${pct} of sales after tax`
    if (t.commission === "pct_profit") return `${pct} of profit`
    if (t.commission === "pct_profit_min") return `${pct} of profit, at least $${t.monthly_min} a month`
    return "None"
  }
  return [...new Set(terms.map(one))].join(" · ") || "Not set"
}

// ── Log a restock: "Anything else at Park Tavern?" ──
export type Extra = { account_id: string; body: string; key: boolean }

/** Saves what was typed for the machines on the trip. The trip is already in, so a failure here only warns. */
export async function saveExtras(extras: Extra[], machineIds: string[], tripId: string, day: string) {
  const typed = extras.filter((x) => x.body.trim())
  if (!typed.length) return
  try {
    // Skip an account whose machine was unpicked again.
    const names = await listAccountNames()
    const rows = typed.filter((x) => names.find((a) => a.id === x.account_id)?.machine_ids.some((m) => machineIds.includes(m)))
    if (rows.length) await addEntries(rows.map((x) => ({
      account_id: x.account_id, kind: x.key ? "key_date" as const : "note" as const, body: x.body.trim(), entry_on: day,
      trip_id: tripId, photo_paths: [], remind_on: x.key ? addDays(day, CHECK_DAYS) : null,
    })))
  } catch (e) { toast.warning("Trip saved, but the account notes didn't", { description: `Add them from Accounts. ${e instanceof Error ? e.message : ""}` }) }
}
