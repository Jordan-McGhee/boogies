// Pack, nicotine half: cigarettes, pouches and vapes to bring to each bar machine, from VTM's live counts.
import { useState } from "react"
import { Cigarette, LayoutGrid, ListChecks, MapPin, PackageX, Printer } from "lucide-react"
import { LoadError, PageTitle } from "@/ops/Layout"
import { AiListPanel, AiWhy, GenerateButton } from "@/ops/components/AiList"
import { PageActions } from "@/ops/components/PageMenu"
import { MachinePicker } from "@/ops/components/MachinePicker"
import { holdToStorage, useAiList, type ListInput } from "@/ops/lib/aiLists"
import { listNotices, useData } from "@/ops/lib/api"
import { useRole } from "@/ops/lib/auth"
import { when } from "@/ops/lib/format"
import { loadNicotine, nicLists, type NicItem } from "@/ops/lib/packNicotine"
import type { NicKind } from "@/ops/lib/stock"
import { Button } from "@/ops/ui/button"
import { Card } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Skeleton } from "@/ops/ui/skeleton"

const KINDS: [NicKind, string][] = [["cig", "Cigarettes"], ["pouch", "Pouches"], ["vape", "Vapes"]]
type Row = NicItem & { where: string; bring: number; why?: string; parts?: string }
const sum = (l: { bring: number }[]) => l.reduce((a, x) => a + x.bring, 0)

export default function PackNicotine({ children }: { children: React.ReactNode }) {
  const owner = useRole() === "owner"
  const q = useData(loadNicotine)
  const ai = useAiList("pack:nicotine")
  const [sel, setSel] = useState<string[] | null>(null)
  const [combined, setCombined] = useState(false)
  const machines = q.data?.machines ?? null
  const picked = sel ?? machines?.map((m) => m.id) ?? []
  const lists = q.data ? nicLists(q.data, picked) : new Map<string, NicItem[]>()
  const inView = (machines ?? []).filter((m) => picked.includes(m.id))
  const all: Row[] = holdToStorage(inView.flatMap((m) => (lists.get(m.id) ?? []).map((i): Row => {
    const c = ai.change(m.id, i.item, i.qty, Math.min(i.empty, i.stored ?? i.empty))
    return { ...i, where: m.id, bring: c?.qty ?? i.qty, why: c?.why }
  }))).map((r) => (r.bring === r.qty ? { ...r, why: undefined } : r))
  const shown = inView.map((m) => ({ m, rows: all.filter((r) => r.where === m.id) }))
  const merged = Object.values(shown.reduce<Record<string, Row>>((acc, { m, rows }) => {
    for (const r of rows) {
      const e = acc[r.item], part = r.bring ? `${m.name} ${r.bring}` : ""
      acc[r.item] = e ? { ...e, bring: e.bring + r.bring, empty: e.empty + r.empty, parts: [e.parts, part].filter(Boolean).join(" · ") } : { ...r, why: undefined, parts: part }
    }
    return acc
  }, {})).sort((a, b) => b.bring - a.bring || a.item.localeCompare(b.item))
  const math = all.reduce((a, r) => a + r.qty, 0)

  const input = async (): Promise<ListInput> => {
    const notices = await listNotices().catch(() => [])
    return {
      lines: inView.flatMap((m) => (lists.get(m.id) ?? []).map((i) => ({
        where: m.id, place: m.name, item: i.item, name: i.item, qty: i.qty, max: Math.min(i.empty, i.stored ?? i.empty), stored: i.stored,
        info: { kind: i.kind, in_machine: i.now, holds: i.max, empty_slots: i.empty, sold_7_days: i.sold7, sold_30_days: i.sold30 },
      }))),
      context: {
        machines: inView.map((m) => ({ name: m.name, last_restock: m.last_restock_on ?? null })),
        machine_notices: notices.filter((n) => picked.includes(n.machine_id)).map((n) => ({ machine: inView.find((m) => m.id === n.machine_id)?.name, note: n.body })),
        storage_updated_from: q.data?.updated,
      },
    }
  }

  return (
    <>
      <PageTitle title="What to pack" sub={<>Empty slots in each machine, as far as storage covers them.{q.data?.updated && ` VTM counts from ${when(q.data.updated)}.`}</>}>
        <PageActions main={owner ? <GenerateButton ai={ai} what="packing" dayLabel="Packing for" scope={`For ${shown.map((s) => s.m.name).join(", ") || "no machines yet"}. Change machines on the page first if that's not right.`}
            looksAt={["Empty slots in every aisle, from VTM", "What's left in storage, by brand and by flavor", "Sales from the last 7 and 30 days, per machine", "Machine notices, weekends and holidays"]}
            limits="It can't pack more than the empty slots or more than storage has. Every change shows its reason."
            onRun={(day) => void ai.run(day, input)} /> : null}>
          <Button variant="outline" onClick={() => setCombined(!combined)}>{combined ? <><LayoutGrid /> By machine</> : <><ListChecks /> Combined</>}</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer /> Print</Button>
        </PageActions>
      </PageTitle>
      {children}
      {q.error && <LoadError message={q.error} retry={q.reload} />}
      <MachinePicker machines={machines} value={picked} onChange={setSel} className="no-print mb-5 md:grid-cols-4" />
      <AiListPanel ai={ai} title="Packing list" totals={`${sum(all)} units, app's math had ${math}`} seenBy="Jacob and Abbey see it too" owner={owner} />
      {combined
        ? <ListCard title="All machines" sub="Everything to pull from storage" rows={merged} />
        : <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 print:block print:columns-2 print:gap-4">
          {!q.data && !q.error && [0, 1].map((i) => <Skeleton key={i} className="shimmer h-72 rounded-xl" />)}
          {shown.map(({ m, rows }) => <ListCard key={m.id} title={m.name} sub={m.city} place rows={rows} onUndo={owner ? (r) => void ai.undo(m.id, r.item) : undefined} />)}
        </div>}
    </>
  )
}

