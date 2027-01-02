// Financial health score: the same 8 areas, weights and cutoffs as Jordan's
// "Boogie's financial health" dashboard, worked out from the live books.
// An area with too little data is left out and the rest are scaled to 100.
import { addDays, daysBetween, today } from "@/ops/lib/format"
import { expensesBetween, machinePnl, overview, usd, type MoneyData } from "@/ops/lib/money"

export type Area = { key: string; area: string; weight: number; score: number | null; detail: string; lever: string }
export const BANDS: [number, string][] = [[80, "Strong"], [65, "Stable"], [50, "Fragile"], [35, "At risk"], [0, "Critical"]]
export const band = (s: number) => BANDS.find(([min]) => s >= min)?.[1] ?? "Critical"

/** Score 0-5 where higher values are better: cutoffs for 5, 4, 3, 2, 1 (descending). */
const higher = (v: number, cut: number[]) => { for (let i = 0; i < cut.length; i++) if (v >= cut[i]) return 5 - i; return 0 }
/** Score 0-5 where lower values are better: cutoffs for 5, 4, 3, 2, 1 (ascending). */
const lower = (v: number, cut: number[]) => { for (let i = 0; i < cut.length; i++) if (v <= cut[i]) return 5 - i; return 0 }
const pct = (v: number) => `${Math.round(v * 100)}%`
const monthly = (amount: number, repeat: string) => repeat === "weekly" ? amount * 52 / 12 : repeat === "quarterly" ? amount / 3 : repeat === "yearly" ? amount / 12 : repeat === "monthly" ? amount : 0

