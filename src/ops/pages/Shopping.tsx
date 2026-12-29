// Owner shopping list: one list for both verticals, grouped by store, at the last price paid.
// Ticks are shared between phone and desktop; uploading the store's receipt adds the stock.
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Info, Pencil, Receipt, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { LoadError, PageTitle } from "@/ops/Layout"
import { useData } from "@/ops/lib/api"
import { fullDate, shortDate } from "@/ops/lib/format"
import { usd } from "@/ops/lib/money"
import { p } from "@/ops/lib/paths"
import { DAYS, loadShopping, nextShopDay, saveShopDay, saveShopItem, setTicks, type ShopData, type ShopLine } from "@/ops/lib/shopping"
import type { Vert } from "@/ops/lib/stock"
import type { Vertical } from "@/ops/lib/verticals"
import { VerticalSwitch } from "@/ops/components/VerticalSwitch"
import { useAiReview } from "@/ops/lib/ai"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ops/ui/dialog"
import { Input } from "@/ops/ui/input"
import { Label } from "@/ops/ui/label"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"

const vertOf = (v: Vertical | "all"): Vert | null => (v === "all" ? null : v === "mini" ? "mini_market" : "nicotine_tobacco")

export default function Shopping() {
  const d = useData(loadShopping)
  const [vert, setVert] = useState<Vertical | "all">("all")
  const [store, setStore] = useState<string | null>(null)
  const [edit, setEdit] = useState<ShopLine | null>(null)
  const [local, setLocal] = useState<Record<string, boolean>>({})
  const data = d.data
  const v = vertOf(vert)

  const lines = useMemo(() => (data?.lines ?? []).filter((l) => !v || l.vertical === v).map((l) => ({ ...l, ticked: local[l.key] ?? l.ticked })), [data, v, local])
  const stores = (data?.stores ?? []).filter((s) => lines.some((l) => l.store === s))
  const shown = store && stores.includes(store) ? [store] : stores
  const total = lines.reduce((a, l) => a + (l.line ?? 0), 0)
  const left = lines.filter((l) => !l.ticked).reduce((a, l) => a + (l.line ?? 0), 0)
  const unpriced = lines.filter((l) => l.line === null).length

  const ai = useAiReview("shopping", () => ({
    shop_day: data?.shopDay != null ? DAYS[data.shopDay] : "when needed",
    free_cash_after_friday: data?.freeAfter, list_total: Math.round(total * 100) / 100, storage_counted: data?.counted,
    list: lines.map((l) => ({ item: l.name, vertical: l.vertical === "mini_market" ? "mini market" : "nicotine", store: l.store, buy: `${l.packs} ${l.packLabel}`, units_needed: l.units, last_paid_each: l.price?.each ?? null, line_total: l.line, why: l.why })),
    // Last prices at every store for the same items, so it can spot a cheaper store or pack.
    other_prices: lines.flatMap((l) => l.options.slice(0, 6).map((o) => ({ item: l.name, store: o.store, receipt_line: o.name, each: o.each, on: o.date }))),
    dating_out: data?.stock.dating.map((x) => ({ item: x.name, qty: x.qty, where: x.where, expires_on: x.expires_on })) ?? [],
  }), [{ path: "/money/plan", label: "Plan" }, { path: "/stock", label: "Stock" }, { path: "/money/receipts", label: "Receipts" }])

  const tick = async (l: ShopLine, on: boolean) => {
    setLocal((x) => ({ ...x, [l.key]: on }))
    try { await setTicks([l], on) } catch (e) {
      setLocal((x) => ({ ...x, [l.key]: !on }))
      toast.error("Couldn't save the tick", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <div>
      <PageTitle title="Shopping list" sub={data ? <>
        {data.shopDay !== null ? <>For <b className="text-foreground">{fullDate(nextShopDay(data.shopDay)!)}</b> · </> : null}
        Covers every machine through its next trip, at the last price you paid.
      </> : "What to buy before the next trips."}>
        <div className="flex flex-wrap items-center gap-2">
          {data && <ShopDay value={data.shopDay} onSaved={d.reload} />}
          {ai.button}
        </div>
      </PageTitle>

      {d.error && <LoadError message={d.error} retry={d.reload} />}
      {data?.missingSql && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> Run ops-db/20261227200000_ops_shopping.sql to save ticks and store choices. The list itself works without it.
        </p>
      )}
      {data && !data.counted && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-primary/40 bg-accent px-3 py-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" /> Storage hasn't been counted yet, so this lists everything the machines need. Check the shelf before you buy, or <Link to={p("/stock")} className="underline underline-offset-2">count storage</Link> first.
        </p>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-3"><VerticalSwitch value={vert} onChange={setVert} all /></div>

      {!data && d.loading && <div className="grid grid-cols-1 gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-28" />)}</div>}
      {data && <>
        <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Stat label="Estimated total" value={usd(total)} sub={`${lines.length} items · ${stores.length} store${stores.length === 1 ? "" : "s"} · before tax${unpriced ? ` · ${unpriced} with no price yet` : ""}`} />
          <Stat label="Free cash after Friday" value={data.freeAfter === null ? "—" : usd(data.freeAfter)} sub={data.friday ? <>Friday {shortDate(data.friday)}, from <Link to={p("/money/plan")} className="underline underline-offset-2">Plan</Link></> : "From Money → Plan"} />
          {data.freeAfter !== null && total > data.freeAfter
            ? <div className="rounded-xl border border-[#a3402f] bg-[#2b1512] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[#ff9b85]">Over by {usd(total - data.freeAfter)}</p><p className="mt-1.5 text-sm leading-relaxed text-[#f2d3cc]">This list costs more than your free cash. Nothing is taken off: put it on a card you'll pay off, or skip items until after Friday.</p></div>
            : <div className="rounded-xl border border-[#2f7a52] bg-[#13221a] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[#8fe0b5]">Within free cash</p><p className="mt-1.5 text-sm text-[#cfeedd]">{data.freeAfter === null ? "Free cash isn't available." : `${usd(data.freeAfter - total)} left after this list.`} {left < total && <>Still to get: <b>{usd(left)}</b>.</>}</p></div>}
        </div>

        {ai.panel}

        {stores.length > 1 && (
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Store">
            <Chip on={!store} onClick={() => setStore(null)}>All stores</Chip>
            {stores.map((s) => <Chip key={s} on={store === s} onClick={() => setStore(s)}>{s}</Chip>)}
          </div>
        )}

        {!lines.length && <Card><CardContent className="py-10 text-center text-muted-foreground">Nothing to buy. Every machine is covered through its next trip.</CardContent></Card>}
        <div className="space-y-5">
          {shown.map((s) => <StoreBlock key={s} store={s} lines={lines.filter((l) => l.store === s)} onTick={tick} onEdit={setEdit} canSave={!data.missingSql} />)}
        </div>
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
          Need = what each machine will be short at its next trip (Par for mini markets, VTM aisles for nicotine) minus what's in storage, rounded up to the pack size.
          {data.skipped.length > 0 && <>Left off the list: {data.skipped.map((x, i) => <span key={x.vertical + x.item}>{i ? ", " : ""}{x.name} (<button type="button" className="underline underline-offset-2" onClick={async () => { await saveShopItem(x.vertical, x.item, { skip: false }); d.reload() }}>bring back</button>)</span>)}. </>}
          Each item goes to the store where your receipts show it cheapest; cigarettes and ZYN go to Costco, other nicotine to Regal or Cali. Ticks clear after 7 days.
        </p>
      </>}

      {edit && data && <BuyAsDialog line={edit} data={data} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await d.reload() }} />}
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[#3d2f12] bg-card p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-3xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn("h-10 rounded-md border px-4 font-heading text-[0.8125rem] font-bold uppercase tracking-wider",
    on ? "border-primary bg-gold text-primary-foreground" : "border-[#3d2f12] bg-card text-muted-foreground hover:text-foreground")}>{children}</button>
}

