import { useEffect, useState } from "react"
import { ChevronDown, CircleAlert, Printer, RefreshCw, ListChecks, MapPin, Refrigerator, LayoutGrid, Plus } from "lucide-react"
import { toast } from "sonner"
import { PageActions } from "@/ops/components/PageMenu"
import { LoadError, PageTitle } from "@/ops/Layout"
import { AiListPanel, AiWhy, GenerateButton } from "@/ops/components/AiList"
import { VerticalSwitch } from "@/ops/components/VerticalSwitch"
import PackNicotine from "@/ops/pages/PackNicotine"
import { useAiList, type ListInput } from "@/ops/lib/aiLists"
import { loadStock, parFor } from "@/ops/lib/stock"
import { rowsFor } from "@/ops/lib/parCalc"
import { defaultPar } from "@/ops/lib/parRules"
import type { Vertical } from "@/ops/lib/verticals"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { DatePicker } from "@/ops/components/DatePicker"
import { lastVisitNotes, listMachines, listNotices, listParOverrides, listProducts, useData, type Category, type LastVisit, type Machine, type Notice } from "@/ops/lib/api"
import { LastVisitLine, NoticeBanner, NoticeDialog, PulseDot } from "@/ops/components/Notices"
import { HoverNote } from "@/ops/components/Paged"
import { ExpiringSoon } from "@/ops/components/ExpiringSoon"
import { addDays, daysBetween, plural, shortDate, today } from "@/ops/lib/format"
import { callFunction, supabase } from "@/ops/lib/supabase"
import { useRole } from "@/ops/lib/auth"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardHeader } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ops/ui/collapsible"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"

type Item = { product_id: string | null; name: string; qty: number; category: Category | null; was?: number; why?: string; onUndo?: () => void }
type Sales = { total: number; items: Item[] }
type Result = { machines: Record<string, Sales> }

const fetchSales = (windows: { machine_id: string; since: string }[]) => callFunction<Result>("haha-sales", { windows })

/** product id -> the notice text, for items a notice names. */
const flagsFor = (notices: Notice[]) => {
  const out = new Map<string, string>()
  for (const n of notices) for (const id of n.product_ids) out.set(id, out.has(id) ? `${out.get(id)} · ${n.body}` : n.body)
  return out
}

function Groups({ items, owner, onCategory, flags }: { items: Item[]; owner: boolean; onCategory: (it: Item, c: Category) => void; flags: Map<string, string> }) {
  const groups: [string, Item[]][] = [
    ["Drinks", items.filter((i) => i.category === "drink")],
    ["Snacks", items.filter((i) => i.category === "snack")],
    ["Not sorted yet", items.filter((i) => !i.category)],
  ]
  return <>{groups.map(([label, list]) => list.length > 0 && (
    <div key={label}>
      <div className="bg-muted px-5 py-1.5 text-2xs font-bold uppercase tracking-widest text-primary">{label}</div>
      {list.map((it) => (
        <label key={it.name} className="flex min-h-11 cursor-pointer items-center gap-3 px-5 text-sm hover:bg-muted/50 has-[[data-state=checked]]:text-muted-foreground has-[[data-state=checked]]:line-through">
          <span className={cn("w-7 font-heading text-base font-bold", it.why ? "text-primary" : "text-foreground")}>{it.qty}</span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 py-1">{it.name}{it.product_id && flags.has(it.product_id) && <PulseDot label={`Notice: ${flags.get(it.product_id)}`} />}{it.why && <span className="w-full"><AiWhy was={String(it.was)} why={it.why} label={it.name} onUndo={it.onUndo} /></span>}</span>
          {owner && !it.category && it.product_id && (
            <span className="no-print flex gap-1">
              {(["drink", "snack"] as const).map((c) => (
                <button key={c} type="button" onClick={(e) => { e.preventDefault(); onCategory(it, c) }}
                  className="rounded-md border px-2 py-0.5 text-3xs font-bold uppercase tracking-wider text-primary hover:bg-secondary">{c}</button>
              ))}
            </span>
          )}
          <Checkbox className="size-5" />
        </label>
      ))}
    </div>
  ))}</>
}

function ListSkeleton() {
  return <div className="space-y-3 px-5 py-2">{[100, 90, 95, 70, 85].map((w, i) => <Skeleton key={i} className="shimmer h-6" style={{ width: `${w}%` }} />)}</div>
}

