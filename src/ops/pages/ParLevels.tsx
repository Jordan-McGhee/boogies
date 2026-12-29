import { useState } from "react"
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, parBrief } from "@/ops/lib/aiData"
import { listVtm } from "@/ops/lib/vtm"
import { useSearchParams } from "react-router-dom"
import { ChevronDown, Info, Pencil, RefreshCw, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { LoadError } from "@/ops/Layout"
import { fetchParSales, listMachines, listParOverrides, setParOverride, useData, type Machine, type ParMachine } from "@/ops/lib/api"
import { parTotals, rowsFor, type ParRow as Row, type ParStatus as Status, type When } from "@/ops/lib/parCalc"
import { daysBetween, shortDate, today } from "@/ops/lib/format"
import { useRole } from "@/ops/lib/auth"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import ParVtm from "@/ops/pages/ParVtm"
import { VerticalSwitch } from "@/ops/components/VerticalSwitch"
import type { Vertical } from "@/ops/lib/verticals"

type Filter = "all" | "low" | "tight" | "slow" | "hidden"

const STATUS: Record<Status, [string, string]> = {
  out: ["Out", "border-[#7a2a2a] bg-[#4a1717] text-[#ff9b9b]"],
  low: ["Low", "border-[#6b4a12] bg-[#3d2a0c] text-[#ffc46b]"],
  ok: ["OK", "border-[#2c3e2a] bg-[#1b241a] text-[#9fd49a]"],
  slow: ["Not selling", "border-[#3a3a3a] bg-[#222] text-[#b5ad9b]"],
}

function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn("h-9 rounded-md px-2.5 font-heading text-[length:var(--type-ctl)] font-semibold uppercase tracking-wider transition-colors",
            value === v ? "border border-primary/60 bg-secondary text-foreground" : "border border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
      ))}
    </div>
  )
}

function Tile({ m, d, on, onPick, overrides, when }: { m: Machine; d: ParMachine | undefined; on: boolean; onPick: () => void; overrides: Map<string, number>; when: When }) {
  const r = d && parTotals(m, d, overrides, when)
  const { par = 0, left = 0, pct = 0, short = 0 } = r ?? {}
  const ago = d ? daysBetween(d.last_restock, today()) : 0
  return (
    <button type="button" aria-pressed={on} onClick={onPick}
      className={cn("flex flex-col gap-1 rounded-xl border p-4 text-left normal-case tracking-normal transition-colors",
        on ? "border-primary bg-accent shadow-[0_0_0_1px_var(--primary)]" : "border-border bg-card hover:border-[#5a4a2a]")}>
      <span className="font-heading text-xl font-bold uppercase tracking-wide text-accent-foreground">{m.name}</span>
      {!d ? <><Skeleton className="shimmer h-9 w-24" /><Skeleton className="shimmer mt-2 h-3 w-full" /></> : <>
        <span className="flex items-baseline gap-2">
          <span className="text-gold font-heading text-4xl font-extrabold leading-none">{pct}%</span>
          <span className="text-xs text-muted-foreground">{left} of {par} units</span>
        </span>
        <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
          <span className="bg-gold block h-full rounded-full" style={{ width: `${pct}%` }} />
        </span>
        <span className="mt-1 text-xs text-muted-foreground">Restocked {shortDate(d.last_restock)} · {ago === 0 ? "today" : `${ago} day${ago === 1 ? "" : "s"} ago`}</span>
        <span className="text-xs text-muted-foreground">Next trip ~{shortDate(r!.next)}{short > 0 && <> · <span className="font-semibold text-warning">{short} low</span></>}</span>
      </>}
    </button>
  )
}

function ParCell({ row, onSave }: { row: Row; onSave: (n: number | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState("")
  const [busy, setBusy] = useState(false)
  const save = async (n: number | null) => { setBusy(true); try { await onSave(n) } finally { setBusy(false); setEditing(false) } }
  if (!row.product_id) return <span className="flex h-9 min-w-11 items-center justify-center text-sm font-bold">{row.par}</span>
  if (editing) {
    return (
      <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const n = parseInt(v, 10); if (n >= 0 && n !== row.par) save(n); else setEditing(false) }}>
        <label className="sr-only" htmlFor={"par-" + row.key}>Par for {row.name}</label>
        <input id={"par-" + row.key} autoFocus inputMode="numeric" value={v} disabled={busy}
          onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 3))} onBlur={(e) => e.currentTarget.form?.requestSubmit()}
          className="h-9 w-14 rounded-md border border-primary bg-background px-2 text-center text-base font-bold text-accent-foreground outline-none" />
        {busy && <Spinner className="size-4 text-primary" />}
      </form>
    )
  }
  return (
    <span className="flex items-center gap-1">
      <button type="button" onClick={() => { setV(String(row.par)); setEditing(true) }} aria-label={`Edit par for ${row.name}, now ${row.par}`}
        className="group flex h-9 min-w-11 items-center justify-center gap-1 rounded-md border border-dashed border-input px-2 normal-case hover:border-primary">
        <span className="font-bold">{row.par}</span>
        {row.guess && <span className="text-3xs font-bold text-warning" title="Didn't match one of your slot counts">?</span>}
        <Pencil className="size-3 text-muted-foreground group-hover:text-primary" />
      </button>
      {row.edited && (
        <button type="button" onClick={() => save(null)} aria-label={`Reset ${row.name} to your slot count`} className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:text-primary">
          <RotateCcw className="size-3.5" />
        </button>
      )}
    </span>
  )
}