const TAG = { mini_market: "border-[#3a4248] bg-[#1f2326] text-[#c9d3da]", nicotine_tobacco: "border-[#6b4f12] bg-[#2a1f08] text-primary" }
const TAG_LABEL = { mini_market: "Mini", nicotine_tobacco: "Nicotine" }

function StoreBlock({ store, lines, onTick, onEdit, canSave }: { store: string; lines: ShopLine[]; onTick: (l: ShopLine, on: boolean) => void; onEdit: (l: ShopLine) => void; canSave: boolean }) {
  const sum = lines.reduce((a, l) => a + (l.line ?? 0), 0)
  const done = lines.filter((l) => l.ticked).length
  return (
    <Card className="gap-0 overflow-hidden border-[#3d2f12] py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-5">
        <h2 className="font-heading text-xl font-bold uppercase tracking-wider">{store}</h2>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>{done ? `${done} of ${lines.length} got · ` : `${lines.length} items · `}<b className="text-primary">{usd(sum)}</b></span>
          {store !== "Not sure where" && <Button size="sm" variant="outline" asChild><Link to={p("/money/receipts")}><Receipt /> Upload receipt</Link></Button>}
        </div>
      </div>
      <ul className="divide-y divide-border">
        {lines.map((l) => (
          <li key={l.key} className={cn("flex items-center gap-3 px-4 py-2.5 md:px-5", l.ticked && "opacity-60")}>
            <Checkbox className="size-6 md:size-5" checked={l.ticked} disabled={!canSave} onCheckedChange={(c) => onTick(l, !!c)} aria-label={`Got ${l.name}`} />
            <span className="w-14 shrink-0 text-right font-heading text-2xl font-bold tabular-nums text-primary md:w-10 md:text-xl">{l.packs}</span>
            <div className="min-w-0 flex-1">
              <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium", l.ticked && "line-through")}>
                <span className={cn("rounded border px-1.5 py-px text-3xs font-bold uppercase tracking-wider", TAG[l.vertical])}>{TAG_LABEL[l.vertical]}</span>
                {l.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {l.packLabel}{l.price ? <> · {usd(l.price.each)} each last time{l.price.name !== l.name && <> ({l.price.name})</>}</> : " · no receipt price yet"}
                <span className="hidden md:inline"> · {l.why}</span>
                {l.packUnknown && <> · <button type="button" disabled={!canSave} onClick={() => onEdit(l)} className="text-primary underline underline-offset-2">set the case size</button></>}
              </p>
            </div>
            <span className="hidden whitespace-nowrap text-right font-semibold tabular-nums sm:block">{l.line === null ? "—" : usd(l.line)}</span>
            <Button variant="ghost" size="icon" disabled={!canSave} onClick={() => onEdit(l)} aria-label={`Change how ${l.name} is bought`}><Pencil /></Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function ShopDay({ value, onSaved }: { value: number | null; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const change = async (s: string) => {
    setBusy(true)
    try { await saveShopDay(s === "" ? null : Number(s)); onSaved() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      Shop day
      <select value={value ?? ""} disabled={busy} onChange={(e) => change(e.target.value)}
        className="h-10 rounded-md border border-input bg-card px-3 text-sm font-normal normal-case tracking-normal text-foreground">
        <option value="">When needed</option>
        {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
      </select>
    </label>
  )
}

function BuyAsDialog({ line, data, onClose, onSaved }: { line: ShopLine; data: ShopData; onClose: () => void; onSaved: () => void }) {
  const known = [...new Set([...data.prices.map((x) => x.store), "Costco", "Sam's Club", "BJ's", "Georgia Wholesale", "Regal Wholesale", "Cali Kulture"])].sort()
  const [store, setStore] = useState(line.saved?.store ?? (line.store === "Not sure where" ? "" : line.store))
  const [q, setQ] = useState("")
  const [buyName, setBuyName] = useState(line.saved?.buy_name ?? line.price?.name ?? "")
  const [pack, setPack] = useState(line.packUnknown ? "" : String(line.saved?.pack_units ?? line.packUnits))
  const [busy, setBusy] = useState(false)
  const pool = data.prices.filter((x) => (!store || x.store === store) && (q ? x.name.toLowerCase().includes(q.toLowerCase()) : line.options.some((o) => o.name === x.name && o.store === x.store)))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40)

  const save = async (patch: Parameters<typeof saveShopItem>[2]) => {
    setBusy(true)
    try { await saveShopItem(line.vertical, line.item, patch); toast.success("Saved"); onSaved() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }); setBusy(false) }
  }
  const n = Number(pack)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>How you buy {line.name}</DialogTitle>
          <DialogDescription>Pick the store and the receipt line to price it from. {line.guessed && "The app guessed these from your receipts."}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="ba-store">Store</Label>
            <select id="ba-store" value={store} onChange={(e) => setStore(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
              <option value="">Cheapest from receipts</option>
              {known.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ba-q">Receipt line to price from</Label>
            <Input id="ba-q" placeholder="Search receipt lines" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {!pool.length && <p className="p-3 text-sm text-muted-foreground">No receipt lines match. Search for another name.</p>}
              {pool.map((x) => (
                <button key={x.store + x.name} type="button" onClick={() => { setBuyName(x.name); if (!store) setStore(x.store) }}
                  className={cn("flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-white/5", buyName === x.name && "bg-primary/10 text-primary")}>
                  <span className="min-w-0 truncate">{x.name} <span className="text-muted-foreground">· {x.store}</span></span>
                  <span className="whitespace-nowrap tabular-nums">{usd(x.each)} <span className="text-xs text-muted-foreground">{shortDate(x.date)}</span></span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="ba-pack">Units in one of what you buy</Label>
            <Input id="ba-pack" inputMode="numeric" value={pack} onChange={(e) => setPack(e.target.value)} />
            <p className="text-xs text-muted-foreground">A carton of cigarettes is 10, a ZYN roll is 5, a 24 pack is 24.</p>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" disabled={busy} onClick={() => save({ skip: true })}>Never put this on the list</Button>
          <Button disabled={busy || !(n > 0)} onClick={() => save({ store: store || null, buy_name: buyName || null, pack_units: Math.round(n) })}>{busy && <Spinner />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
