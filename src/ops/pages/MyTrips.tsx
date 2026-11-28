import { useState } from "react"
import { Link } from "react-router-dom"
import { Plus, ChevronRight, Camera, PencilLine, StickyNote } from "lucide-react"
import { LoadError, PageTitle } from "@/ops/Layout"
import { listMachines, listTrips, shortName, useData, type Trip } from "@/ops/lib/api"
import { longDate, money, plural, shortDate, today, tsDay } from "@/ops/lib/format"
import { useRole } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Skeleton } from "@/ops/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/ops/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ops/ui/table"

export function PaidBadge({ paid }: { paid: string | null }) {
  return paid
    ? <Badge className="bg-success/10 text-success hover:bg-success/10">Paid {shortDate(tsDay(paid))}</Badge>
    : <Badge className="bg-warning/10 text-warning hover:bg-warning/10">Unpaid</Badge>
}

export default function MyTrips() {
  const owner = useRole() === "owner"
  const trips = useData(listTrips)
  const machines = useData(listMachines)
  const [filter, setFilter] = useState("all")
  const all = trips.data ?? []
  const shown = all.filter((t) => filter === "all" || (filter === "paid" ? t.paid_at : !t.paid_at))
  const names = (t: Trip) => t.machine_ids.map((id) => shortName(machines.data?.find((m) => m.id === id)?.name ?? "")).filter(Boolean).join(", ") || "—"

  const unpaid = all.filter((t) => !t.paid_at)
  const year = today().slice(0, 4)
  const paidThisYear = all.filter((t) => t.paid_at && tsDay(t.paid_at).startsWith(year))
  const payDays = [...new Set(paidThisYear.map((t) => tsDay(t.paid_at!)))].sort()
  const sum = (xs: Trip[]) => xs.reduce((s, t) => s + t.owed, 0)
  const loading = trips.loading && !trips.data

  return (
    <>
      <PageTitle title={owner ? "All trips" : "My trips"} />
      {trips.error && <div className="mb-4"><LoadError message={trips.error} retry={trips.reload} /></div>}

      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        <section className="starburst relative flex min-h-48 flex-col justify-center gap-2 overflow-hidden rounded-2xl p-7 text-white shadow-xl shadow-primary/20 md:min-h-56 md:p-9">
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-white/85">{owner ? "Paid out" : "Paid to you"}</span>
          {loading ? <Skeleton className="h-12 w-40 bg-white/20" /> : <span className="font-heading text-5xl font-bold leading-none md:text-6xl">{money(sum(paidThisYear))}</span>}
          <span className="text-sm text-white/85">This year · {plural(payDays.length, "payment")}{payDays.length ? ` · last on ${shortDate(payDays[payDays.length - 1])}` : ""}</span>
        </section>
        <Card className="justify-center gap-1 rounded-2xl px-6 py-5 md:min-h-56 md:px-9">
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{owner ? "Owed" : "Owed to you"}</span>
          {loading ? <Skeleton className="shimmer h-10 w-36" /> : <span className="font-heading text-3xl font-bold leading-none text-primary md:text-6xl">{money(sum(unpaid))}</span>}
          <span className="text-sm text-muted-foreground">{plural(unpaid.length, "unpaid trip")}</span>
        </Card>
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
          </TabsList>
        </Tabs>
      </div>

      {loading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="shimmer h-20 rounded-xl" />)}</div>}
      {!loading && !shown.length && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No trips here yet.</p>}

      {/* Phone: cards */}
      <div className="space-y-3 md:hidden">
        {shown.map((t) => (
          <Link key={t.id} to={p(`/trips/${t.id}`)} className="block">
            <Card className="gap-2 px-4 py-4 transition-shadow hover:shadow-md">
              <div className="flex items-center justify-between"><span className="font-semibold">{longDate(t.trip_date)}</span><span className="font-heading font-bold">{money(t.owed)}</span></div>
              <span className="text-sm text-muted-foreground">{owner && t.member_name ? `${t.member_name} · ` : ""}{names(t)} · {t.hours} h · {t.miles} mi</span>
              {t.notes && <p className="flex gap-2 rounded-lg bg-muted px-3 py-2 text-sm"><StickyNote className="mt-0.5 size-3.5 shrink-0 text-primary" />{t.notes}</p>}
              <div className="flex items-center gap-2"><PaidBadge paid={t.paid_at} />{t.edited && <Badge variant="outline" className="gap-1"><PencilLine className="size-3" />Edited</Badge>}<ChevronRight className="ml-auto size-4 text-muted-foreground" /></div>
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
                {shown.map((t) => (
                  <TableRow key={t.id} className="h-14">
                    <TableCell className="px-5 font-semibold"><Link to={p(`/trips/${t.id}`)} className="text-primary underline decoration-2 underline-offset-[3px] hover:decoration-brand-pink">{longDate(t.trip_date)}</Link></TableCell>
                    {owner && <TableCell className="px-5">{t.member_name ?? "—"}</TableCell>}
                    <TableCell className="px-5">{names(t)}</TableCell>
                    <TableCell className="px-5">{t.hours}</TableCell>
                    <TableCell className="px-5">{t.miles}{t.edited && <Badge variant="outline" className="ml-2 gap-1"><PencilLine className="size-3" />Edited</Badge>}</TableCell>
                    <TableCell className="px-5"><span className="inline-flex items-center gap-1 text-muted-foreground"><Camera className="size-3.5" />{t.photo_count}</span></TableCell>
                    <TableCell className="max-w-72 whitespace-normal px-5 text-sm text-muted-foreground">{t.notes ?? "—"}</TableCell>
                    <TableCell className="px-5 font-heading font-bold">{money(t.owed)}</TableCell>
                    <TableCell className="px-5"><PaidBadge paid={t.paid_at} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{owner ? "Every trip from every helper." : "You can see only your own trips."}</p>
    </>
  )
}
