import { useCallback, useEffect, useRef, useState } from "react"
import { PHOTO_BUCKET, callFunction, supabase } from "@/ops/lib/supabase"

// Mini markets not in service yet. They show as "coming soon" and can't be picked.
// Add a venue name here before a new machine starts getting restocked; remove it once it does.
const COMING_SOON = new Set<string>([])

export type TripKind = "mini_market" | "nicotine_tobacco" | "shopping"
export const KIND_LABEL: Record<TripKind, string> = { mini_market: "Mini market", nicotine_tobacco: "Nicotine & Tobacco", shopping: "Shopping run" }
/** Badge and calendar chip colours per trip type. */
export const KIND_CLS: Record<TripKind, string> = { mini_market: "bg-secondary text-primary", nicotine_tobacco: "bg-pink-500/15 text-pink-300", shopping: "bg-sky-500/15 text-sky-300" }

export type Machine = {
  id: string; name: string; type: string; city: string; haha_market_id: string | null
  soon: boolean; last_restock_on: string | null; kind: TripKind
}

/** Mini markets by default; bar machines with "nicotine_tobacco"; both with "all". */
export async function listMachines(kind: TripKind | "all" = "mini_market"): Promise<Machine[]> {
  let q = supabase.from("machines").select("id, venue, machine_type, city, haha_market_id, status, vertical").eq("status", "active")
  q = kind === "all" ? q.in("vertical", ["mini_market", "nicotine_tobacco"]) : q.eq("vertical", kind)
  const [{ data: ms, error }, { data: last }] = await Promise.all([
    q.order("venue"),
    supabase.rpc("ops_last_restocks"),
  ])
  if (error) throw error
  const lastBy = new Map<string, string | null>((last ?? []).map((r: { machine_id: string; last_restock_on: string | null }) => [r.machine_id, r.last_restock_on]))
  return (ms ?? [])
    .map((m) => ({
      id: m.id, name: m.venue, type: m.machine_type, city: m.city, haha_market_id: m.haha_market_id,
      soon: COMING_SOON.has(m.venue), last_restock_on: lastBy.get(m.id) ?? null, kind: m.vertical as TripKind,
    }))
    .sort((a, b) => Number(a.soon) - Number(b.soon) || a.name.localeCompare(b.name))
}

/** "MTI B3" stays as is; shorter labels for chips. */
export const shortName = (name: string) => name.replace(/^MTI\s+/, "")

export type Category = "drink" | "snack"
export type Product = { id: string; name: string; category: Category | null; haha_product_id: string | null; shelf_life_days: number | null }

export async function listProducts(): Promise<Product[]> {
  const { data, error } = await supabase.from("ops_products").select("id, name, category, haha_product_id, shelf_life_days").order("name")
  if (error) throw error
  return data as Product[]
}

export type StockItem = {
  id: string; qty: number; expires_on: string | null; expiry_is_estimate: boolean; location: "storage" | "machine"
  machine_id: string | null; product: { id: string; name: string } | null
}

/** Stock with a date on or before `until`, soonest first. */
export async function listExpiring(until: string): Promise<StockItem[]> {
  const { data, error } = await supabase.from("ops_stock_items")
    .select("id, qty, expires_on, expiry_is_estimate, location, machine_id, product:ops_products(id, name)")
    .is("removed_at", null).not("expires_on", "is", null).lte("expires_on", until).order("expires_on")
  if (error) throw error
  return data as unknown as StockItem[]
}

export type Trip = {
  id: string; trip_date: string; hours: number; miles: number; owed: number; notes: string | null
  source: "form" | "note" | "backfill"; paid_at: string | null; archived_at: string | null; member_id: string; created_at: string; kind: TripKind
  machine_ids: string[]; photo_count: number; edited: boolean; member_name: string | null
  /** Logged by the owner: counted up for tracking, never paid out. */
  owner_trip: boolean
}

const TRIP_SELECT = "id, trip_date, hours, miles, owed, notes, source, paid_at, archived_at, member_id, created_at, kind, ops_trip_machines(machine_id), ops_photos(count), ops_edit_log(count), ops_members(display_name, role)"

