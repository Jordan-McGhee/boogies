// Nicotine & tobacco machines: real aisle stock from VTM, copied hourly by the money-sync function.
import { supabase } from "@/ops/lib/supabase"

export type VtmAisle = {
  machine_no: string; aisle_no: number; product_name: string | null; image_url: string | null
  current_stock: number; max_stock: number; alert_threshold: number; price: number | null; faulted: boolean; updated_at: string
}
export type VtmMachine = {
  machine_no: string; machine_id: string | null; name: string; status: string | null; last_seen: string | null
  expires_on: string | null; updated_at: string; aisles: VtmAisle[]
}
export type AisleStatus = "out" | "low" | "ok" | "fault"

export function aisleStatus(a: VtmAisle): AisleStatus {
  if (a.faulted) return "fault"
  if (a.current_stock <= 0) return "out"
  if (a.current_stock <= a.alert_threshold) return "low"
  return "ok"
}

/** VTM names machines like "Boogie's x Estoria"; show just the venue. */
export const vtmName = (n: string) => n.replace(/^boogie[’']?s\s*x\s*/i, "").trim() || n

export async function listVtm(): Promise<VtmMachine[]> {
  const [m, a] = await Promise.all([
    supabase.from("ops_vtm_machines").select("*").order("name"),
    supabase.from("ops_vtm_aisles").select("*").order("aisle_no"),
  ])
  // Before the VTM SQL is run the tables don't exist yet: show nothing rather than an error.
  if (m.error?.code === "42P01" || a.error?.code === "42P01") return []
  if (m.error) throw m.error
  if (a.error) throw a.error
  const aisles = (a.data ?? []) as VtmAisle[]
  return ((m.data ?? []) as Omit<VtmMachine, "aisles">[]).map((x) => ({ ...x, aisles: aisles.filter((y) => y.machine_no === x.machine_no) }))
}
