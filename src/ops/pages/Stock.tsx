// Owner Stock page: storage on hand (estimate), what the next trips need, dating out, cost changes.
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, stockBrief } from "@/ops/lib/aiData"
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Boxes, ClipboardList, Info, Plus, ShoppingCart, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { daysBetween, fullDate, shortDate, today } from "@/ops/lib/format"
import { p } from "@/ops/lib/paths"
import { loadStock, saveMoves, setCaseUnits, type StockData, type StockRow, type StockStatus, type Vert } from "@/ops/lib/stock"
import { VerticalSwitch } from "@/ops/components/VerticalSwitch"
import { DatePicker } from "@/ops/components/DatePicker"
import type { Vertical } from "@/ops/lib/verticals"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import { Pager } from "@/ops/components/Paged"
import { PAGE_SIZE, usePaged } from "@/ops/lib/paged"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"

const BADGE: Record<StockStatus, string> = {
  short: "border-[#7a2a2a] bg-[#4a1717] text-[#ff9b9b]",
  thin: "border-[#6b4a12] bg-[#3d2a0c] text-[#ffc46b]",
  ok: "border-[#2c3e2a] bg-[#1b241a] text-[#9fd49a]",
  uncounted: "border-[#3a3a3a] bg-[#222] text-[#b5ad9b]",
  idle: "border-[#3a3a3a] bg-[#222] text-[#b5ad9b]",
}
const vertOf = (v: Vertical | "all"): Vert | null => (v === "all" ? null : v === "mini" ? "mini_market" : "nicotine_tobacco")

function label(r: StockRow) {
  if (r.status === "short") return `Short ${r.short}`
  if (r.status === "uncounted") return "Not counted"
  if (r.status === "idle") return r.have ? "Not needed" : "None"
  if (r.trips === null) return "OK"
  return r.trips >= 3 ? "3+ trips" : `${r.trips} trip${r.trips === 1 ? "" : "s"}`
}

export default function Stock() {
  const d = useData(loadStock)
  const [vert, setVert] = useState<Vertical | "all">("all")
  const [dialog, setDialog] = useState<"count" | "bought" | null>(null)
  const data = d.data
  const v = vertOf(vert)
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !v || r.vertical === v), [data, v])
  const ai = useAiReview("stock", () => (data ? stockBrief(data) : {}), LINKS.stock)

  return (
    <div>
      <PageTitle title="Stock" sub={<>What's in storage, what the next trips need, and what's dating out.{data && <> {data.lastCount ? `Last shelf count: ${shortDate(data.lastCount)} (${daysBetween(data.lastCount, today())} days ago).` : "No shelf count yet."}</>}</>}>
        <div className="flex flex-wrap gap-2">
          {data && ai.button}
          <Button variant="outline" asChild><Link to={p("/shopping")}><ShoppingCart /> Shopping list</Link></Button>
          <Button variant="outline" asChild><Link to={p("/stock/log")}><Plus /> Log stock</Link></Button>
          <Button variant="outline" disabled={!data || data.missingSql} onClick={() => setDialog("bought")}><Boxes /> Add bought</Button>
          <Button disabled={!data || data.missingSql} onClick={() => setDialog("count")}><ClipboardList /> Count storage</Button>
        </div>
      </PageTitle>

      {ai.panel}
      {d.error && <LoadError message={d.error} retry={d.reload} />}
      {data?.missingSql && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> Run the storage SQL (ops-db/20261222020000_ops_storage.sql) to save counts. Until then this shows needs and dating out only.
        </p>
      )}
      {data && !data.missingSql && !data.lastCount && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-primary/40 bg-accent px-3 py-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" /> Do one full count of the storage unit to start. After that, receipts and Log stock add to it and sales take away from it.
        </p>
      )}

      <div className="mb-5"><VerticalSwitch value={vert} onChange={setVert} all /></div>

      {!data && d.loading && <div className="grid grid-cols-1 gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-44" />)}</div>}
      {data && <>
        <div className="mb-6 grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          <BuyCard rows={rows} counted={!!data.lastCount} />
          <DatingCard data={data} />
          <CostCard data={data} />
        </div>
        <StorageTable rows={rows} reload={d.reload} />
        <HowCard data={data} />
      </>}

      {dialog && data && <MovesDialog mode={dialog} data={data} vert={v} onClose={() => setDialog(null)} onSaved={async () => { setDialog(null); await d.reload() }} />}
    </div>
  )
}