type TripRow = Omit<Trip, "machine_ids" | "photo_count" | "edited" | "member_name" | "owner_trip"> & {
  ops_trip_machines: { machine_id: string }[]; ops_photos: { count: number }[]; ops_edit_log: { count: number }[]
  ops_members: { display_name: string; role: string } | null
}
const toTrip = (r: TripRow): Trip => ({
  id: r.id, trip_date: r.trip_date, hours: Number(r.hours), miles: Number(r.miles), owed: Number(r.owed), notes: r.notes,
  source: r.source, paid_at: r.paid_at, archived_at: r.archived_at, member_id: r.member_id, created_at: r.created_at,
  machine_ids: r.ops_trip_machines.map((m) => m.machine_id), photo_count: r.ops_photos[0]?.count ?? 0,
  edited: (r.ops_edit_log[0]?.count ?? 0) > 0, member_name: r.ops_members?.display_name ?? null,
  kind: r.kind ?? "mini_market", owner_trip: r.ops_members?.role === "owner",
})

/** Trips this person can see: their own, or everyone's for the owner. */
export async function listTrips(): Promise<Trip[]> {
  const { data, error } = await supabase.from("ops_trips").select(TRIP_SELECT)
    .order("trip_date", { ascending: false }).order("created_at", { ascending: false })
  if (error) throw error
  return (data as unknown as TripRow[]).map(toTrip)
}

export async function getTrip(id: string): Promise<Trip | null> {
  const { data, error } = await supabase.from("ops_trips").select(TRIP_SELECT).eq("id", id).maybeSingle()
  if (error) throw error
  return data ? toTrip(data as unknown as TripRow) : null
}

export type Flag = { id: string; kind: "expiring" | "low"; item: string; machine_id: string | null; expires_on: string | null }
export type Photo = { id: string; storage_path: string; kind: string; machine_id: string | null; url: string }
export type Edit = { id: number; changed_at: string; changes: Record<string, [unknown, unknown]>; editor: string | null }

export async function getTripExtras(id: string) {
  const [flags, photos, edits, raw] = await Promise.all([
    supabase.from("ops_trip_flags").select("id, kind, item, machine_id, expires_on").eq("trip_id", id).order("created_at"),
    supabase.from("ops_photos").select("id, storage_path, kind, machine_id").eq("trip_id", id).order("created_at"),
    supabase.from("ops_edit_log").select("id, changed_at, changes, editor_id").eq("trip_id", id).order("changed_at", { ascending: false }),
    supabase.from("ops_trips").select("raw_note").eq("id", id).maybeSingle(),
  ])
  const rows = photos.data ?? []
  const signed = rows.length
    ? (await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 3600)).data ?? []
    : []
  return {
    flags: (flags.data ?? []) as Flag[],
    photos: rows.map((r, i) => ({ ...r, url: signed[i]?.signedUrl ?? "" })) as Photo[],
    edits: (edits.data ?? []).map((e) => ({ id: e.id, changed_at: e.changed_at, changes: e.changes, editor: e.editor_id })) as Edit[],
    rawNote: (raw.data?.raw_note as string | null) ?? null,
  }
}

