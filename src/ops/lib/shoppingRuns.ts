// Shopping runs: trips to the store to buy stock. One run per person per day; every receipt
// from that day can join it, so a Costco + Regal morning is one trip with two receipts.
import { createTrip } from "@/ops/lib/api"
import { supabase } from "@/ops/lib/supabase"
import { usd } from "@/ops/lib/money"

export type RunReceipt = { id: string; vendor: string | null; total: number | null; receipt_date: string | null; trip_id: string | null }
const SEL = "id, vendor, total, receipt_date, trip_id"
const num = (r: RunReceipt): RunReceipt => ({ ...r, total: r.total == null ? null : Number(r.total) })

/** The shopping run this person logged on that day, if any. */
export async function shoppingRunOn(memberId: string, date: string): Promise<{ id: string; miles: number; notes: string | null } | null> {
  const { data, error } = await supabase.from("ops_trips").select("id, miles, notes")
    .eq("kind", "shopping").eq("member_id", memberId).eq("trip_date", date).is("archived_at", null)
    .order("created_at").limit(1).maybeSingle()
  if (error) throw error
  return data ? { id: data.id, miles: Number(data.miles), notes: data.notes } : null
}

/** Miles on the last shopping run, to suggest for the next one. */
export async function lastShoppingMiles(memberId: string): Promise<number | null> {
  const { data } = await supabase.from("ops_trips").select("miles").eq("kind", "shopping").eq("member_id", memberId)
    .is("archived_at", null).gt("miles", 0).order("trip_date", { ascending: false }).limit(1).maybeSingle()
  return data ? Number(data.miles) : null
}

export async function tripReceipts(tripId: string): Promise<RunReceipt[]> {
  const { data, error } = await supabase.from("ops_money_receipts").select(SEL).eq("trip_id", tripId).order("created_at")
  if (error) throw error
  return ((data ?? []) as RunReceipt[]).map(num)
}

/** Receipts from that day that aren't on a run yet. */
export async function looseReceipts(date: string): Promise<RunReceipt[]> {
  const { data, error } = await supabase.from("ops_money_receipts").select(SEL).eq("receipt_date", date).is("trip_id", null)
    .neq("status", "error").order("created_at")
  if (error) throw error
  return ((data ?? []) as RunReceipt[]).map(num)
}

const storeLine = (rs: RunReceipt[]) => rs.map((r) => `${r.vendor ?? "Receipt"} ${usd(r.total, true)}`).join(" · ")

export async function linkReceipts(tripId: string, ids: string[]) {
  if (!ids.length) return
  const { error } = await supabase.from("ops_money_receipts").update({ trip_id: tripId }).in("id", ids)
  if (error) throw error
}

/**
 * Puts a receipt on that day's shopping run, starting the run if there isn't one.
 * Returns the trip id and whether it was new.
 */
export async function logShoppingRun(opts: { memberId: string; receipt: RunReceipt; date: string; miles: number; hours: number }) {
  const found = await shoppingRunOn(opts.memberId, opts.date)
  if (found) {
    await linkReceipts(found.id, [opts.receipt.id])
    const line = storeLine([opts.receipt])
    const notes = found.notes ? (found.notes.includes(line) ? found.notes : `${found.notes} · ${line}`) : line
    const patch: { notes: string; miles?: number } = { notes }
    if (!found.miles && opts.miles) patch.miles = opts.miles
    const { error } = await supabase.from("ops_trips").update(patch).eq("id", found.id)
    if (error) throw error
    return { id: found.id, created: false }
  }
  const id = await createTrip({
    kind: "shopping", member_id: opts.memberId, trip_date: opts.date, hours: opts.hours, miles: opts.miles,
    notes: storeLine([opts.receipt]), source: "form", machine_ids: [], flags: [],
  })
  await linkReceipts(id, [opts.receipt.id])
  return { id, created: true }
}
