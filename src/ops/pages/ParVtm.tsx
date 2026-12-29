// Par page, nicotine & tobacco half: real stock per aisle from VTM (no estimating needed).
import { useState } from "react"
import { RefreshCw, WifiOff } from "lucide-react"
import { LoadError } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { aisleStatus, listVtm, vtmName, type AisleStatus, type VtmAisle, type VtmMachine } from "@/ops/lib/vtm"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"

const STATUS: Record<AisleStatus, [string, string]> = {
  fault: ["Fault", "border-[#7a2a2a] bg-[#4a1717] text-[#ff9b9b]"],
  out: ["Out", "border-[#7a2a2a] bg-[#4a1717] text-[#ff9b9b]"],
  low: ["Low", "border-[#6b4a12] bg-[#3d2a0c] text-[#ffc46b]"],
  ok: ["OK", "border-[#2c3e2a] bg-[#1b241a] text-[#9fd49a]"],
}
const RANK: Record<AisleStatus, number> = { fault: 0, out: 1, low: 2, ok: 3 }

function ago(iso: string | null) {
  if (!iso) return "never"
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 2) return "just now"
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  return h < 48 ? `${h} hr ago` : `${Math.round(h / 24)} days ago`
}

function totals(m: VtmMachine) {
  const cur = m.aisles.reduce((s, a) => s + a.current_stock, 0)
  const max = m.aisles.reduce((s, a) => s + a.max_stock, 0)
  const short = m.aisles.filter((a) => aisleStatus(a) !== "ok").length
  return { cur, max, pct: max ? Math.round((cur / max) * 100) : 0, short, need: max - cur }
}

function Tile({ m, on, onPick }: { m: VtmMachine; on: boolean; onPick: () => void }) {
  const t = totals(m)
  const offline = m.status && m.status !== "online"
  return (
    <button type="button" aria-pressed={on} onClick={onPick}
      className={cn("flex flex-col gap-1 rounded-xl border p-4 text-left normal-case tracking-normal transition-colors",
        on ? "border-primary bg-accent shadow-[0_0_0_1px_var(--primary)]" : "border-border bg-card hover:border-[#5a4a2a]")}>
      <span className="font-heading text-xl font-bold uppercase tracking-wide text-accent-foreground">{vtmName(m.name)}</span>
      <span className="flex items-baseline gap-2">
        <span className="text-gold font-heading text-4xl font-extrabold leading-none">{t.pct}%</span>
        <span className="text-xs text-muted-foreground">{t.cur} of {t.max} packs</span>
      </span>
      <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
        <span className="bg-gold block h-full rounded-full" style={{ width: `${t.pct}%` }} />
      </span>
      {offline
        ? <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-destructive"><WifiOff className="size-3" />Offline · seen {ago(m.last_seen)}</span>
        : <span className="mt-1 text-xs text-muted-foreground">{t.need} to fill{t.short > 0 && <> · <span className="font-semibold text-warning">{t.short} low</span></>}</span>}
    </button>
  )
}

function AisleRow({ a }: { a: VtmAisle }) {
  const st = aisleStatus(a)
  const [label, cls] = STATUS[st]
  const pct = a.max_stock ? a.current_stock / a.max_stock : 0
  const badge = (extra: string) => <span className={cn("w-fit rounded-full border px-2 py-0.5 text-2xs font-bold uppercase tracking-wider", cls, extra)}>{label}</span>
  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,34%)_80px]">
      {a.image_url ? <img src={a.image_url} alt="" loading="lazy" className="size-10 rounded object-contain" /> : <span className="size-10 rounded bg-secondary" />}
      <div className="min-w-0">
        <span className="block text-[0.9375rem]">{a.product_name ?? "Empty aisle"}</span>
        <span className="block text-xs text-muted-foreground">Aisle {a.aisle_no}{a.price != null && ` · $${Number(a.price).toFixed(2)}`} · alert at {a.alert_threshold}</span>
      </div>
      <div className="col-start-3 row-start-1 flex justify-end md:col-start-4">{badge("")}</div>
      <div className="col-span-3 flex items-center gap-3 md:col-span-1 md:col-start-3 md:row-start-1">
        <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
          <span className={cn("block h-full rounded-full", st === "out" || st === "fault" ? "bg-[#c0392b]" : st === "low" ? "bg-[#e19c13]" : "bg-gold")} style={{ width: `${Math.round(pct * 100)}%` }} />
        </span>
        <span className="w-20 shrink-0 whitespace-nowrap text-right font-heading text-lg font-bold tabular-nums text-accent-foreground" aria-label={`${a.current_stock} of ${a.max_stock}`}>
          {a.current_stock}<span className="text-sm text-muted-foreground"> / {a.max_stock}</span>
        </span>
      </div>
    </li>
  )
}