/** Uploads photos for a trip into the signed-in user's own folder. Returns how many made it. */
export async function uploadPhotos(tripId: string, files: File[]): Promise<number> {
  const { data: u } = await supabase.auth.getUser()
  if (!u.user) throw new Error("Not signed in")
  let ok = 0
  for (const f of files) {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
    const path = `${u.user.id}/${tripId}/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, f, { contentType: f.type || "image/jpeg" })
    if (up.error) continue
    const row = await supabase.from("ops_photos").insert({ trip_id: tripId, storage_path: path, kind: "machine", uploaded_by: u.user.id })
    if (!row.error) ok++
  }
  return ok
}

export type NewTrip = {
  kind?: TripKind; member_id: string; trip_date: string; hours: number; miles: number; notes: string | null; raw_note?: string | null
  source: "form" | "note"; machine_ids: string[]
  /** machine id -> this trip's note for that machine. */
  machine_notes?: Record<string, string>
  /** Photos already uploaded with a draft, linked to the trip as it's created. */
  photo_paths?: string[]
  flags: { kind: "expiring" | "low"; item: string; machine_id?: string | null; expires_on?: string | null; product_id?: string | null }[]
}

export async function createTrip(t: NewTrip): Promise<string> {
  const { machine_ids, flags, machine_notes = {}, photo_paths = [], ...row } = t
  const { data, error } = await supabase.from("ops_trips").insert(row).select("id").single()
  if (error) throw error
  const id = data.id as string
  if (machine_ids.length) {
    const r = await supabase.from("ops_trip_machines").insert(machine_ids.map((m) => ({ trip_id: id, machine_id: m, note: machine_notes[m]?.trim() || null })))
    if (r.error) throw r.error
  }
  if (photo_paths.length) {
    const { data: u } = await supabase.auth.getUser()
    const r = await supabase.from("ops_photos").insert(photo_paths.map((path) => ({ trip_id: id, storage_path: path, kind: "machine", uploaded_by: u.user?.id })))
    if (r.error) throw r.error
  }
  if (flags.length) {
    const r = await supabase.from("ops_trip_flags").insert(flags.map((f) => ({ trip_id: id, ...f })))
    if (r.error) throw r.error
  }
  return id
}

export async function updateTrip(id: string, patch: { trip_date?: string; hours?: number; miles?: number; notes?: string | null }, machine_ids?: string[]) {
  const { error } = await supabase.from("ops_trips").update(patch).eq("id", id)
  if (error) throw error
  if (machine_ids) {
    // Only touch the machines that changed, so the others keep their notes.
    const { data: cur, error: e } = await supabase.from("ops_trip_machines").select("machine_id").eq("trip_id", id)
    if (e) throw e
    const had = (cur ?? []).map((r) => r.machine_id as string)
    const gone = had.filter((m) => !machine_ids.includes(m))
    const added = machine_ids.filter((m) => !had.includes(m))
    if (gone.length) {
      const del = await supabase.from("ops_trip_machines").delete().eq("trip_id", id).in("machine_id", gone)
      if (del.error) throw del.error
    }
    if (added.length) {
      const ins = await supabase.from("ops_trip_machines").insert(added.map((m) => ({ trip_id: id, machine_id: m })))
      if (ins.error) throw ins.error
    }
  }
}

/** Machine notes on one trip: machine id -> note. */
export async function getMachineNotes(tripId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("ops_trip_machines").select("machine_id, note").eq("trip_id", tripId)
  if (error) throw error
  return Object.fromEntries((data ?? []).filter((r) => r.note).map((r) => [r.machine_id, r.note as string]))
}

/** Saves changed machine notes on a trip. Each change lands in the edit history. */
export async function updateMachineNotes(tripId: string, notes: Record<string, string | null>) {
  for (const [machine_id, note] of Object.entries(notes)) {
    const { error } = await supabase.from("ops_trip_machines").update({ note: note?.trim() || null }).eq("trip_id", tripId).eq("machine_id", machine_id)
    if (error) throw error
  }
}

export type LastVisit = { machine_id: string; trip_id: string; trip_date: string; note: string; author: string | null }

/** Each machine's note from its latest trip, if that trip left one. */
export async function lastVisitNotes(): Promise<Map<string, LastVisit>> {
  const { data, error } = await supabase.rpc("ops_last_machine_notes")
  if (error) throw error
  return new Map((data as (Omit<LastVisit, "note"> & { note: string | null })[] ?? [])
    .filter((r): r is LastVisit => !!r.note?.trim()).map((r) => [r.machine_id, r]))
}

// ───────────── Usual miles from home ─────────────

/** Key for an exact set of machines, order ignored. */
export const machineSetKey = (ids: string[]) => [...ids].sort().join(",")

/**
 * Usual round-trip miles per exact machine set, from the first trip logged for that set by
 * anyone who leaves from the same place (ops_members.home_group). Empty if the RPC isn't there yet.
 */
export async function usualMiles(): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc("ops_usual_miles")
  if (error) return new Map()
  return new Map(((data as { machine_ids: string[]; miles: number }[]) ?? []).map((r) => [machineSetKey(r.machine_ids), Number(r.miles)]))
}

// ───────────── Trip drafts: one per person, saved as they work ─────────────

export type TripDraft = { id: string; member_id: string; payload: Record<string, unknown>; photo_paths: string[]; created_at: string; updated_at: string; member_name: string | null }
const DRAFT_SELECT = "id, member_id, payload, photo_paths, created_at, updated_at, ops_members(display_name)"
type DraftRow = Omit<TripDraft, "member_name"> & { ops_members: { display_name: string } | null }
const toDraft = (r: DraftRow): TripDraft => ({ ...r, member_name: r.ops_members?.display_name ?? null })

export async function getMyDraft(memberId: string): Promise<TripDraft | null> {
  const { data, error } = await supabase.from("ops_trip_drafts").select(DRAFT_SELECT).eq("member_id", memberId).maybeSingle()
  if (error) throw error
  return data ? toDraft(data as unknown as DraftRow) : null
}

/** Owner only: everyone else's drafts, newest first. */
export async function listOtherDrafts(memberId: string): Promise<TripDraft[]> {
  const { data, error } = await supabase.from("ops_trip_drafts").select(DRAFT_SELECT).neq("member_id", memberId).order("updated_at", { ascending: false })
  if (error) throw error
  return (data as unknown as DraftRow[]).map(toDraft)
}

export async function saveDraft(memberId: string, payload: Record<string, unknown>, photo_paths: string[]): Promise<string> {
  const { data, error } = await supabase.from("ops_trip_drafts")
    .upsert({ member_id: memberId, payload, photo_paths }, { onConflict: "member_id" }).select("updated_at").single()
  if (error) throw error
  return data.updated_at as string
}

/** Removes the draft. Pass `keepPhotos` once its photos belong to a submitted trip. */
export async function deleteDraft(memberId: string, photo_paths: string[], keepPhotos = false) {
  const { error } = await supabase.from("ops_trip_drafts").delete().eq("member_id", memberId)
  if (error) throw error
  if (!keepPhotos && photo_paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(photo_paths)
}

/** Uploads photos for a draft into the user's own drafts folder. Returns the paths that made it. */
export async function uploadDraftPhotos(files: File[]): Promise<string[]> {
  const { data: u } = await supabase.auth.getUser()
  if (!u.user) throw new Error("Not signed in")
  const paths: string[] = []
  for (const f of files) {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
    const path = `${u.user.id}/drafts/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, f, { contentType: f.type || "image/jpeg" })
    if (!up.error) paths.push(path)
  }
  return paths
}