const SHOW = 4
const CARD = "h-[22rem] border-[#3d2f12] [&>[data-slot=card-content]]:flex-1 [&>[data-slot=card-content]]:overflow-hidden"

function ViewAll({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  if (n <= SHOW) return null
  return <>
    <button type="button" onClick={() => setOpen(true)} className="mt-auto pt-2 text-left text-xs text-primary underline underline-offset-2 normal-case tracking-normal">View all {n}</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2 lg:grid-cols-3 [&>*]:border-b [&>*]:border-border">{children}</div>
      </DialogContent>
    </Dialog>
  </>
}

function BuyCard({ rows, counted }: { rows: StockRow[]; counted: boolean }) {
  const buy = rows.filter((r) => r.status === "short")
  const line = (r: StockRow) => <div key={r.vertical + r.item} className="flex justify-between gap-3 py-2"><span className="truncate">{r.name}</span><span className="whitespace-nowrap text-[#ff9b9b]">short {r.short}</span></div>
  return (
    <Card className={CARD}>
      <CardHeader><CardTitle className="text-gold">Buy before next run</CardTitle>
        <CardDescription>Storage won't cover what the machines need on the next trips.</CardDescription>
        {buy.length > 0 && <CardAction><span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", BADGE.short)}>{buy.length} item{buy.length === 1 ? "" : "s"}</span></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col divide-y text-sm">
        {!counted && <p className="text-muted-foreground">Shows up after your first storage count.</p>}
        {counted && !buy.length && <p className="text-muted-foreground">Nothing short.</p>}
        {buy.slice(0, SHOW).map(line)}
        <ViewAll n={buy.length} title="Buy before next run">{buy.map(line)}</ViewAll>
      </CardContent>
    </Card>
  )
}

function DatingCard({ data }: { data: StockData }) {
  const line = (x: StockData["dating"][number]) => (
    <div key={x.id} className="flex justify-between gap-3 py-2">
      <span className="min-w-0"><span className="block truncate">{x.name}</span><span className="text-xs text-muted-foreground">{x.where}, {x.qty}</span></span>
      <span className={cn("whitespace-nowrap", x.days < 0 ? "text-[#ff9b9b]" : "text-gold")}>{x.days < 0 ? `expired ${shortDate(x.expires_on)}` : shortDate(x.expires_on)}</span>
    </div>
  )
  return (
    <Card className={CARD}>
      <CardHeader><CardTitle className="text-gold">Dating out</CardTitle>
        <CardDescription>Expires within 14 days (7 for short shelf life). Load these first or pull them.</CardDescription>
        {data.dating.length > 0 && <CardAction><span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", BADGE.thin)}>{data.dating.length} batch{data.dating.length === 1 ? "" : "es"}</span></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col divide-y text-sm">
        {!data.dating.length && <p className="text-muted-foreground">Nothing dated in the next two weeks.</p>}
        {data.dating.slice(0, SHOW).map(line)}
        <ViewAll n={data.dating.length} title="Dating out">{data.dating.map(line)}</ViewAll>
      </CardContent>
    </Card>
  )
}

function CostCard({ data }: { data: StockData }) {
  const up = data.costs.filter((c) => c.pct > 0)
  const line = (c: StockData["costs"][number]) => (
    <div key={c.vendor + c.name + c.fromDate} className="flex justify-between gap-3 py-2">
      <span className="min-w-0"><span className="block truncate">{c.name}</span><span className="text-xs text-muted-foreground">{c.vendor} · {shortDate(c.fromDate)} to {shortDate(c.toDate)}</span></span>
      <span className="whitespace-nowrap tabular-nums">${c.from.toFixed(2)} → ${c.to.toFixed(2)} <span className={c.pct > 0 ? "text-[#ff9b9b]" : "text-[#9fd49a]"}>{c.pct > 0 ? "+" : ""}{Math.round(c.pct * 100)}%</span></span>
    </div>
  )
  return (
    <Card className={cn(CARD, "border-border")}>
      <CardHeader><CardTitle className="text-gold">Cost went up</CardTitle>
        <CardDescription>Price per case on your latest receipt vs. the first time you bought it there.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y text-sm">
        {!up.length && <p className="text-muted-foreground">No price increases in your receipts yet.</p>}
        {up.slice(0, SHOW).map(line)}
        <ViewAll n={data.costs.length} title="Cost changes, ups and downs">{data.costs.map(line)}</ViewAll>
      </CardContent>
    </Card>
  )
}

function CaseCell({ r, reload }: { r: StockRow; reload: () => Promise<void> }) {
  const [v, setV] = useState(r.caseUnits ? String(r.caseUnits) : "")
  const [busy, setBusy] = useState(false)
  if (!r.productId) return <span className="text-muted-foreground">packs</span>
  const save = async () => {
    const n = v.trim() ? Math.round(Number(v)) : null
    if (n === r.caseUnits || (n !== null && !(n > 0))) return
    setBusy(true)
    try { await setCaseUnits(r.productId!, n); await reload() } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) } finally { setBusy(false) }
  }
  return (
    <span className="flex items-center gap-1">
      <Input aria-label={`Units per case, ${r.name}`} inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} onBlur={save} placeholder="1" className="h-8 w-16 text-right" />
      {busy && <Spinner className="size-3" />}
    </span>
  )
}