export function healthScore(d: MoneyData) {
  const t = today()
  const o = overview(d)
  const from30 = addDays(t, -29)
  const pnl = machinePnl(d.machines, d.sales, d.terms, from30, t, d.settings.sales_tax_rate, false)
  const haveSales = d.sales.some((s) => s.day <= addDays(t, -20))
  const netSales = pnl.reduce((s, r) => s + r.net, 0)
  const contrib = pnl.reduce((s, r) => s + r.contrib, 0)
  // Fixed costs: average monthly business expenses over the last 90 days of the ledger.
  const ledgerDays = d.txns.length ? Math.min(90, daysBetween(d.txns[d.txns.length - 1].posted_on, t) + 1) : 0
  const checks = d.settings.checks as Record<string, unknown>
  // The owner's own monthly number wins: costs taken out of payouts (HaHa, VTM wireless)
  // and uncategorized lines never show as "expense" in the ledger, so the ledger alone runs low.
  // Restocker pay is left out on purpose: it's as needed, not a monthly cost.
  const ledgerFixed = ledgerDays >= 28 ? expensesBetween(d.txns, d.cats, addDays(t, -ledgerDays + 1), t).reduce((s, e) => s + e.amount, 0) * 30 / ledgerDays : null
  const setFixed = typeof checks.fixed_monthly === "number" && checks.fixed_monthly > 0 ? checks.fixed_monthly : null
  const fixed = setFixed ?? ledgerFixed
  const uncategorized = d.txns.filter((x) => x.posted_on >= addDays(t, -89) && x.amount < 0 && !x.personal && !x.category_id).length
  const gen = fixed !== null && haveSales ? contrib - fixed : null

  const loans = d.bills.filter((b) => b.active && b.kind === "loan" && b.amount).reduce((s, b) => s + monthly(b.amount!, b.repeat), 0)

  const areas: Area[] = []
  {
    // Loan payments have to be made every month too, so they count beside the running costs.
    const needed = fixed === null ? null : fixed + loans
    const months = needed ? o.free / needed : null
    areas.push({ key: "liquidity", area: "Liquidity", weight: 20, score: months === null || !o.lastSync ? null : o.free < 0 ? 0 : higher(months, [3, 2, 1, 0.5, 0]),
      detail: months === null ? "Needs a month of ledger and a bank balance" : `${months.toFixed(1)} months of costs and loan payments on hand (${usd(o.free)} vs ${usd(needed!)}/mo)`,
      lever: "Keep free cash above the floor; it grows with every month of positive cash." })
  }
  {
    const r = gen !== null && netSales > 0 ? gen / netSales : null
    areas.push({ key: "cash", area: "Cash generation", weight: 15, score: r === null ? null : higher(r, [0.25, 0.2, 0.15, 0.1, 0.05]),
      detail: r === null ? "Needs 30 days of sales and ledger" : `${pct(r)} of sales becomes cash (${usd(gen!)} on ${usd(netSales)})`,
      lever: "Raise margin per slot or add volume where you already are." })
  }
  {
    const top = [...pnl].filter((p) => p.contrib > 0).sort((a, b) => b.contrib - a.contrib)[0]
    const pos = pnl.reduce((s, p) => s + Math.max(0, p.contrib), 0)
    const share = top && pos > 0 ? top.contrib / pos : null
    areas.push({ key: "venue", area: "Venue concentration", weight: 10, score: share === null || !haveSales ? null : lower(share, [0.25, 0.35, 0.45, 0.55, 0.7]),
      detail: share === null ? "Needs 30 days of sales" : `${top.machine.name} is ${pct(share)} of machine profit`,
      lever: "Another strong venue spreads the risk." })
  }
  {
    const yrs = gen !== null && gen > 0 ? o.debt / (gen * 12) : null
    areas.push({ key: "debt", area: "Debt load", weight: 10, score: gen === null ? null : gen <= 0 ? 0 : lower(yrs!, [1, 2, 3, 4, 5]),
      detail: gen === null ? "Needs balances and 30 days of cash" : gen <= 0 ? `${usd(o.debt)} owed and no cash being made to pay it` : `${yrs!.toFixed(1)} years of cash to clear ${usd(o.debt)}`,
      lever: "Pay cards down before their 0% ends." })
  }
  {
    const r = gen !== null && gen > 0 ? loans / gen : null
    areas.push({ key: "commit", area: "New commitments", weight: 15, score: gen === null ? null : gen <= 0 ? (loans ? 0 : 5) : lower(r!, [0.25, 0.5, 0.75, 1, 1.5]),
      detail: gen === null ? "Needs 30 days of cash" : `${usd(loans)}/mo of loan payments vs ${usd(Math.max(0, gen))}/mo of cash made`,
      lever: "Prove a placement sells before financing the next one." })
  }
  {
    // Part of the equipment would make payback look faster than it is, so every live machine needs its cost.
    const running = pnl.filter((r) => r.live).map((r) => d.terms.get(r.machine.id)?.equipment_cost ?? 0)
    const cost = running.length && running.every((c) => c > 0) ? running.reduce((s, c) => s + c, 0) : 0
    const mo = cost && contrib > 0 ? cost / contrib : null
    areas.push({ key: "payback", area: "Capital payback", weight: 10, score: !cost || !haveSales ? null : contrib <= 0 ? 0 : lower(mo!, [6, 9, 12, 18, 24]),
      detail: !cost ? "Left out until every machine has its cost (P&L, Machine terms)" : contrib <= 0 ? "Machines aren't making money this month" : `${mo!.toFixed(1)} months to earn back ${usd(cost)} of equipment`,
      lever: "Grow sales at the machines you already own." })
  }
  {
    const p = o.cardPct
    let s = p === null ? null : lower(p, [0.2999, 0.4999, 0.6999, 0.8999, 1e9])
    if (s !== null && checks.missed_payment_12mo) s = Math.max(0, s - 1)
    areas.push({ key: "credit", area: "Credit use", weight: 10, score: s,
      detail: p === null ? "Add card limits and balances" : `${pct(p)} of card limits used (${usd(o.cardUsed)} of ${usd(o.cardLimit)})${checks.missed_payment_12mo ? ", a missed payment in the last 12 months" : ""}`,
      lever: "Under 30% is best; every paydown helps." })
  }
  {
    const books = booksChecks(d)
    const passed = books.filter((b) => b.passed).length
    areas.push({ key: "books", area: "Books & compliance", weight: 10, score: Math.round((passed / books.length) * 5 * 10) / 10, detail: `${passed} of ${books.length} checks passed`, lever: books.find((b) => !b.passed)?.fix ?? "All clear." })
  }

  const scored = areas.filter((a) => a.score !== null)
  const w = scored.reduce((s, a) => s + a.weight, 0)
  const total = w ? Math.round(scored.reduce((s, a) => s + (a.score! / 5) * a.weight, 0) / w * 100) : null
  return { total, band: total === null ? null : band(total), areas, missing: areas.length - scored.length, fixed, ledgerFixed, fixedIsSet: setFixed !== null, uncategorized }
}

export function booksChecks(d: MoneyData) {
  const t = today()
  const checks = d.settings.checks as Record<string, unknown>
  const counted = typeof checks.inventory_counted_on === "string" ? checks.inventory_counted_on : null
  const overdueTax = d.bills.some((b) => b.kind === "tax" && b.next_due < t)
  const overdueLicense = d.bills.some((b) => b.kind === "license" && b.next_due < t)
  const open = d.txns.filter((x) => x.posted_on >= addDays(t, -60) && !x.pending && !x.personal && !x.category_id).length
  return [
    { key: "tax", label: "Sales tax paid on time", passed: !overdueTax && checks.sales_tax_squared !== false, fix: overdueTax ? "File the overdue sales tax return" : "Square past sales tax returns, then tick it off" },
    { key: "inventory", label: "Inventory counted in the last 30 days", passed: !!counted && daysBetween(counted, t) <= 30, fix: "Count stock and tick it off here" },
    { key: "autopay", label: "Every card on autopay", passed: checks.autopay === true, fix: "Turn on autopay for every card, then tick it off" },
    { key: "updates", label: "Ledger updates checked off", passed: d.updates.length === 0 && !d.statements.some((s) => s.status === "review"), fix: d.updates.length ? `${d.updates.length} still to check` : "A file isn't in the books yet" },
    { key: "categories", label: "Every line has a category", passed: open === 0, fix: `${open} from the last 60 days need one` },
    { key: "licenses", label: "Licenses current", passed: !overdueLicense, fix: "Renew the overdue license" },
  ]
}