export default function ParVtm({ bare }: { bare?: boolean }) {
  const q = useData(listVtm)
  const [pick, setPick] = useState<string | null>(null)
  const [shortOnly, setShortOnly] = useState(false)
  const list = q.data ?? []
  const m = list.find((x) => x.machine_no === pick) ?? list[0]
  const updated = list.reduce<string | null>((a, x) => (!a || x.updated_at > a ? x.updated_at : a), null)
  if (!q.loading && !q.error && !list.length) return bare ? <p className="py-8 text-center text-sm text-muted-foreground">No nicotine machines linked to VTM yet.</p> : null
  const rows = (m?.aisles ?? []).filter((a) => !shortOnly || aisleStatus(a) !== "ok")
    .sort((a, b) => RANK[aisleStatus(a)] - RANK[aisleStatus(b)] || a.aisle_no - b.aisle_no)

  return (
    <section className={bare ? "" : "mt-12"} aria-labelledby={bare ? undefined : "vtm-title"} aria-label={bare ? "Nicotine & tobacco" : undefined}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {!bare && <h2 id="vtm-title" className="text-3xl leading-none md:text-4xl">Nicotine &amp; tobacco</h2>}
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Real counts from VTM, aisle by aisle. Copied every hour{updated && `, last ${ago(updated)}`}.</p>
        </div>
        <Button variant="outline" onClick={() => q.reload()} disabled={q.loading}>{q.loading ? <Spinner /> : <RefreshCw />} Refresh</Button>
      </div>
      {q.error && <div className="mt-4"><LoadError message={q.error} retry={q.reload} /></div>}
      <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4" role="group" aria-label="Nicotine machines">
        {q.loading && !q.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="shimmer h-36 rounded-xl" />)
          : list.map((x) => <Tile key={x.machine_no} m={x} on={x.machine_no === m?.machine_no} onPick={() => setPick(x.machine_no)} />)}
      </div>
      {m && (
        <div className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <span className="font-heading text-2xl font-bold uppercase tracking-wide text-accent-foreground">{vtmName(m.name)}</span>
            <span className="text-sm text-muted-foreground">{m.aisles.length} aisles</span>
            <div role="radiogroup" aria-label="Filter aisles" className="ml-auto inline-flex rounded-lg border border-border bg-card p-0.5">
              {([[false, "All"], [true, `Low · ${totals(m).short}`]] as [boolean, string][]).map(([v, l]) => (
                <button key={l} type="button" role="radio" aria-checked={shortOnly === v} onClick={() => setShortOnly(v)}
                  className={cn("h-9 rounded-md px-2.5 font-heading text-[length:var(--type-ctl)] font-semibold uppercase tracking-wider transition-colors",
                    shortOnly === v ? "border border-primary/60 bg-secondary text-foreground" : "border border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
              ))}
            </div>
          </div>
          <ul>{rows.map((a) => <AisleRow key={a.aisle_no} a={a} />)}</ul>
          {!rows.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">Every aisle is above its alert level.</p>}
        </div>
      )}
    </section>
  )
}