/** Removes photos from a trip: the rows, then the files. */
export async function deleteTripPhotos(photos: { id: string; storage_path: string }[]) {
  if (!photos.length) return
  const { error } = await supabase.from("ops_photos").delete().in("id", photos.map((x) => x.id))
  if (error) throw error
  await supabase.storage.from(PHOTO_BUCKET).remove(photos.map((x) => x.storage_path))
}

/** Records photo changes in the trip's edit history. Best effort: the photos are already saved. */
export async function logPhotoChanges(tripId: string, added: number, removed: number) {
  if (!added && !removed) return
  await supabase.rpc("ops_log_photo_changes", { p_trip: tripId, p_added: added, p_removed: removed })
}

/** Best effort: removes draft photos someone took back out. */
export async function removePhotos(paths: string[]) {
  if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths)
}

export async function signedPhotoUrls(paths: string[]): Promise<string[]> {
  if (!paths.length) return []
  const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600)
  return paths.map((_, i) => data?.[i]?.signedUrl ?? "")
}

export async function markPaid(ids: string[], paid: boolean) {
  const { error } = await supabase.from("ops_trips").update({ paid_at: paid ? new Date().toISOString() : null }).in("id", ids)
  if (error) throw error
}

/** Owner only. Archived trips leave the main lists and totals but are kept. */
export async function archiveTrips(ids: string[], archived: boolean) {
  const { error } = await supabase.from("ops_trips").update({ archived_at: archived ? new Date().toISOString() : null }).in("id", ids)
  if (error) throw error
}

export type Member = { id: string; display_name: string; role: string }

