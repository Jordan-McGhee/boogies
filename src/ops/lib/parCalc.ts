// Mini market par estimate: full slot minus HaHa sales since the machine's last logged restock.
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { defaultPar } from "@/ops/lib/parRules"
import type { Machine, ParMachine, ParSales } from "@/ops/lib/api"

export type When = "now" | "next"
export type ParStatus = "ok" | "low" | "out" | "slow"
export type ParRow = ParSales & { key: string; par: number; lanes: number; guess: boolean; edited: boolean; left: number; pct: number; need: number; status: ParStatus }

export function rowsFor(m: Machine, d: ParMachine, overrides: Map<string, number>, when: When) {
  const next = addDays(d.last_restock, d.cycle_days)
  const ahead = when === "next" ? Math.max(0, daysBetween(today(), next)) : 0
  const rows: ParRow[] = d.items.map((i) => {
    const key = `${m.id}:${i.product_id}`
    const def = defaultPar(m.name, i.name)
    const o = i.product_id ? overrides.get(key) : undefined
    const par = o ?? def.par
    const left = Math.max(0, Math.round(par - i.sold - i.rate * ahead))
    const pct = par ? left / par : 0
    const slow = i.in_layout && d.cycles >= 3 && i.recent.every((x) => x === 0) && i.sold === 0
    const need = Math.ceil(Math.max(0, ...i.recent, i.rate * d.cycle_days))
    const status: ParStatus = slow ? "slow" : left === 0 ? "out" : pct <= 0.34 ? "low" : "ok"
    return { ...i, key, par, lanes: def.lanes, guess: def.guess && o === undefined, edited: o !== undefined, left, pct, need, status }
  })
  return { rows, next, ahead }
}

/** Whole-machine totals for a tile: % of par left, and how many items are low. */
export function parTotals(m: Machine, d: ParMachine, overrides: Map<string, number>, when: When = "now") {
  const r = rowsFor(m, d, overrides, when)
  const shown = r.rows.filter((x) => x.par > 0)
  const par = shown.reduce((a, x) => a + x.par, 0)
  const left = shown.reduce((a, x) => a + x.left, 0)
  return { ...r, par, left, pct: par ? Math.round((left / par) * 100) : 0, short: shown.filter((x) => x.status === "low" || x.status === "out").length }
}