function ListCard({ title, sub, place, rows, onUndo }: { title: string; sub: string; place?: boolean; rows: Row[]; onUndo?: (r: Row) => void }) {
  const out = rows.filter((r) => r.bring === 0 && r.stored === 0)
  const skip = rows.filter((r) => r.bring === 0 && r.stored !== 0)
  return (
    <Card className="gap-0 overflow-hidden py-0 md:gap-0 md:py-0 print-list break-inside-avoid print:mb-4">
      <div className="flex items-center gap-3 border-b bg-secondary/60 px-5 py-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Cigarette className="size-5" /></span>
        <div className="min-w-0">
          <p className="font-heading text-2xl font-bold uppercase leading-none tracking-wide text-primary">{title} <span className="text-xl font-semibold text-muted-foreground">{sum(rows)}</span></p>
          <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">{place && <MapPin className="size-3" />}{sub}</p>
        </div>
      </div>
      {!rows.length && <p className="px-5 py-5 text-sm text-muted-foreground">Every aisle is full.</p>}
      {KINDS.map(([k, label]) => {
        const list = rows.filter((r) => r.kind === k && r.bring > 0)
        return list.length > 0 && (
          <div key={k}>
            <div className="flex justify-between bg-muted px-5 py-1.5 text-2xs font-bold uppercase tracking-widest text-primary"><span>{label}</span><span className="text-muted-foreground">{sum(list)}</span></div>
            {list.map((r) => (
              <label key={r.item} className="flex min-h-12 cursor-pointer items-center gap-3 px-5 py-1.5 text-sm hover:bg-muted/50 has-[[data-state=checked]]:text-muted-foreground has-[[data-state=checked]]:line-through">
                <span className={`w-7 font-heading text-lg font-bold ${r.why ? "text-primary" : "text-foreground"}`}>{r.bring}</span>
                {r.image && <img src={r.image} alt="" className="no-print size-8 shrink-0 object-contain" />}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{r.item}</span>
                  <span className="block text-xs text-muted-foreground">{r.parts ?? `Aisle ${r.aisles.join(", ")} has ${r.now} of ${r.max} · sold ${r.sold30} in 30 days`}</span>
                  {!r.why && r.bring < r.empty && <span className="block text-xs text-warning">Room for {r.empty}, storage has {r.stored}</span>}
                  {r.why && <AiWhy was={String(r.qty)} why={r.why} label={r.item} onUndo={onUndo && (() => onUndo(r))} />}
                </span>
                <Checkbox className="size-5" />
              </label>
            ))}
          </div>
        )
      })}
      {skip.length > 0 && <div className="border-t px-5 py-3 text-sm"><p className="mb-1.5 text-2xs font-bold uppercase tracking-widest text-muted-foreground">Leave for next time</p>{skip.map((r) => <div key={r.item} className="py-1">{r.item}{r.why && <AiWhy was={String(r.qty)} why={r.why} label={r.item} onUndo={onUndo && (() => onUndo(r))} />}{!r.why && <span className="block text-xs text-muted-foreground">Room for {r.empty}. Storage has {r.stored}, going to machines that sell it faster.</span>}</div>)}</div>}
      {out.length > 0 && (
        <div className="border-t border-[#5c2a22] bg-[#201412] px-5 py-3 text-sm">
          <p className="mb-1.5 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-widest text-[#ff9b85]"><PackageX className="size-3.5" />None in storage</p>
          {out.map((r) => <p key={r.item} className="flex justify-between gap-3 py-0.5"><span>{r.item}</span><span className="whitespace-nowrap text-muted-foreground">room for {r.empty}</span></p>)}
        </div>
      )}
    </Card>
  )
}