export async function listMembers(): Promise<Member[]> {
  const { data, error } = await supabase.from("ops_members").select("id, display_name, role").order("display_name")
  if (error) throw error
  return data as Member[]
}

export type Notice = {
  id: string; machine_id: string; body: string; product_ids: string[]; trip_id: string | null
  created_at: string; author: string | null
}
/** A notice the AI suggested from a trip note, before anyone keeps it. */
export type NoticeDraft = { machine_id: string; body: string; product_ids: string[] }

export type Suggestion = NoticeDraft & { keep: boolean | null }

/** The AI hands back product names; turn them into ids. */
export const toSuggestions = (list: { machine_id: string; body: string; products: string[] }[] | undefined, products: Product[]): Suggestion[] =>
  (list ?? []).map((n) => ({
    machine_id: n.machine_id, body: n.body, keep: null,
    product_ids: n.products.map((name) => products.find((p) => p.name === name)?.id).filter((x): x is string => !!x),
  }))

export async function listNotices(): Promise<Notice[]> {
  const { data, error } = await supabase.from("ops_machine_notices")
    .select("id, machine_id, body, product_ids, trip_id, created_at, author:ops_members!ops_machine_notices_created_by_fkey(display_name)")
    .is("cleared_at", null).order("created_at", { ascending: false })
  if (error) throw error
  return (data as unknown as (Omit<Notice, "author"> & { author: { display_name: string } | null })[])
    .map((n) => ({ ...n, author: n.author?.display_name ?? null }))
}

export async function addNotices(rows: (NoticeDraft & { trip_id?: string | null; entry_id?: string })[]) {
  if (!rows.length) return
  const { error } = await supabase.from("ops_machine_notices").insert(rows)
  if (error) throw error
}

export async function updateNotice(id: string, patch: { body?: string; product_ids?: string[]; cleared?: boolean }) {
  const { cleared, ...rest } = patch
  const row = { ...rest, ...(cleared === undefined ? {} : { cleared_at: cleared ? new Date().toISOString() : null }) }
  const { error } = await supabase.from("ops_machine_notices").update(row).eq("id", id)
  if (error) throw error
}

/** Turns "low on cokes, red bull and maybe takis" into ["cokes", "red bull", "takis"]. */
export function splitList(text: string): string[] {
  return text.split(/,|;|\n|\band\b|&|\+/i)
    .map((s) => s.replace(/^\s*(low on|almost out of|out of|need more|need|maybe|grab more|more)\s+/i, "").trim())
    .filter((s) => s.length > 1)
}

/** Small loader: runs `fn` on mount and whenever `reload` is called. */
export function useData<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const reload = useCallback(async () => {
    setLoading(true)
    try { setData(await fnRef.current()); setError(null) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, deps)
  return { data, error, loading, reload, setData }
}

// ───────────── Par levels ─────────────

export type ParSales = {
  product_id: string | null; haha_product_id: string; name: string; category: Category | null
  in_layout: boolean; sold: number; recent: number[]; rate: number
}
export type ParMachine = { last_restock: string; cycles: number; cycle_days: number; items: ParSales[] }

/** Layout + sales per restock cycle, from HaHa (Edge Function haha-par). */
export const fetchParSales = (machine_ids: string[]) =>
  callFunction<{ machines: Record<string, ParMachine> }>("haha-par", { machine_ids })

/** Owner overrides: "machineId:productId" -> par. Empty if the table isn't there yet. */
export async function listParOverrides(): Promise<Map<string, number>> {
  const { data, error } = await supabase.from("ops_par_levels").select("machine_id, product_id, par")
  if (error) return new Map()
  return new Map((data ?? []).map((r) => [`${r.machine_id}:${r.product_id}`, r.par as number]))
}

export async function setParOverride(machine_id: string, product_id: string, par: number | null) {
  const q = par === null
    ? supabase.from("ops_par_levels").delete().eq("machine_id", machine_id).eq("product_id", product_id)
    : supabase.from("ops_par_levels").upsert({ machine_id, product_id, par }, { onConflict: "machine_id,product_id" })
  const { error } = await q
  if (error) throw error
}