function Group({ title, rows, owner, onSave }: { title: string; rows: Row[]; owner: boolean; onSave: (r: Row, n: number | null) => Promise<void> }) {
  if (!rows.length) return null
  return (
    <section aria-label={title}>
      <h2 className="px-4 pb-1 pt-4 font-sans text-xs font-bold tracking-[0.08em] text-muted-foreground">{title}</h2>
      <ul>
        {rows.map((r) => {
          const [label, cls] = STATUS[r.status]
          const badge = (extra: string) => <span className={cn("w-fit rounded-full border px-2 py-0.5 text-2xs font-bold uppercase tracking-wider", cls, extra)}>{label}</span>
          return (
            <li key={r.key + r.haha_product_id} className={cn("grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3 ", owner ? "md:grid-cols-[minmax(0,1fr)_minmax(0,38%)_5rem_8.5rem]" : "md:grid-cols-[minmax(0,1fr)_minmax(0,38%)_5rem_0]")}>
              <div className="min-w-0">
                <span className="block text-[0.9375rem]">{r.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {r.sold} sold since restock · ~{r.rate < 0.1 ? "<0.1" : r.rate.toFixed(1)}/day{r.lanes > 1 && ` · ${r.lanes} lanes`}{!r.in_layout && " · not in HaHa layout"}
                </span>
                {r.par > 0 && r.need > r.par && <span className="mt-1 block text-xs font-semibold text-warning">Sells up to {r.need} between trips but only {r.par} fit. Add a lane?</span>}
              </div>
              <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 md:col-start-4">
                {badge("md:hidden")}
                {owner ? <ParCell row={r} onSave={(n) => onSave(r, n)} /> : null}
              </div>
              <div className="col-span-2 flex items-center gap-3 md:col-span-1 md:col-start-2 md:row-start-1">
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                  <span className={cn("block h-full rounded-full", r.status === "out" ? "bg-[#c0392b]" : r.status === "low" ? "bg-[#e19c13]" : "bg-gold")} style={{ width: `${Math.round(r.pct * 100)}%` }} />
                </span>
                <span className="w-20 shrink-0 whitespace-nowrap text-right font-heading text-lg font-bold tabular-nums text-accent-foreground" aria-label={`About ${r.left} left of ${r.par}`}>
                  {r.left}<span className="text-sm text-muted-foreground"> / {r.par}</span>
                </span>
              </div>
              {badge("hidden md:col-start-3 md:row-start-1 md:inline-flex md:justify-self-center")}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function ParLevels() {
  const owner = useRole() === "owner"
  const ms = useData(() => listMachines())
  const machines = (ms.data ?? []).filter((m) => !m.soon && m.haha_market_id)
  const ids = machines.map((m) => m.id).join(",")
  const sales = useData(async () => (ids ? (await fetchParSales(ids.split(","))).machines : null), [ids])
  const ov = useData(listParOverrides)
  const overrides = ov.data ?? new Map<string, number>()
  const [pick, setPick] = useState<string | null>(null)
  const [when, setWhen] = useState<When>("now")
  const [filter, setFilter] = useState<Filter>("all")
  const [params, setParams] = useSearchParams()
  const vert: Vertical = params.get("v") === "nicotine" ? "nicotine" : "mini"
  const setVert = (v: Vertical) => setParams(v === "mini" ? {} : { v }, { replace: true })

  const m = machines.find((x) => x.id === pick) ?? machines[0]
  const d = m && sales.data?.[m.id]
  const calc = m && d ? rowsFor(m, d, overrides, when) : null
  const all = calc?.rows ?? []
  const stocked = all.filter((r) => r.par > 0)
  const counts = {
    low: stocked.filter((r) => r.status === "low" || r.status === "out").length,
    tight: stocked.filter((r) => r.need > r.par).length,
    slow: stocked.filter((r) => r.status === "slow").length,
    hidden: all.length - stocked.length,
  }
  const shown = (filter === "hidden" ? all.filter((r) => r.par === 0) : stocked.filter((r) =>
    filter === "all" || (filter === "low" ? r.status === "low" || r.status === "out" : filter === "tight" ? r.need > r.par : r.status === "slow")))
    .sort((a, b) => a.pct - b.pct || a.name.localeCompare(b.name))

  const save = async (r: Row, n: number | null) => {
    try {
      await setParOverride(m!.id, r.product_id!, n)
      const next = new Map(overrides)
      if (n === null) next.delete(r.key); else next.set(r.key, n)
      ov.setData(next)
      if (n === 0) toast.success(`${r.name} hidden`, { description: "Set to 0, so it's treated as not stocked here. Find it under Hidden." })
    } catch (e) { toast.error("Couldn't save the par", { description: e instanceof Error ? e.message : String(e) }) }
  }

  const vtmData = useData(async () => (owner ? listVtm() : []), [owner])
  const ai = useAiReview("par", () => parBrief(machines, sales.data ?? {}, overrides, vtmData.data ?? []), LINKS.par)
  const err = ms.error || sales.error
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl leading-none md:text-3xl">Par levels</h1>
        <div className="flex flex-wrap items-center gap-2">
          {owner && sales.data && ai.button}
          <VerticalSwitch value={vert} onChange={(v) => setVert(v as Vertical)} />
        </div>
      </div>
      {ai.panel && <div className="mt-4">{ai.panel}</div>}
      {vert === "nicotine" ? <div className="mt-4"><ParVtm bare /></div> : <>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-2xl text-sm text-muted-foreground">A rough estimate of what’s left in each machine: a full machine minus what HaHa says sold since the last logged restock.</p>
        <Button variant="outline" onClick={() => sales.reload()} disabled={sales.loading}>
          {sales.loading ? <Spinner /> : <RefreshCw />} Refresh
        </Button>
      </div>

      {err && <div className="mt-4"><LoadError message={err} retry={() => (ms.error ? ms.reload() : sales.reload())} /></div>}

      <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4" role="group" aria-label="Machines">
        {ms.loading && !ms.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-36 rounded-xl" />)
          : machines.map((x) => <Tile key={x.id} m={x} d={sales.data?.[x.id]} on={x.id === m?.id} onPick={() => setPick(x.id)} overrides={overrides} when={when} />)}
      </div>

      {m && (
        <div className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <span className="font-heading text-2xl font-bold uppercase tracking-wide text-accent-foreground">{m.name}</span>
            {calc && <span className="text-sm text-muted-foreground">{when === "now" ? `As of today, ${shortDate(today())}` : `Projected to ${shortDate(calc.next)} (${calc.ahead} days out)`}</span>}
            <div className="ml-auto flex flex-wrap gap-2">
              <Seg label="Show stock as of" value={when} onChange={setWhen} options={[["now", "Now"], ["next", "At next trip"]]} />
              <Seg label="Filter" value={filter} onChange={setFilter} options={[
                ["all", "All"], ["low", `Low · ${counts.low}`], ["tight", `Too small · ${counts.tight}`], ["slow", `Not selling · ${counts.slow}`],
                ...(owner && counts.hidden ? [["hidden", `Hidden · ${counts.hidden}`] as [Filter, string]] : []),
              ]} />
            </div>
          </div>
          {!d ? <div className="space-y-3 p-4">{[100, 90, 95, 70, 85].map((w, i) => <Skeleton key={i} className="shimmer h-8" style={{ width: `${w}%` }} />)}</div> : <>
            <Group title="DRINKS" rows={shown.filter((r) => r.category === "drink")} owner={owner} onSave={save} />
            <Group title="SNACKS" rows={shown.filter((r) => r.category === "snack")} owner={owner} onSave={save} />
            <Group title="NOT SORTED YET" rows={shown.filter((r) => !r.category)} owner={owner} onSave={save} />
            {!shown.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing here for {m.name}.</p>}
          </>}
        </div>
      )}

      <Collapsible className="mt-4 rounded-xl border border-border bg-[#171717]">
        <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left font-heading text-sm font-bold tracking-wider text-primary">
          <Info className="size-4" />How this is estimated<ChevronDown className="ml-auto size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 px-4 pb-4 text-sm text-[#b5ad9b]">
          <p><b className="text-foreground">Par</b> is a full slot, from Jordan’s counts: 12 for Famous Amos, honey buns, trail mix, fruit snacks, Lunchables and Sargento; 10 Big Texas; 8 chips, muffins, chow mein, pickle bites and Chomps; 7 small Red Bull and Takis; 6 soft drinks, ramen, energy drinks, waters, Starbucks, donuts and Little Bites; 5 for 20 oz drinks; Oreos 6 (10 at FACET); candy 7 (10 at FACET). Drinks that fill more than one lane count every lane. A <span className="font-bold text-warning">?</span> means the item didn’t match a count, so it got the candy number. {owner ? "Tap a par to change it; 0 hides an item you don’t stock here." : "Jordan can adjust pars."}</p>
          <p><b className="text-foreground">Estimated left</b> = par minus units sold since this machine’s last logged restock. <b className="text-foreground">At next trip</b> also takes off the daily sales rate up to the usual next visit.</p>
          <p><b className="text-foreground">Too small</b> flags items that sold more in one trip window (the most in any of the last 5) than the slot holds.</p>
          <p>HaHa’s own stock counts can’t be used: machines are restocked by remote unlock, so HaHa shows negative stock. This assumes each trip fills items back to par. If a trip leaves something short, the estimate runs high until the next full fill.</p>
        </CollapsibleContent>
      </Collapsible>
      </>}
    </div>
  )
}
