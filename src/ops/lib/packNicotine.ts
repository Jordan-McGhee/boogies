// Nicotine packing list: empty slots per machine from VTM, held to what's in storage. Vapes are packed
// by flavor, because each aisle sells one flavor, even though Stock counts them as one pool.
import { listMachines, type Machine } from "@/ops/lib/api"
import { addDays, today } from "@/ops/lib/format"
import { loadStock, nicKind, VAPE_POOL, type NicKind } from "@/ops/lib/stock"
import { allRows, productKey } from "@/ops/lib/machineLoads"
import { supabase } from "@/ops/lib/supabase"
import { listVtm, type VtmMachine } from "@/ops/lib/vtm"

export type NicItem = {
  item: string; kind: NicKind; image: string | null; aisles: number[]; now: number; max: number; empty: number
  /** What to bring: the empty slots, or less when storage doesn't have enough for every machine picked. */
  qty: number; stored: number | null; sold7: number; sold30: number
}
export type NicData = { machines: Machine[]; vtm: VtmMachine[]; stored: Map<string, number | null>; sold: Map<string, number>; sold7: Map<string, number>; updated: string | null }

export async function loadNicotine(): Promise<NicData> {
  const [machines, vtm, stock, units] = await Promise.all([
    listMachines("nicotine_tobacco"), listVtm(), loadStock("nicotine"),
    allRows<{ machine_no: string; product_name: string; day: string; units: number }>((a, b) => supabase.from("ops_vtm_units_daily").select("machine_no, product_name, day, units").gt("day", addDays(today(), -30)).order("day").order("machine_no").order("product_name").range(a, b)),
  ])
  if (units.error) throw units.error
  const stored = new Map<string, number | null>()
  for (const r of stock.rows) {
    if (r.vertical !== "nicotine_tobacco") continue
    if (r.item === VAPE_POOL) for (const s of r.pool ?? []) stored.set(productKey(s.name), s.left)
    else stored.set(productKey(r.item), r.have)
  }
  const sold = new Map<string, number>(), sold7 = new Map<string, number>()
  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n)
  for (const u of units.data) {
    const k = `${u.machine_no}|${productKey(u.product_name)}`
    add(sold, k, u.units)
    if (u.day > addDays(today(), -7)) add(sold7, k, u.units)
  }
  return { machines, vtm, stored, sold, sold7, updated: vtm.map((m) => m.updated_at).sort()[0] ?? null }
}

/** One list per picked machine. When storage is short, the machine that sells the item fastest is filled first. */
export function nicLists(d: NicData, picked: string[]): Map<string, NicItem[]> {
  const out = new Map<string, NicItem[]>()
  for (const v of d.vtm) {
    if (!v.machine_id || !picked.includes(v.machine_id)) continue
    const items = new Map<string, NicItem>()
    for (const a of v.aisles) {
      if (!a.product_name) continue
      const e = items.get(a.product_name) ?? { item: a.product_name, kind: nicKind(a.product_name), image: a.image_url, aisles: [], now: 0, max: 0, empty: 0, qty: 0, stored: d.stored.get(productKey(a.product_name)) ?? null, sold7: d.sold7.get(`${v.machine_no}|${productKey(a.product_name)}`) ?? 0, sold30: d.sold.get(`${v.machine_no}|${productKey(a.product_name)}`) ?? 0 }
      e.aisles.push(a.aisle_no); e.now += a.current_stock; e.max += a.max_stock
      e.empty += Math.max(0, a.max_stock - a.current_stock); e.qty = e.empty
      items.set(a.product_name, e)
    }
    out.set(v.machine_id, [...items.values()].filter((i) => i.empty > 0).sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item)))
  }
  const byItem = new Map<string, NicItem[]>()
  for (const i of [...out.values()].flat()) byItem.set(i.item, [...(byItem.get(i.item) ?? []), i])
  for (const list of byItem.values()) {
    let left = list[0].stored
    if (left === null) continue
    for (const i of [...list].sort((a, b) => b.sold30 - a.sold30 || a.now / a.max - b.now / b.max)) { i.qty = Math.min(i.empty, left); left -= i.qty }
  }
  return out
}