type Sort = "status" | "name" | "expiry" | "bought"
const SORTS: [Sort, string][] = [["status", "Needs it most"], ["name", "Name"], ["expiry", "Soonest expiry"], ["bought", "Last bought"]]

function StorageTable({ rows: all, reload }: { rows: StockRow[]; reload: () => Promise<void> }) {
  const [q, setQ] = useState("")
  const [sort, setSort] = useState<Sort>("status")
  const rows = useMemo(() => {
    const f = all.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
    const by: Record<Sort, (a: StockRow, b: StockRow) => number> = {
      status: () => 0,
      name: (a, b) => a.name.localeCompare(b.name),
      expiry: (a, b) => (a.soonest ?? "9999").localeCompare(b.soonest ?? "9999"),
      bought: (a, b) => (b.lastBought ?? "").localeCompare(a.lastBought ?? ""),
    }
    return sort === "status" ? f : [...f].sort(by[sort])
  }, [all, q, sort])
  const paged = usePaged(rows, PAGE_SIZE, `${q}|${sort}`)
  return (
    <Card className="mb-6">
      <CardHeader><CardTitle>In storage</CardTitle>
        <CardDescription>"Need" refills every machine to par on its next trip. Units per case turns Log stock cases into single units.</CardDescription></CardHeader>
      <CardContent className="overflow-x-auto">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Input placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-64 max-w-full" aria-label="Search products" />
          <label className="flex items-center gap-2 text-sm text-muted-foreground">Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-md border border-input bg-card px-2 text-sm text-foreground">
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <span className="ml-auto text-xs text-muted-foreground">{rows.length} product{rows.length === 1 ? "" : "s"}</span>
        </div>
        <Table className="min-w-[760px]">
          <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">In storage</TableHead><TableHead className="text-right">Need next trip</TableHead><TableHead>Covers</TableHead><TableHead>Soonest expiry</TableHead><TableHead>Units per case</TableHead><TableHead>Last bought</TableHead></TableRow></TableHeader>
          <TableBody>
            {!rows.length && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing here yet.</TableCell></TableRow>}
            {paged.rows.map((r) => (
              <TableRow key={r.vertical + r.item}>
                <TableCell>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-muted-foreground">{r.vertical === "mini_market" ? "Mini market" : r.pool ? "Nicotine · counted as one pool, any flavor fills a slot" : "Nicotine"}</p>
                  {r.pool && r.pool.length > 0 && <PoolDetails pool={r.pool} />}
                </TableCell>
                <TableCell className="text-right tabular-nums" title={r.count ? `Count ${r.count.qty} on ${shortDate(r.count.on_date)} + bought ${r.bought} − loaded ~${r.loaded}` : undefined}>{r.have ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.need || "—"}</TableCell>
                <TableCell><span className={cn("whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold", BADGE[r.status])}>{label(r)}</span></TableCell>
                <TableCell className="text-muted-foreground">{r.soonest ? fullDate(r.soonest) : "—"}</TableCell>
                <TableCell><CaseCell r={r} reload={reload} /></TableCell>
                <TableCell className="text-muted-foreground">{r.lastBought ? shortDate(r.lastBought) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager {...paged} />
      </CardContent>
    </Card>
  )
}

/** The flavors inside the vape pool, top sellers first, so buying leans toward what sells. */
function PoolDetails({ pool }: { pool: NonNullable<StockRow["pool"]> }) {
  const top = pool.filter((x) => x.sold30 > 0).slice(0, 3).map((x) => x.name)
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-primary underline underline-offset-2">{top.length ? `Top sellers: ${top.join(", ")}` : `${pool.length} flavors`}</summary>
      <table className="mt-2 w-full max-w-md text-left">
        <thead className="text-muted-foreground"><tr><th className="py-1 font-medium">Flavor</th><th className="py-1 text-right font-medium">Sold 30 days</th><th className="py-1 text-right font-medium">Empty slots</th><th className="py-1 text-right font-medium">Last count</th></tr></thead>
        <tbody>
          {pool.map((x) => (
            <tr key={x.name} className="border-t border-border">
              <td className="py-1 pr-2">{x.name}</td>
              <td className="py-1 text-right tabular-nums">{x.sold30 || "—"}</td>
              <td className="py-1 text-right tabular-nums">{x.empty || "—"}</td>
              <td className="py-1 text-right tabular-nums">{x.counted ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

function HowCard({ data }: { data: StockData }) {
  return (
    <Card>
      <CardHeader><CardTitle>How "in storage" is figured</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>In storage = your last shelf count + what you bought since (Log stock, receipts you reviewed, Add bought) − what went into machines since.</p>
        <p>Trips don't record how many went in, so that last part is estimated: mini markets from HaHa sales up to each machine's last restock, nicotine from VTM units sold. Vapes are one pool: any flavor fills an empty vape slot, so storage counts all vapes together and lists top sellers to lean toward. Cigarettes and pouches stay by brand. It drifts, so count again every few weeks. Hover a number to see its parts.</p>
        {!data.vtmUnitsReady && <p className="text-warning">Nicotine sales per product start once the storage SQL is run and money-sync is redeployed. Until then nicotine storage doesn't go down as packs sell.</p>}
      </CardContent>
    </Card>
  )
}

function MovesDialog({ mode, data, vert, onClose, onSaved }: { mode: "count" | "bought"; data: StockData; vert: Vert | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [day, setDay] = useState(today())
  const [q, setQ] = useState("")
  const [vals, setVals] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const list = data.rows.filter((r) => (!vert || r.vertical === vert) && r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.vertical.localeCompare(b.vertical) || a.name.localeCompare(b.name))
  const filled = Object.entries(vals).filter(([, v]) => v.trim() !== "" && Number(v) >= 0)
  const save = async () => {
    setBusy(true)
    try {
      await saveMoves(filled.map(([k, v]) => {
        const r = data.rows.find((x) => x.vertical + x.item === k)!
        return { vertical: r.vertical, item: r.item, name: r.name, kind: mode, qty: Math.round(Number(v)), on_date: day }
      }))
      toast.success(mode === "count" ? `Counted ${filled.length} item${filled.length === 1 ? "" : "s"}` : "Saved")
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-[min(96vw,1400px)]">
        <DialogHeader>
          <DialogTitle>{mode === "count" ? "Count storage" : "Add bought"}</DialogTitle>
          <DialogDescription>{mode === "count"
            ? "Type how many single units are on the shelf. Leave a line blank to skip it. A count replaces the estimate for that item."
            : "For stock that didn't come in through Log stock or a receipt. Single units."}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <DatePicker value={day} onChange={setDay} max={today()} label={mode === "count" ? "Count date" : "Bought on"} />
          <Input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 min-w-0 flex-1" />
        </div>
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((r) => {
            const k = r.vertical + r.item
            return (
              <label key={k} className="flex items-center justify-between gap-2 border-b border-border py-1 text-sm" title={r.name}>
                <span className="min-w-0 truncate">{r.name}{r.have !== null && <span className="text-xs text-muted-foreground"> · ~{r.have}</span>}</span>
                <Input inputMode="numeric" aria-label={r.name} value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value.replace(/[^0-9]/g, "") })} className="h-8 w-16 shrink-0 text-right" />
              </label>
            )
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !filled.length} onClick={save}>{busy && <Spinner />} Save {filled.length || ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
