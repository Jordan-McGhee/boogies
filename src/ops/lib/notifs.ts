import { useEffect, useSyncExternalStore } from "react"
import { supabase } from "@/ops/lib/supabase"

export type Notif = {
  id: string; kind: "edit" | "trip" | "expiry" | "low" | "request" | "notice" | "reminder"; title: string; body: string | null
  link: string | null; trip_id: string | null; created_at: string; read_at: string | null; dismissed_at?: string | null
}

// One shared list for the bell, the Notifications page and the Home alert (owner only).
let list: Notif[] = []
let loaded = false
const subs = new Set<() => void>()
const emit = (next: Notif[]) => { list = next; loaded = true; subs.forEach((f) => f()) }

async function refresh() {
  const { data } = await supabase.from("ops_notifications")
    .select("id, kind, title, body, link, trip_id, created_at, read_at")
    .is("dismissed_at", null).order("created_at", { ascending: false }).limit(100)
  if (data) emit(data as Notif[])
}

/** Every notification that was cleared, newest first. Clearing only hides one from the main list. */
export async function listCleared(): Promise<Notif[]> {
  const out: Notif[] = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from("ops_notifications")
      .select("id, kind, title, body, link, trip_id, created_at, read_at, dismissed_at")
      .not("dismissed_at", "is", null).order("created_at", { ascending: false }).order("id").range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data as Notif[]))
    if (data.length < 1000) break
  }
  return out
}

const now = () => new Date().toISOString()

export const notifs = {
  refresh,
  async markRead(id: string) {
    emit(list.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: now() } : n)))
    await supabase.from("ops_notifications").update({ read_at: now() }).eq("id", id).is("read_at", null)
  },
  async markAllRead() {
    emit(list.map((n) => (n.read_at ? n : { ...n, read_at: now() })))
    await supabase.from("ops_notifications").update({ read_at: now() }).is("read_at", null)
  },
  async dismiss(id: string) {
    emit(list.filter((n) => n.id !== id))
    await supabase.from("ops_notifications").update({ dismissed_at: now() }).eq("id", id)
  },
  async restore(n: Notif) {
    emit([n, ...list.filter((x) => x.id !== n.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)))
    await supabase.from("ops_notifications").update({ dismissed_at: null }).eq("id", n.id)
  },
  async clearAll() {
    const ids = list.map((n) => n.id)
    emit([])
    if (ids.length) await supabase.from("ops_notifications").update({ dismissed_at: now() }).in("id", ids)
  },
}

const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } }

/** Live list of notifications that haven't been cleared. Polls every minute while open. */
export function useNotifs(enabled = true) {
  const value = useSyncExternalStore(subscribe, () => list)
  useEffect(() => {
    if (!enabled) return
    if (!loaded) refresh()
    const t = setInterval(refresh, 60_000)
    const onFocus = () => refresh()
    window.addEventListener("focus", onFocus)
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus) }
  }, [enabled])
  return enabled ? value : []
}

/** True once the first load has finished. */
export const useNotifsLoaded = () => useSyncExternalStore(subscribe, () => loaded)
