// Packing and shopping lists made by AI. The app's own math makes the starting list; AI may change
// quantities, each with a reason, and ops-ai holds every change to hard limits (lists.ts there).
// The latest list of each kind is saved, so the team packs from the same one.
import { useEffect, useSyncExternalStore } from "react"
import { today } from "@/ops/lib/format"
import { callFunction, supabase } from "@/ops/lib/supabase"

export type ListChange = { where: string; item: string; was: number; qty: number; max: number; stored: number | null; why: string }
export type ListAdd = { item: string; name: string; store: string; qty: number; pack: string; each: number | null; why: string }
type Body = { summary: string; notes: string[]; changes: ListChange[]; adds: ListAdd[] }
export type AiList = Body & { made_at: string; for_day: string }
export type ListKind = "pack:mini" | "pack:nicotine" | "shopping"
/** One line sent to AI. `max` is the most it may set; lines with the same item share `stored`. */
export type ListLine = { where: string; place: string; item: string; name: string; qty: number; max: number; stored: number | null; info: Record<string, unknown> }
export type ListInput = { lines: ListLine[]; candidates?: (Omit<ListAdd, "qty" | "why"> & { max: number; info: Record<string, unknown> })[]; context: Record<string, unknown> }

type State = { list: AiList | null; use: boolean; undone: string[]; busy: boolean; error: string | null; saved: boolean }
const EMPTY: State = { list: null, use: true, undone: [], busy: false, error: null, saved: true }
const store = new Map<ListKind, State>()
const subs = new Set<() => void>()
const put = (k: ListKind, s: Partial<State>) => { store.set(k, { ...(store.get(k) ?? EMPTY), ...s }); subs.forEach((f) => f()) }

export const changeKey = (where: string, item: string) => `${where}|${item}`

async function read(kind: ListKind) {
  const { data, error } = await supabase.from("ops_ai_lists").select("for_day, made_at, body, undone").eq("kind", kind).maybeSingle()
  if (error || store.get(kind)?.busy) return // before its SQL is run there is nothing to show
  // A list is for one day. After that the app's math is newer.
  if (!data || data.for_day < today()) { if (store.get(kind)?.saved !== false) put(kind, { list: null, undone: [] }); return }
  put(kind, { list: { ...(data.body as Body), for_day: data.for_day, made_at: data.made_at }, undone: data.undone ?? [], saved: true })
}

export function useAiList(kind: ListKind) {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => store.get(kind) ?? EMPTY)
  useEffect(() => { void read(kind) }, [kind])
  const by = new Map((s.use ? s.list?.changes ?? [] : []).filter((c) => !s.undone.includes(changeKey(c.where, c.item))).map((c) => [changeKey(c.where, c.item), c]))
  return {
    ...s,
    /**
     * The change AI made to one line, held between 0 and `max`. Dropped once the app's own number
     * has moved well away from the one AI saw, such as after a restock.
     */
    change: (where: string, item: string, math: number, max = Infinity) => {
      const c = by.get(changeKey(where, item))
      if (!c || Math.abs(math - c.was) > Math.max(2, c.was * 0.25)) return undefined
      const qty = Math.max(0, Math.min(c.qty, c.max, max))
      return qty === math ? undefined : { ...c, qty }
    },
    adds: s.use ? (s.list?.adds ?? []).filter((a) => !s.undone.includes(changeKey("add", a.item))) : [],
    run: async (for_day: string, input: ListInput | (() => Promise<ListInput>)) => {
      put(kind, { busy: true, error: null })
      try {
        const data = typeof input === "function" ? await input() : input
        const { saved, ...list } = await callFunction<AiList & { saved: boolean }>("ops-ai", { mode: "list", kind, for_day, today: today(), ...data })
        put(kind, { list, saved, use: true, undone: [], busy: false })
      } catch (e) { put(kind, { busy: false, error: e instanceof Error ? e.message : String(e) }) }
    },
    dismiss: () => put(kind, { error: null }),
    setUse: (use: boolean) => put(kind, { use }),
    undo: async (where: string, item: string) => {
      const undone = [...(store.get(kind) ?? EMPTY).undone, changeKey(where, item)]
      put(kind, { undone })
      if (!s.saved) return
      const { error } = await supabase.from("ops_ai_lists").update({ undone }).eq("kind", kind)
      if (error) put(kind, { error: `That undo isn't saved for the team: ${error.message}.` })
    },
    clear: async () => {
      put(kind, EMPTY)
      const { error } = await supabase.from("ops_ai_lists").delete().eq("kind", kind)
      if (error && error.code !== "42P01" && error.code !== "PGRST205") put(kind, { error: `Couldn't delete the saved list: ${error.message}.` })
    },
  }
}
export type AiListState = ReturnType<typeof useAiList>

/** Undoing a cut can leave a raise elsewhere with nothing behind it: trim raises back to what storage has. */
export function holdToStorage<T extends { item: string; qty: number; bring: number; stored: number | null }>(rows: T[]): T[] {
  const over = new Map<string, number>()
  for (const r of rows) if (r.stored !== null) over.set(r.item, (over.get(r.item) ?? -r.stored) + r.bring)
  return rows.map((r) => {
    const o = over.get(r.item) ?? 0
    if (o <= 0 || r.bring <= r.qty) return r
    const cut = Math.min(o, r.bring - r.qty)
    over.set(r.item, o - cut)
    return { ...r, bring: r.bring - cut }
  })
}
