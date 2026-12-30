// Owner Stock page: storage on hand (estimate), what the next trips need, dating out, cost changes.
import { useAiReview } from "@/ops/lib/ai"
import { LINKS, stockBrief } from "@/ops/lib/aiData"
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowUpDown, Boxes, ClipboardList, Info, PackageMinus, Plus, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { daysBetween, fullDate, shortDate, today } from "@/ops/lib/format"
import { p } from "@/ops/lib/paths"
import { loadStock, removeFromStorage, restartStocking, saveMoves, setCaseUnits, stopStocking, type PullReason, type StockData, type StockRow, type StockStatus, type Vert } from "@/ops/lib/stock"
import { setReturned } from "@/ops/lib/machineLoads"
import { PageActions } from "@/ops/components/PageMenu"
import { FilterMenu } from "@/ops/components/Filters"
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
  const d = useData(() => loadStock())
  const [vert, setVert] = useState<Vertical | "all">("all")
  const [dialog, setDialog] = useState<"count" | "bought" | null>(null)
  const [pull, setPull] = useState<StockRow | null>(null)
  const data = d.data
  const v = vertOf(vert)
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !v || r.vertical === v), [data, v])
  const ai = useAiReview("stock", () => (data ? stockBrief(data) : {}), LINKS.stock)

  return (
    <div>
      <PageTitle title="Stock" sub={<>What's in storage, what the next trips need, and what's dating out.{data && <> {data.lastCount ? `Last shelf count: ${shortDate(data.lastCount)} (${daysBetween(data.lastCount, today())} days ago).` : "No shelf count yet."}</>}</>}>
        <PageActions main={<Button disabled={!data || data.missingSql} onClick={() => setDialog("count")}><ClipboardList /> Count storage</Button>}>
          {data && ai.button}
          <Button variant="outline" asChild><Link to={p("/stock/log")}><Plus /> Log stock</Link></Button>
          <Button variant="outline" disabled={!data || data.missingSql} onClick={() => setDialog("bought")}><Boxes /> Add bought</Button>
        </PageActions>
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
        <div className="mb-6 grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          <BuyCard rows={rows} counted={!!data.lastCount} />
          <DatingCard data={data} reload={d.reload} />
          <PulledCard data={data} vert={v} />
          {data.takenOut.length > 0 && v !== "mini_market" && <TakenOutCard data={data} reload={d.reload} />}
          <CostCard data={data} />
        </div>
        <StorageTable rows={rows} reload={d.reload} onPull={setPull} />
        <StoppedLine data={data} vert={v} reload={d.reload} />
        <HowCard data={data} />
      </>}

      {pull && <PullDialog r={pull} onClose={() => setPull(null)} onSaved={async () => { setPull(null); await d.reload() }} />}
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
        {buy.length > 0 && <CardAction><span className={cn("rounded-md border px-2 py-0.5 text-xs font-semibold", BADGE.short)}>{buy.length} item{buy.length === 1 ? "" : "s"}</span></CardAction>}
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