function MachineCard({ m, since, sales, loading, onSince, owner, onCategory, notices, onAddNotice, onEditNotice, onNoticesChanged, lastVisit }: {
  lastVisit: LastVisit | undefined; m: Machine; since: string; sales: Sales | undefined; loading: boolean; onSince: (v: string) => void; owner: boolean; onCategory: (it: Item, c: Category) => void
  notices: Notice[]; onAddNotice: () => void; onEditNotice: (n: Notice) => void; onNoticesChanged: () => void
}) {
  const [open, setOpen] = useState(true)
  const d = daysBetween(since, today())
  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <Card className="print-list gap-0 overflow-hidden py-0 break-inside-avoid print:mb-4">
        <CardHeader className="gap-0 border-b bg-secondary/60 px-5 pb-4 pt-4">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Refrigerator className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="font-heading text-2xl font-bold uppercase leading-none tracking-wide text-primary">{m.name}</span>
                {loading ? <Skeleton className="shimmer h-5 w-7" /> : sales && <span className="font-heading text-xl font-semibold leading-none text-[#8a8494]">{sales.total}</span>}
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="size-3" />{m.city}</p>
            </div>
            {lastVisit && (
              <HoverNote icon={CircleAlert} tone="gold" label={`Note from the last visit to ${m.name}`} className="no-print -mt-1 shrink-0">
                <LastVisitLine lv={lastVisit} className="bg-transparent p-0 text-sm" />
              </HoverNote>
            )}
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="icon" className="no-print -mr-2 -mt-1" aria-label={open ? `Collapse ${m.name}` : `Expand ${m.name}`}>
                <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
              </Button>
            </CollapsibleTrigger>
          </div>
          <div className="no-print mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Sales since
            <DatePicker value={since} max={today()} label="Sales since" className="h-8 px-2.5 text-xs" onChange={onSince} />
            <span className="whitespace-nowrap">12 AM · {plural(d, "day")}</span>
          </div>
          <p className="hidden text-xs text-muted-foreground print:block">Since {shortDate(since)}, 12 AM</p>
          {lastVisit && <LastVisitLine lv={lastVisit} className="mt-3 hidden border border-primary/20 bg-[#1f1a10] print:flex" />}
        </CardHeader>
        <CollapsibleContent>
          <NoticeBanner notices={notices} onEdit={onEditNotice} onCleared={onNoticesChanged} />
          <CardContent className="px-0 pb-1 pt-3">
            {loading ? <ListSkeleton /> : !sales ? <p className="px-5 py-4 text-sm text-muted-foreground">Tap Pull sales from HaHa.</p>
              : sales.items.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">No sales since {shortDate(since)}.</p>
                : <Groups items={sales.items} owner={owner} onCategory={onCategory} flags={flagsFor(notices)} />}
          </CardContent>
          <div className="no-print flex justify-end px-3 pb-3"><Button variant="ghost" size="sm" onClick={onAddNotice}><Plus /> Add notice</Button></div>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

/** Mini market trips and bar trips are separate, so Pack shows one at a time. */
export default function PackPlanner() {
  const [vert, setVert] = useState<Vertical>(() => (localStorage.getItem("ops-pack") === "nicotine" ? "nicotine" : "mini"))
  const pick = (v: Vertical | "all") => { if (v !== "all") { localStorage.setItem("ops-pack", v); setVert(v) } }
  const filter = <div className="no-print mb-4 flex"><VerticalSwitch value={vert} onChange={pick} /></div>
  return vert === "mini" ? <PackMini>{filter}</PackMini> : <PackNicotine>{filter}</PackNicotine>
}

function PackMini({ children }: { children: React.ReactNode }) {
  const owner = useRole() === "owner"
  const ms = useData(listMachines)
  const [sel, setSel] = useState<string[]>([])
  const [since, setSince] = useState<Record<string, string>>({})
  const [sales, setSales] = useState<Record<string, Sales>>({})
  const [loadingIds, setLoadingIds] = useState<string[]>([])
  const [combined, setCombined] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const notices = useData(listNotices)
  const last = useData(lastVisitNotes)
  const products = useData(listProducts)
  const [dialog, setDialog] = useState<{ key: number; machineId?: string; notice?: Notice } | null>(null)
  const noticesFor = (id: string) => (notices.data ?? []).filter((n) => n.machine_id === id)
  const usable = (ms.data ?? []).filter((m) => !m.soon)

  const pull = async (ids: string[], dates: Record<string, string>) => {
    if (!ids.length) return
    setLoadingIds((x) => [...new Set([...x, ...ids])]); setErr(null)
    try {
      const r = await fetchSales(ids.map((id) => ({ machine_id: id, since: dates[id] })))
      setSales((s) => ({ ...s, ...r.machines }))
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setLoadingIds((x) => x.filter((id) => !ids.includes(id))) }
  }

  // First load: every working machine, counting from 12 AM on its last restock day.
  useEffect(() => {
    if (!ms.data) return
    const ids = ms.data.filter((m) => !m.soon).map((m) => m.id)
    const dates = Object.fromEntries(ms.data.map((m) => [m.id, m.last_restock_on ?? addDays(today(), -7)]))
    setSel(ids); setSince(dates); pull(ids, dates)
  }, [ms.data])

  const changeSince = (id: string, v: string) => { const next = { ...since, [id]: v }; setSince(next); pull([id], next) }
  const setCategory = async (it: Item, c: Category) => {
    const { error } = await supabase.from("ops_products").update({ category: c }).eq("id", it.product_id!)
    if (error) { toast.error("Couldn't save", { description: error.message }); return }
    setSales((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { ...v, items: v.items.map((x) => (x.product_id === it.product_id ? { ...x, category: c } : x)) }])))
    toast.success(`${it.name} is now a ${c}`)
  }

  const shown = usable.filter((m) => sel.includes(m.id))
  const ai = useAiList("pack:mini")
  const withAi = (m: Machine, s: Sales | undefined): Sales | undefined => {
    if (!s) return s
    const items = s.items.map((it) => {
      const c = ai.change(m.id, it.name, it.qty)
      return c ? { ...it, qty: c.qty, was: it.qty, why: c.why, onUndo: owner ? () => void ai.undo(m.id, it.name) : undefined } : it
    })
    return { items, total: items.reduce((a, i) => a + i.qty, 0) }
  }
  // What AI gets: the list on screen plus par, sales per restock cycle, storage and dates.
  const input = async (): Promise<ListInput> => {
    const ids = shown.map((m) => m.id)
    const [stock, par, ov] = await Promise.all([loadStock(), parFor(usable.map((m) => m.id)).catch(() => ({} as Awaited<ReturnType<typeof parFor>>)), listParOverrides()])
    const inStorage = stock.rows.filter((r) => r.vertical === "mini_market")
    const lines = shown.flatMap((m) => {
      const sold = par[m.id] ? rowsFor(m, par[m.id], ov, "now").rows : []
      return (sales[m.id]?.items ?? []).map((it) => {
        const p = sold.find((r) => (it.product_id ? r.product_id === it.product_id : r.name === it.name))
        const s = inStorage.find((r) => r.item === it.product_id) ?? inStorage.find((r) => r.name === it.name)
        const slot = p?.par || defaultPar(m.name, it.name).par
        const stored = s?.have ?? null
        return {
          // Never less room than the app's own number, never a raise past the slot or past storage.
          where: m.id, place: m.name, item: it.name, name: it.name, qty: it.qty, max: Math.max(it.qty, Math.min(slot, stored ?? slot)), stored,
          info: { type: it.category, slot_holds: slot, sold_in_last_cycles_oldest_first: p?.recent, sells_per_day: p && par[m.id].cycles ? Math.round(p.rate * 100) / 100 : "not enough restocks yet" },
        }
      })
    })
    return {
      lines,
      context: {
        machines: shown.map((m) => ({ name: m.name, sales_counted_since: since[m.id], usual_days_between_restocks: par[m.id]?.cycle_days ?? null })),
        dating_out: stock.dating.map((x) => ({ item: x.name, units: x.units, where: x.where, expires_on: x.expires_on })),
        machine_notices: (notices.data ?? []).filter((n) => ids.includes(n.machine_id)).map((n) => ({ machine: shown.find((m) => m.id === n.machine_id)?.name, note: n.body })),
      },
    }
  }
  const total = (f: (m: Machine) => Sales | undefined) => shown.reduce((a, m) => a + (f(m)?.total ?? 0), 0)
  const anyLoading = loadingIds.length > 0
  const merged = Object.values(
    shown.flatMap((m) => withAi(m, sales[m.id])?.items ?? []).reduce<Record<string, Item>>((acc, it) => {
      const k = it.product_id ?? it.name
      acc[k] = acc[k] ? { ...acc[k], qty: acc[k].qty + it.qty } : { ...it, why: undefined }
      return acc
    }, {}),
  ).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))

  return (
    <>
      <PageTitle title="What to pack" sub="Each machine counts sales from 12 AM on the day of its last restock. Change a date and it recounts.">
        <PageActions main={owner ? <GenerateButton ai={ai} what="packing" dayLabel="Packing for" scope={`For ${shown.map((m) => m.name).join(", ") || "no machines yet"}. Change machines on the page first if that's not right.`}
            looksAt={["Sales since each machine's last restock", "Sales pace over the last few trips, up to the day you pick", "What's in storage and what's dating out", "Machine notices and slot sizes"]}
            limits="It can't raise a line past what the slot holds or past what storage has. Every change shows its reason."
            onRun={(day) => void ai.run(day, input)} /> : null}>
          <Button variant="outline" onClick={() => setCombined(!combined)}>{combined ? <><LayoutGrid /> By machine</> : <><ListChecks /> Combined</>}</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer /> Print</Button>
        </PageActions>
      </PageTitle>
      {children}
      {ms.error && <div className="mb-4"><LoadError message={ms.error} retry={ms.reload} /></div>}
      <ExpiringSoon className="no-print mb-6" venue={(id) => ms.data?.find((m) => m.id === id)?.name ?? ""} />

      <Card className="no-print mb-6">
        <CardContent className="flex flex-col gap-5">
          <MachinePicker machines={ms.data} value={sel} onChange={setSel} className="md:grid-cols-4" />
          <Button onClick={() => pull(shown.map((m) => m.id), since)} disabled={anyLoading || !shown.length}
            className="h-14 px-7 text-base [&_svg]:size-5">
            {anyLoading ? <><Spinner className="size-5" /> Pulling from HaHa…</> : <><RefreshCw className="size-5" /> Pull sales from HaHa</>}
          </Button>
        </CardContent>
      </Card>
      {err && <div className="mb-4"><LoadError message={err} retry={() => pull(shown.map((m) => m.id), since)} /></div>}

      <AiListPanel ai={ai} title="Packing list" totals={`${total((m) => withAi(m, sales[m.id]))} units, app's math had ${total((m) => sales[m.id])}`} seenBy="Jacob and Abbey see it too" owner={owner} />

      {combined ? (
        <Card className="print-list gap-0 overflow-hidden py-0">
          <CardHeader className="border-b bg-secondary/60 px-5 py-4">
            <span className="font-heading text-2xl font-bold uppercase tracking-wide text-primary">All machines <span className="text-xl text-[#8a8494]">{merged.reduce((s, i) => s + i.qty, 0)}</span></span>
            <p className="text-xs text-muted-foreground">{shown.map((m) => `${m.name} since ${shortDate(since[m.id] ?? today())}`).join(" · ")}</p>
          </CardHeader>
          <NoticeBanner notices={shown.flatMap((m) => noticesFor(m.id))} prefix={(n) => shown.find((m) => m.id === n.machine_id)?.name ?? ""}
            onEdit={(n) => setDialog({ key: Date.now(), notice: n })} onCleared={notices.reload} />
          <CardContent className="px-0 pb-3 pt-3">{anyLoading ? <ListSkeleton /> : <Groups items={merged} owner={owner} onCategory={setCategory} flags={flagsFor(shown.flatMap((m) => noticesFor(m.id)))} />}</CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-3 print:block print:columns-2 print:gap-4">
          {!ms.data && [0, 1, 2].map((i) => <Card key={i} className="gap-3 p-5"><Skeleton className="shimmer h-6 w-32" /><Skeleton className="shimmer h-4 w-44" />{[100, 92, 96].map((w, j) => <Skeleton key={j} className="shimmer h-6" style={{ width: `${w}%` }} />)}</Card>)}
          {shown.map((m) => (
            <MachineCard key={m.id} m={m} since={since[m.id] ?? today()} sales={withAi(m, sales[m.id])} loading={loadingIds.includes(m.id)}
              onSince={(v) => changeSince(m.id, v)} owner={owner} onCategory={setCategory}
              notices={noticesFor(m.id)} onNoticesChanged={notices.reload} lastVisit={last.data?.get(m.id)}
              onAddNotice={() => setDialog({ key: Date.now(), machineId: m.id })} onEditNotice={(n) => setDialog({ key: Date.now(), notice: n })} />
          ))}
        </div>
      )}
      {dialog && ms.data && (
        <NoticeDialog key={dialog.key} open onOpenChange={(v) => { if (!v) setDialog(null) }} machines={ms.data} products={products.data ?? []}
          machineId={dialog.machineId} notice={dialog.notice} onSaved={notices.reload} />
      )}
    </>
  )
}
