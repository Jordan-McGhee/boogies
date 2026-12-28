import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Users, Plus, ShoppingCart, ChevronRight, Camera, PencilLine, StickyNote, Archive, CalendarDays, List } from "lucide-react"
import { TripsCalendar } from "@/ops/components/TripsCalendar"
import { ToggleGroup, ToggleGroupItem } from "@/ops/ui/toggle-group"
import { VerticalSwitch } from "@/ops/components/VerticalSwitch"
import { VerticalIcon, verticalOf } from "@/ops/lib/verticals"
import { selectCls } from "@/ops/lib/moneyUi"
import { cn } from "@/lib/utils"
import { LoadError, PageTitle } from "@/ops/Layout"
import { KIND_CLS, KIND_LABEL, listMachines, listMembers, listTrips, shortName, useData, type Trip, type TripKind } from "@/ops/lib/api"
import { longDate, money, plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { useMember } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Skeleton } from "@/ops/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/ops/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"
import { HoverNote, Pager } from "@/ops/components/Paged"
import { usePaged } from "@/ops/lib/paged"

export function PaidBadge({ paid, ownerTrip }: { paid: string | null; ownerTrip?: boolean }) {
  if (ownerTrip && !paid) return <Badge variant="outline" className="text-muted-foreground">Owner trip · not paid out</Badge>
  return paid
    ? <Badge className="bg-success/10 text-success hover:bg-success/10">Paid {shortDate(tsDay(paid))}</Badge>
    : <Badge className="bg-warning/10 text-warning hover:bg-warning/10">Unpaid</Badge>
}

/** "Costco, Regal" from a shopping run's "Costco $412.33 · Regal $98.10" note. */
const shopStores = (t: Trip) => (t.notes ?? "").split(" · ").map((x) => x.replace(/\s+-?\$[\d,.]+$/, "").trim()).filter(Boolean).join(", ") || "Shopping run"

export function KindBadge({ kind }: { kind: TripKind }) {
  const Icon = kind === "shopping" ? ShoppingCart : kind === "nicotine_tobacco" ? VerticalIcon.nicotine : VerticalIcon.mini
  return <Badge className={cn(KIND_CLS[kind], "hover:opacity-90")}><Icon />{KIND_LABEL[kind]}</Badge>
}

function ArchivedBadge() {
  return <Badge variant="outline" className="gap-1 text-muted-foreground"><Archive className="size-3" />Archived</Badge>
}

