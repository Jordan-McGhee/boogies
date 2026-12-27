import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, Camera, ChevronLeft, ChevronRight, Clock, Route, StickyNote } from "lucide-react"
import { KIND_CLS, KIND_LABEL, getMachineNotes, useData, type Trip } from "@/ops/lib/api"
import { longDate, money, plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { p } from "@/ops/lib/paths"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/ops/ui/sheet"

// One dot color per person, in a stable order (first seen gets purple, then pink, then gray...).
const DOTS = ["bg-[#fad458]", "bg-[#60a5fa]", "bg-[#a39b88]", "bg-[#f472b6]", "bg-[#e19c13]", "bg-[#2dd4bf]"]

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`

type Names = (t: Trip) => string

function Chip({ t, names, dot, onOpen }: { t: Trip; names: Names; dot: string | null; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title={`${longDate(t.trip_date)} · ${names(t)}`}
      className={cn("flex w-full items-center gap-1.5 truncate rounded-md px-1.5 py-1 text-left text-[11px] font-semibold normal-case leading-tight tracking-normal transition-colors",
        t.kind === "nicotine_tobacco" ? "bg-pink-500/15 text-pink-200 hover:bg-pink-500/25" : t.kind === "shopping" ? "bg-sky-500/15 text-sky-200 hover:bg-sky-500/25" : "bg-secondary text-primary hover:bg-[#2f2a20]")}>
      {dot && <span className={cn("size-2 shrink-0 rounded-full", dot)} />}
      <span className="truncate">{names(t)}</span>
    </button>
  )
}

function TripSheet({ t, names, owner, onClose }: { t: Trip | null; names: Names; owner: boolean; onClose: () => void }) {
  const notes = useData(() => (t ? getMachineNotes(t.id) : Promise.resolve({} as Record<string, string>)), [t?.id])
  const machineName = (id: string) => names({ ...t!, machine_ids: [id] })
  return (
    <Sheet open={!!t} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        {t && <>
          <SheetHeader className="border-b">
            <div className="flex flex-wrap gap-2">
              <Badge className={KIND_CLS[t.kind]}>{KIND_LABEL[t.kind]}</Badge>
              {t.paid_at ? <Badge className="bg-success/10 text-success">Paid {shortDate(tsDay(t.paid_at))}</Badge>
                : t.owner_trip ? <Badge variant="outline">Owner trip · not paid out</Badge>
                : <Badge className="bg-warning/10 text-warning">Unpaid</Badge>}
            </div>
            <SheetTitle className="font-heading text-xl uppercase tracking-wide">{longDate(t.trip_date)}</SheetTitle>
            {owner && <SheetDescription>{t.member_name ?? "Restocker"}{t.source === "backfill" ? " · added from past records" : ""}</SheetDescription>}
          </SheetHeader>
          <div className="space-y-5 overflow-y-auto p-4">
            <div className="flex flex-wrap gap-2">
              {t.machine_ids.map((m) => <span key={m} className="rounded-lg bg-primary px-3 py-1.5 font-heading text-sm font-bold uppercase tracking-wide text-primary-foreground shadow-[2px_2px_0_#fad458]">{machineName(m) || "Machine"}</span>)}
            </div>
            <div className="grid grid-cols-3 divide-x rounded-xl border text-center">
              {[["Hours", String(t.hours)], ["Miles", String(t.miles)], [t.owner_trip ? "Tracked" : "Owed", money(t.owed)]].map(([k, v]) => (
                <div key={k} className="py-3"><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{k}</p><p className="font-heading text-xl font-bold">{v}</p></div>
              ))}
            </div>
            {t.machine_ids.filter((m) => notes.data?.[m]).map((m) => (
              <div key={m}><p className="text-[11px] font-bold uppercase tracking-wider text-primary">{machineName(m)} note</p><p className="whitespace-pre-line text-sm">{notes.data![m]}</p></div>
            ))}
            {t.notes && <div className="flex gap-2 text-sm"><StickyNote className="mt-0.5 size-4 shrink-0 text-primary" /><p className="whitespace-pre-line">{t.notes}</p></div>}
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Camera className="size-4" /> {plural(t.photo_count, "photo")}</p>
          </div>
          <div className="mt-auto border-t p-4">
            <Button asChild className="w-full"><Link to={p(`/trips/${t.id}`)}>Open trip <ArrowRight /></Link></Button>
          </div>
        </>}
      </SheetContent>
    </Sheet>
  )
}

/** Month grid of trips. Tap a trip for a summary, then Open trip for the full page. */
export function TripsCalendar({ trips, names, owner }: { trips: Trip[]; names: Names; owner: boolean }) {
  const t0 = today()
  const [month, setMonth] = useState({ y: Number(t0.slice(0, 4)), m: Number(t0.slice(5, 7)) - 1 })
  const [open, setOpen] = useState<Trip | null>(null)
  const [day, setDay] = useState(t0)

  const cells = useMemo(() => {
    const first = new Date(month.y, month.m, 1).getDay()
    const days = new Date(month.y, month.m + 1, 0).getDate()
    return [...Array<string | null>(first).fill(null), ...Array.from({ length: days }, (_, i) => iso(month.y, month.m, i + 1))]
  }, [month])
  const people = useMemo(() => [...new Map(trips.map((t) => [t.member_id, t.member_name ?? "Former helper"])).entries()], [trips])
  const dotFor = (id: string) => (owner && people.length > 1 ? DOTS[people.findIndex(([x]) => x === id) % DOTS.length] : null)
  const byDay = useMemo(() => {
    const m = new Map<string, Trip[]>()
    for (const t of trips) m.set(t.trip_date, [...(m.get(t.trip_date) ?? []), t])
    return m
  }, [trips])
  const prefix = iso(month.y, month.m, 1).slice(0, 7)
  const inMonth = trips.filter((t) => t.trip_date.startsWith(prefix))
  const payable = inMonth.filter((t) => !t.owner_trip)
  const label = new Date(month.y, month.m, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" })
  const step = (n: number) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() } })
  const round = (n: number) => Math.round(n * 10) / 10
  const dayTrips = byDay.get(day) ?? []

  return (
    <>
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-secondary/60 px-3 py-3 sm:px-5">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft /></Button>
            <h2 className="min-w-40 text-center text-lg font-bold text-primary">{label}</h2>
            <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => step(1)}><ChevronRight /></Button>
            <Button variant="outline" size="sm" className="ml-1 h-8" onClick={() => { setMonth({ y: Number(t0.slice(0, 4)), m: Number(t0.slice(5, 7)) - 1 }); setDay(t0) }}>Today</Button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span><b className="text-foreground">{inMonth.length}</b> {inMonth.length === 1 ? "trip" : "trips"}</span>
            <span className="flex items-center gap-1"><Clock className="size-3" /><b className="text-foreground">{round(inMonth.reduce((s, t) => s + t.hours, 0))}</b> h</span>
            <span className="flex items-center gap-1"><Route className="size-3" /><b className="text-foreground">{round(inMonth.reduce((s, t) => s + t.miles, 0))}</b> mi</span>
            <span><b className="text-foreground">{money(payable.reduce((s, t) => s + t.owed, 0))}</b> {owner ? "restocker pay" : "earned"}</span>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b bg-muted text-center text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <CardContent className="grid grid-cols-7 p-0">
          {cells.map((d, i) => {
            const list = d ? byDay.get(d) ?? [] : []
            return (
              <div key={i} onClick={() => d && setDay(d)}
                className={cn("min-h-16 border-b border-r p-1 sm:min-h-28 sm:p-1.5", !d && "bg-muted/40", d && "max-sm:cursor-pointer", d && d === day && "max-sm:bg-secondary/70")}>
                {d && <>
                  <span className={cn("mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold", d === t0 ? "bg-brand-pink text-[#121212]" : "text-muted-foreground")}>{Number(d.slice(8))}</span>
                  {/* Chips on bigger screens; dots on phones, where tapping the day lists its trips below. */}
                  <div className="hidden space-y-1 sm:block">{list.map((t) => <Chip key={t.id} t={t} names={names} dot={dotFor(t.member_id)} onOpen={() => setOpen(t)} />)}</div>
                  <div className="flex flex-wrap gap-1 sm:hidden">{list.map((t) => <span key={t.id} className={cn("size-2 rounded-full", t.kind === "nicotine_tobacco" ? "bg-[#f472b6]" : t.kind === "shopping" ? "bg-sky-400" : "bg-[#fad458]")} />)}</div>
                </>}
              </div>
            )
          })}
        </CardContent>
      </Card>

      <div className="mt-4 space-y-2 sm:hidden">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">{longDate(day)}</p>
        {dayTrips.length === 0 && <p className="text-sm text-muted-foreground">No trips this day.</p>}
        {dayTrips.map((t) => (
          <button key={t.id} type="button" onClick={() => setOpen(t)} className="flex w-full items-center justify-between rounded-xl border bg-card px-4 py-3 text-left text-sm normal-case tracking-normal">
            <span><b>{names(t)}</b><br /><span className="text-xs text-muted-foreground">{owner && t.member_name ? `${t.member_name} · ` : ""}{t.hours} h · {t.miles} mi</span></span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-secondary" /> {KIND_LABEL.mini_market}</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-pink-100" /> {KIND_LABEL.nicotine_tobacco}</span>
        {trips.some((t) => t.kind === "shopping") && <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-sky-500/30" /> {KIND_LABEL.shopping}</span>}
        {owner && people.length > 1 && people.map(([id, name]) => <span key={id} className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", dotFor(id))} /> {name}</span>)}
        <span>Tap a trip for details.</span>
      </div>

      <TripSheet t={open} names={names} owner={owner} onClose={() => setOpen(null)} />
    </>
  )
}