function DatingCard({ data, reload }: { data: StockData; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const pullBatch = async (x: StockData["dating"][number]) => {
    const r = data.rows.find((y) => y.vertical === "mini_market" && y.item === x.item)
    if (!r) return
    setBusy(x.id)
    try {
      const how = await removeFromStorage(r, Math.min(x.units, r.have ?? x.units), x.days < 0 ? "expired" : "other", [x.id])
      toast.success(`Pulled ${x.units} ${x.name}`, { description: how === "pulled" ? "It's on Pulled and expired now." : "Storage updated. Run the pulled SQL to track pulls separately." })
      await reload()
    } catch (e) { toast.error("Couldn't pull it", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }
  const line = (x: StockData["dating"][number]) => (
    <div key={x.id} className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0"><span className="block truncate">{x.name}</span><span className="text-xs text-muted-foreground">{x.where}, {x.qty}</span></span>
      <span className="flex shrink-0 items-center gap-3">
        <span className={cn("whitespace-nowrap", x.days < 0 ? "text-[#ff9b9b]" : "text-gold")}>{x.days < 0 ? `expired ${shortDate(x.expires_on)}` : shortDate(x.expires_on)}</span>
        {x.item && data.rows.some((y) => y.vertical === "mini_market" && y.item === x.item) && (
          <button type="button" disabled={busy === x.id} onClick={() => void pullBatch(x)} className="text-xs text-primary underline underline-offset-2 normal-case tracking-normal disabled:opacity-50">{busy === x.id ? "Pulling…" : "Pull"}</button>
        )}
      </span>
    </div>
  )
  return (
    <Card className={CARD}>
      <CardHeader><CardTitle className="text-gold">Dating out</CardTitle>
        <CardDescription>Expires within 14 days (7 for short shelf life). Load these first or pull them.</CardDescription>
        {data.dating.length > 0 && <CardAction><span className={cn("rounded-md border px-2 py-0.5 text-xs font-semibold", BADGE.thin)}>{data.dating.length} batch{data.dating.length === 1 ? "" : "es"}</span></CardAction>}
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

const REASON: Record<PullReason, [string, string]> = {
  expired: ["Expired", "border-[#7a2a2a] bg-[#4a1717] text-[#ff9b9b]"],
  damaged: ["Damaged", "border-[#6b4a12] bg-[#3d2a0c] text-[#ffc46b]"],
  stopped: ["Stopped selling", "border-[#3a3a3a] bg-[#222] text-[#b5ad9b]"],
  other: ["Other", "border-[#3a3a3a] bg-[#222] text-[#b5ad9b]"],
}

function PulledCard({ data, vert }: { data: StockData; vert: Vert | null }) {
  const list = data.pulled.filter((m) => !vert || m.vertical === vert)
  const month = today().slice(0, 7)
  const thisMonth = list.filter((m) => m.on_date.slice(0, 7) === month && m.reason !== "stopped").reduce((a, m) => a + m.qty, 0)
  const line = (m: StockData["pulled"][number]) => {
    const [l, cls] = REASON[(m.reason ?? "other") as PullReason] ?? REASON.other
    return (
      <div key={m.id} className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0"><span className="block truncate">{m.name}</span><span className="text-xs text-muted-foreground">{shortDate(m.on_date)}{m.note ? ` · ${m.note}` : ""}</span></span>
        <span className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{m.qty}</span><span className={cn("whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold", cls)}>{l}</span></span>
      </div>
    )
  }
  return (
    <Card className={cn(CARD, "border-border")}>
      <CardHeader><CardTitle className="text-gold">Pulled and expired</CardTitle>
        <CardDescription>Stock taken out of storage and not sold, tracked on its own. Pull from Dating out or the Remove button in the table.</CardDescription>
        {thisMonth > 0 && <CardAction><span className={cn("rounded-md border px-2 py-0.5 text-xs font-semibold", BADGE.short)}>{thisMonth} this month</span></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col divide-y text-sm">
        {!list.length && <p className="text-muted-foreground">Nothing pulled yet.</p>}
        {list.slice(0, SHOW).map(line)}
        <ViewAll n={list.length} title="Pulled and expired">{list.map(line)}</ViewAll>
      </CardContent>
    </Card>
  )
}

/** Unsold units VTM shows leaving a machine. They count as back in storage until marked gone. */
function TakenOutCard({ data, reload }: { data: StockData; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const list = data.takenOut
  const flip = async (x: StockData["takenOut"][number]) => {
    setBusy(x.id)
    try { await setReturned(x, !x.returned); toast.success(x.returned ? `${x.qty} ${x.name} left out of storage` : `${x.qty} ${x.name} back in storage`); await reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }
  const line = (x: StockData["takenOut"][number]) => (
    <div key={x.id} className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0"><span className="block truncate">{x.name}</span><span className="text-xs text-muted-foreground">{shortDate(x.day)} · {x.machine}</span></span>
      <span className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{x.qty}</span>
        <span className={cn("whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold", x.returned ? BADGE.ok : BADGE.idle)}>{x.returned ? "In storage" : "Gone"}</span>
        <button type="button" disabled={busy === x.id} onClick={() => void flip(x)} className="text-xs text-primary underline underline-offset-2 normal-case tracking-normal disabled:opacity-50">{busy === x.id ? "Saving…" : x.returned ? "Not kept" : "Kept it"}</button>
      </span>
    </div>
  )
  return (
    <Card className={cn(CARD, "border-border")}>
      <CardHeader><CardTitle className="text-gold">Taken out of machines</CardTitle>
        <CardDescription>Nicotine units that left a machine without selling, from VTM. They count as back in storage unless you say they weren't kept.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y text-sm">
        {list.slice(0, SHOW).map(line)}
        <ViewAll n={list.length} title="Taken out of machines">{list.map(line)}</ViewAll>
      </CardContent>
    </Card>
  )
}

/** Items you stopped selling, with a way to bring each back. */
function StoppedLine({ data, vert, reload }: { data: StockData; vert: Vert | null; reload: () => Promise<void> }) {
  const list = data.stopped.filter((x) => !vert || x.vertical === vert)
  const [busy, setBusy] = useState<string | null>(null)
  if (!list.length) return null
  const back = async (x: StockData["stopped"][number]) => {
    setBusy(x.item)
    try { await restartStocking(x); toast.success(`${x.name} is back on Stock`); await reload() }
    catch (e) { toast.error("Couldn't bring it back", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(null) }
  }
  return (
    <p className="-mt-3 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span>No longer selling, hidden from Stock and the shopping list:</span>
      {list.map((x) => (
        <span key={x.vertical + x.item} className="flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-foreground">
          {x.name}
          <button type="button" disabled={busy === x.item} onClick={() => void back(x)} className="text-xs text-primary underline underline-offset-2 normal-case tracking-normal">{busy === x.item ? "…" : "Bring back"}</button>
        </span>
      ))}
    </p>
  )
}

function PullDialog({ r, onClose, onSaved }: { r: StockRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const [mode, setMode] = useState<"pull" | "stop">("pull")
  const [reason, setReason] = useState<PullReason>("expired")
  const [picked, setPicked] = useState<string[]>([])
  const [qty, setQty] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const batches = r.batches ?? []
  const fromBatches = batches.filter((b) => picked.includes(b.id)).reduce((a, b) => a + b.units, 0)
  const n = qty.trim() ? Math.round(Number(qty)) : fromBatches
  const toggle = (id: string) => { setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]); setQty("") }
  const save = async () => {
    setBusy(true)
    try {
      if (mode === "stop") {
        await stopStocking(r, batches.map((b) => b.id))
        toast.success(`Stopped selling ${r.name}`, { description: "Hidden from Stock and the shopping list. Bring it back from under the table." })
      } else {
        const how = await removeFromStorage(r, n, reason, picked, note)
        toast.success(`Pulled ${n} ${r.name}`, { description: how === "pulled" ? "It's on Pulled and expired now." : "Storage updated. Run the pulled SQL to track pulls separately." })
      }
      await onSaved()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  const t = today()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Remove from storage</DialogTitle>
          <DialogDescription>{r.name}{r.have !== null ? ` · about ${r.have} in storage` : " · not counted yet"}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {([["pull", "Pull some"], ["stop", "Stop selling it"]] as const).map(([k, l]) => (
            <Button key={k} variant={mode === k ? "default" : "outline"} onClick={() => setMode(k)}>{l}</Button>
          ))}
        </div>
        {mode === "pull" ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              {(["expired", "damaged", "other"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setReason(k)} className={cn("rounded-md border px-3 py-1.5 text-xs font-semibold normal-case tracking-normal", reason === k ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground")}>{REASON[k][0]}</button>
              ))}
            </div>
            {batches.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Batches in storage (from receipts and Log stock). Pick the ones you're pulling:</p>
                <div className="divide-y rounded-md border">
                  {batches.map((b) => {
                    const gone = !!b.expires_on && b.expires_on < t
                    return (
                      <label key={b.id} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                        <input type="checkbox" checked={picked.includes(b.id)} onChange={() => toggle(b.id)} className="size-4 accent-[var(--color-primary)]" />
                        <span className="flex-1">{b.units !== b.qty ? `${b.qty} case${b.qty === 1 ? "" : "s"} (${b.units})` : b.qty}{b.purchased_on ? ` · bought ${shortDate(b.purchased_on)}` : ""}</span>
                        <span className={cn("text-xs", gone ? "text-[#ff9b9b]" : "text-muted-foreground")}>{b.expires_on ? `${gone ? "expired" : "expires"} ${shortDate(b.expires_on)}` : "no date"}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}
            <label className="flex items-center justify-between gap-3">Single units pulled
              <Input inputMode="numeric" aria-label="Units pulled" value={qty || (fromBatches ? String(fromBatches) : "")} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ""))} className="h-9 w-24 text-right" />
            </label>
            <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} className="h-9" />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {r.have ? `The ${r.have} left in storage are pulled as "Stopped selling". ` : ""}It's hidden from Stock, Buy before next run and the shopping list. You can bring it back from under the table any time.
            {r.vertical === "mini_market" && " If it's still in a machine's layout on Par, set its par to 0 there too."}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (mode === "pull" && !(n > 0) && !picked.length)} onClick={save}>{busy && <Spinner />} {mode === "stop" ? "Stop selling" : `Pull ${n || ""}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

function StorageTable({ rows: all, reload, onPull }: { rows: StockRow[]; reload: () => Promise<void>; onPull: (r: StockRow) => void }) {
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
          <FilterMenu label="Sort by" icon={ArrowUpDown} value={sort} onPick={setSort} options={SORTS} />
          <span className="ml-auto text-xs text-muted-foreground">{rows.length} product{rows.length === 1 ? "" : "s"}</span>
        </div>
        <Table className="min-w-[800px]">
          <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">In storage</TableHead><TableHead className="text-right">Need next trip</TableHead><TableHead>Covers</TableHead><TableHead>Soonest expiry</TableHead><TableHead>Units per case</TableHead><TableHead>Last bought</TableHead><TableHead><span className="sr-only">Remove</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {!rows.length && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing here yet.</TableCell></TableRow>}
            {paged.rows.map((r) => (
              <TableRow key={r.vertical + r.item}>
                <TableCell>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-muted-foreground">{r.vertical === "mini_market" ? "Mini market" : r.pool ? "Nicotine · counted as one pool, any flavor fills a slot" : "Nicotine"}</p>
                  {r.pool && r.pool.length > 0 && <PoolDetails pool={r.pool} />}
                </TableCell>
                <TableCell className="text-right tabular-nums" title={r.count ? `Count ${r.count.qty} on ${shortDate(r.count.on_date)} + bought ${r.bought} − loaded ~${r.loaded}${r.back ? ` + taken back out ${r.back}` : ""}${r.pulled ? ` − pulled ${r.pulled}` : ""}` : undefined}>{r.have ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.need || "—"}</TableCell>
                <TableCell><span className={cn("whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold", BADGE[r.status])}>{label(r)}</span></TableCell>
                <TableCell className="text-muted-foreground">{r.soonest ? fullDate(r.soonest) : "—"}</TableCell>
                <TableCell><CaseCell r={r} reload={reload} /></TableCell>
                <TableCell className="text-muted-foreground">{r.lastBought ? shortDate(r.lastBought) : "—"}</TableCell>
                <TableCell className="text-right"><Button size="icon" variant="outline" aria-label={`Remove ${r.name} from storage`} title="Remove from storage" onClick={() => onPull(r)}><PackageMinus /></Button></TableCell>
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
function PoolDetails({ pool: all }: { pool: NonNullable<StockRow["pool"]> }) {
  const pool = all.filter((x) => x.sold30 || x.empty || x.counted || x.left)
  const top = pool.filter((x) => x.sold30 > 0).slice(0, 3).map((x) => x.name)
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-primary underline underline-offset-2">{top.length ? `Top sellers: ${top.join(", ")}` : `${pool.length} flavors`}</summary>
      <table className="mt-2 w-full max-w-md text-left">
        <thead className="text-muted-foreground"><tr><th className="py-1 font-medium">Flavor</th><th className="py-1 text-right font-medium">Sold 30 days</th><th className="py-1 text-right font-medium">Empty slots</th><th className="py-1 text-right font-medium">Last count</th><th className="py-1 text-right font-medium">In storage</th></tr></thead>
        <tbody>
          {pool.map((x) => (
            <tr key={x.name} className="border-t border-border">
              <td className="py-1 pr-2">{x.name}{x.aside && <span className="block text-muted-foreground">Pulled from machines, not counted in the pool</span>}</td>
              <td className="py-1 text-right tabular-nums">{x.sold30 || "—"}</td>
              <td className="py-1 text-right tabular-nums">{x.empty || "—"}</td>
              <td className="py-1 text-right tabular-nums">{x.counted ?? "—"}</td>
              <td className="py-1 text-right tabular-nums">{x.left ?? "—"}</td>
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
        <p>In storage = your last shelf count + what you bought since (Log stock, receipts you reviewed, Add bought) − what went into machines since − what you pulled (expired, damaged).</p>
        <p>Trips don't record how many went in: mini markets are estimated from HaHa sales up to each machine's last restock, nicotine from what VTM shows going into each machine. Nicotine you take out of a machine unsold goes back into storage, unless you mark it not kept. Vapes are one pool: any flavor fills an empty vape slot, so storage counts all vapes together and lists top sellers to lean toward. Cigarettes and pouches stay by brand. It drifts, so count again every few weeks. Hover a number to see its parts.</p>
        {!data.missingSql && !data.loadsReady && <p className="text-warning">Machine load tracking starts once ops-db/20261230010000_ops_vtm_loads_ai_lists.sql is run and the next hourly sync finishes. Until then nicotine storage only goes down as packs sell.</p>}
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
  const [added, setAdded] = useState<string[]>([])
  // Vapes are counted by flavor, and things machines no longer carry can still be on the shelf.
  const items: { vertical: Vert; item: string; name: string; have: number | null }[] = [
    ...data.rows.flatMap((r) => (r.pool ? r.pool.map((x) => ({ vertical: r.vertical, item: x.name, name: x.name, have: x.left })) : [r])),
    ...[...data.pastNic, ...added].map((n) => ({ vertical: "nicotine_tobacco" as const, item: n, name: n, have: null })),
  ]
  const list = items.filter((r) => (!vert || r.vertical === vert) && r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.vertical.localeCompare(b.vertical) || a.name.localeCompare(b.name))
  const filled = Object.entries(vals).filter(([, v]) => v.trim() !== "" && Number(v) >= 0)
  const save = async () => {
    setBusy(true)
    try {
      await saveMoves(filled.map(([k, v]) => {
        const r = items.find((x) => x.vertical + x.item === k)!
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
            ? "Type how many single units are on the shelf. Leave a line blank to skip it. A count replaces the estimate for that item. Count before you take anything out for a trip."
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
        {q.trim().length > 2 && !items.some((x) => x.name.toLowerCase() === q.trim().toLowerCase()) && vert !== "mini_market" && (
          <Button variant="outline" size="sm" className="justify-self-start" onClick={() => { setAdded([...added, q.trim()]); setQ("") }}><Plus /> Add "{q.trim()}" as a nicotine item</Button>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !filled.length} onClick={save}>{busy && <Spinner />} Save {filled.length || ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