export default function MyTrips() {
  const me = useMember()
  const owner = me.role === "owner"
  const trips = useData(listTrips)
  const machines = useData(() => listMachines("all"))
  const members = useData(() => (owner ? listMembers() : Promise.resolve([])), [owner])
  const [filter, setFilter] = useState("all")
  // ?view=calendar keeps the calendar open across reloads and the back button.
  const [params, setParams] = useSearchParams()
  const view = params.get("view") === "calendar" ? "calendar" : "list"
  const setView = (v: string) => setParams(v === "calendar" ? { view: "calendar" } : {}, { replace: true })
  const [person, setPerson] = useState("everyone")
  const [kind, setKind] = useState<"all" | TripKind>("all")
  const mine = (trips.data ?? []).filter((t) => (owner || t.member_id === me.id) && (person === "everyone" || t.member_id === person) && (kind === "all" || t.kind === kind))
  // Archived trips only show under their own tab and never count toward totals.
  const all = mine.filter((t) => !t.archived_at)
  const archived = owner ? mine.filter((t) => t.archived_at) : []
  const shown = filter === "archived" ? archived : all.filter((t) => filter === "all" || (filter === "paid" ? t.paid_at : !t.paid_at && !t.owner_trip))
  const paged = usePaged(shown, 50, `${filter}|${person}|${kind}`)
  // Everyone on the team who could have trips, plus anyone with a trip who's since left.
  const people = [...new Map([
    ...(members.data ?? []).map((m) => [m.id, m.display_name] as const),
    ...(trips.data ?? []).map((t) => [t.member_id, t.member_name ?? "Former helper"] as const),
  ]).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const personName = people.find(([id]) => id === person)?.[1]
  const names = (t: Trip) => t.kind === "shopping" ? shopStores(t) : t.machine_ids.map((id) => shortName(machines.data?.find((m) => m.id === id)?.name ?? "")).filter(Boolean).join(", ") || "—"

  // Trips the owner logs are counted for tracking but never owed.
  const unpaid = all.filter((t) => !t.paid_at && !t.owner_trip)
  const month = today().slice(0, 7)
  const thisMonth = all.filter((t) => t.trip_date.startsWith(month))
  const thisYear = all.filter((t) => t.trip_date.startsWith(today().slice(0, 4)))
  const miles = (xs: Trip[]) => xs.reduce((s, t) => s + t.miles, 0)
  const kindWord = kind === "nicotine_tobacco" ? "Bar" : kind === "mini_market" ? "Mini market" : "All"
  const year = today().slice(0, 4)
  const paidThisYear = all.filter((t) => t.paid_at && tsDay(t.paid_at).startsWith(year))
  const payDays = [...new Set(paidThisYear.map((t) => tsDay(t.paid_at!)))].sort()
  const sum = (xs: Trip[]) => xs.reduce((s, t) => s + t.owed, 0)
  const loading = trips.loading && !trips.data

  return (
    <>
      <PageTitle title={owner ? (personName ? `${personName}'s trips` : "All trips") : "My trips"}>
        <ToggleGroup type="single" variant="outline" value={view} onValueChange={(v) => v && setView(v)} aria-label="View">
          {([["list", List, "List"], ["calendar", CalendarDays, "Calendar"]] as const).map(([v, Icon, label]) => (
            <ToggleGroupItem key={v} value={v} className="px-3 text-xs font-bold data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"><Icon /> {label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PageTitle>
      {/* One filter row: who (dropdown) and which line (segmented, same icons as everywhere else). */}
      <div className="-mt-2 mb-5 flex flex-wrap items-center gap-3">
        {owner && people.length > 1 && (
          <label className="flex items-center gap-2">
            <span className="sr-only">Show trips for</span>
            <Users className="size-4 text-primary" aria-hidden="true" />
            <select className={cn(selectCls, "h-10 min-w-40 bg-card font-heading text-[14px] font-bold uppercase tracking-wider text-primary")} value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="everyone">Everyone</option>
              {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        <VerticalSwitch all value={kind === "all" ? "all" : verticalOf(kind)} onChange={(v) => setKind(v === "all" ? "all" : v === "nicotine" ? "nicotine_tobacco" : "mini_market")} />
      </div>
      {trips.error && <div className="mb-4"><LoadError message={trips.error} retry={trips.reload} /></div>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        <section className="starburst relative flex min-h-48 flex-col justify-center gap-2 overflow-hidden rounded-2xl p-7 text-foreground shadow-xl shadow-black/40 md:min-h-56 md:p-9">
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{owner ? (personName ? `Paid to ${personName}` : "Paid out") : "Paid to you"}</span>
          {loading ? <Skeleton className="h-12 w-40 bg-white/10" /> : <span className="text-gold font-heading text-5xl font-extrabold leading-none md:text-6xl">{money(sum(paidThisYear))}</span>}
          <span className="text-sm text-muted-foreground">This year · {plural(payDays.length, "payment")}{payDays.length ? ` · last on ${shortDate(payDays[payDays.length - 1])}` : ""}</span>
        </section>
        <Card className="justify-center gap-1 rounded-2xl px-6 py-5 md:min-h-56 md:px-9">
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{owner ? (personName ? `Owed to ${personName}` : "Owed") : "Owed to you"}</span>
          {loading ? <Skeleton className="shimmer h-10 w-36" /> : <span className="font-heading text-3xl font-bold leading-none text-primary md:text-6xl">{money(sum(unpaid))}</span>}
          <span className="text-sm text-muted-foreground">{plural(unpaid.length, "unpaid trip")}{owner && all.some((t) => t.owner_trip) ? ` · ${money(sum(all.filter((t) => t.owner_trip && t.trip_date.startsWith(today().slice(0, 4)))))} tracked on your own trips this year` : ""}</span>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 md:mt-6">
        {([[`${kindWord} runs`, String(thisMonth.length), "This month"], [`${kindWord} miles`, String(Math.round(miles(thisMonth) * 10) / 10), `This month · ${money(miles(thisMonth) * 0.7)} at $0.70`], [`${kindWord} miles`, String(Math.round(miles(thisYear) * 10) / 10), "This year"]] as const).map(([k, v, sub], i) => (
          <div key={i} className="rounded-xl bg-muted px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">{k}</p>
            {loading ? <Skeleton className="shimmer mt-1 h-6 w-12" /> : <p className="font-heading text-xl font-bold tabular-nums">{v}</p>}
            <p className="text-[11px] text-muted-foreground">{sub}</p>
          </div>
        ))}
      </div>

      <Button asChild size="lg" className="mt-4 h-14 w-full text-base md:mt-6">
        <Link to={p("/log")}><Plus /> Log a restock</Link>
      </Button>

      <div className="mb-4 mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Trips</h2>
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList>
            <TabsTrigger value="all" className="text-[11px] font-bold">All</TabsTrigger>
            <TabsTrigger value="unpaid" className="text-[11px] font-bold">Unpaid</TabsTrigger>
            <TabsTrigger value="paid" className="text-[11px] font-bold">{owner ? "Paid" : "Paid to you"}</TabsTrigger>
            {owner && <TabsTrigger value="archived" className="text-[11px] font-bold">Archived{archived.length ? ` (${archived.length})` : ""}</TabsTrigger>}
          </TabsList>
        </Tabs>
      </div>

      {view === "calendar" && (loading ? <Skeleton className="shimmer h-96 rounded-xl" /> : <TripsCalendar trips={shown} names={names} owner={owner} />)}
      {view === "list" && <>
      {loading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-20 rounded-xl" />)}</div>}
      {!loading && !shown.length && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{filter === "archived" ? "No archived trips. Archive a trip from its page to hide it from the list and totals." : "No trips here yet."}</p>}

      {/* Phone: cards */}
      <div className="space-y-3 md:hidden">
        {paged.rows.map((t) => (
          <Link key={t.id} to={p(`/trips/${t.id}`)} className="block">
            <Card className="gap-2 px-4 py-4 transition-shadow hover:shadow-md">
              <div className="flex items-center justify-between"><span className="font-semibold">{longDate(t.trip_date)}</span><span className="font-heading font-bold">{money(t.owed)}</span></div>
              <span className="text-sm text-muted-foreground">{owner && t.member_name ? `${t.member_name} · ` : ""}{names(t)} · {t.hours} h · {t.miles} mi</span>
              {t.notes && <p className="flex gap-2 rounded-lg bg-muted px-3 py-2 text-sm"><StickyNote className="mt-0.5 size-3.5 shrink-0 text-primary" />{t.notes}</p>}
              <div className="flex flex-wrap items-center gap-2"><KindBadge kind={t.kind} /><PaidBadge paid={t.paid_at} ownerTrip={t.owner_trip} />{t.archived_at && <ArchivedBadge />}{t.edited && <Badge variant="outline" className="gap-1"><PencilLine className="size-3" />Edited</Badge>}<ChevronRight className="ml-auto size-4 text-muted-foreground" /></div>
            </Card>
          </Link>
        ))}
      </div>

      {/* Desktop: table */}
      {shown.length > 0 && (
        <Card className="hidden py-0 md:block">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow className="text-xs uppercase tracking-wider">
                  {["Date", ...(owner ? ["Who"] : []), "Machines", "Hours", "Miles", "Photos", "Notes", "Owed", "Status"].map((h) => <TableHead key={h} className="h-12 px-5 font-bold text-primary">{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.rows.map((t) => (
                  <TableRow key={t.id} className="h-14">
                    <TableCell className="px-5 font-semibold"><Link to={p(`/trips/${t.id}`)} className="text-primary underline decoration-2 underline-offset-[3px] hover:decoration-brand-pink">{longDate(t.trip_date)}</Link></TableCell>
                    {owner && <TableCell className="px-5">{t.member_name ?? "—"}</TableCell>}
                    <TableCell className="px-5">{names(t)}</TableCell>
                    <TableCell className="px-5">{t.hours}</TableCell>
                    <TableCell className="px-5">{t.miles}{t.edited && <Badge variant="outline" className="ml-2 gap-1"><PencilLine className="size-3" />Edited</Badge>}</TableCell>
                    <TableCell className="px-5"><span className="inline-flex items-center gap-1 text-muted-foreground"><Camera className="size-3.5" />{t.photo_count}</span></TableCell>
                    <TableCell className="px-5 text-sm text-muted-foreground">{t.notes ? <HoverNote icon={StickyNote} label="Trip note"><p className="whitespace-pre-line">{t.notes}</p></HoverNote> : "—"}</TableCell>
                    <TableCell className="px-5 font-heading font-bold">{money(t.owed)}</TableCell>
                    <TableCell className="px-5"><div className="flex flex-wrap gap-1.5"><KindBadge kind={t.kind} /><PaidBadge paid={t.paid_at} ownerTrip={t.owner_trip} />{t.archived_at && <ArchivedBadge />}</div></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      </>}
      {view === "list" && <Pager {...paged} />}
      <p className="mt-3 text-xs text-muted-foreground">{owner ? (personName ? `Only ${personName}'s trips. Pick Everyone to see all.` : "Every trip from every helper.") : "You can see only your own trips."}</p>
    </>
  )
}
