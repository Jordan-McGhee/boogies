import { useState } from "react"
import { Link } from "react-router-dom"
import { FileClock, PencilLine, Plus, CircleCheck, X } from "lucide-react"
import { toast } from "sonner"
import { LoadError, PageTitle } from "@/ops/Layout"
import { notifs, useNotifs } from "@/ops/lib/notifs"
import { listExpiring, listMachines, listOtherDrafts, listTrips, markPaid, useData, type TripDraft } from "@/ops/lib/api"
import { EXPIRY_WINDOW_DAYS, addDays, daysBetween, longDate, money, shortDate, today, todayLong, tsDay, when } from "@/ops/lib/format"
import { appPath, dbLink, p } from "@/ops/lib/paths"
import { TextLink } from "@/ops/components/TextLink"
import { useMember } from "@/ops/lib/auth"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription, AlertTitle } from "@/ops/ui/alert"
import { Button } from "@/ops/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardAction } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Checkbox } from "@/ops/ui/checkbox"
import { Separator } from "@/ops/ui/separator"
import { Skeleton } from "@/ops/ui/skeleton"
import { Spinner } from "@/ops/ui/spinner"
import HomeDashboard from "@/ops/pages/home/HomeDashboard"

export default function OwnerHome() {
  const t = today()
  const trips = useData(listTrips)
  const expiring = useData(() => listExpiring(addDays(t, EXPIRY_WINDOW_DAYS)))
  const machines = useData(() => listMachines("all"))
  const me = useMember()
  const drafts = useData(() => listOtherDrafts(me.id), [me.id])
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const editNote = useNotifs().find((n) => n.kind === "edit" && !n.read_at)

  const all = (trips.data ?? []).filter((x) => !x.archived_at)
  const unpaid = all.filter((x) => !x.paid_at && !x.owner_trip)
  const total = unpaid.reduce((s, x) => s + x.owed, 0)
  const recentPaid = all.filter((x) => x.paid_at).sort((a, b) => b.paid_at!.localeCompare(a.paid_at!)).slice(0, 3)
  const where = (s: { location: string; machine_id: string | null; qty: number }) =>
    `${s.location === "machine" ? machines.data?.find((m) => m.id === s.machine_id)?.name ?? "Machine" : "Storage unit"} · ${s.qty} ${s.qty === 1 ? "unit" : "units"}`

  const pay = async () => {
    setBusy(true)
    try {
      await markPaid(sel, true)
      const ids = sel
      setSel([]); trips.reload()
      toast.success(`Marked ${ids.length} paid`, {
        description: <>They'll see it under Paid to you on their Trips page.</>,
        action: { label: "Undo", onClick: async () => { await markPaid(ids, false); trips.reload() } },
      })
    } catch (e) {
      toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) })
    } finally { setBusy(false) }
  }

  const expiringCard = (
        <Card>
          <CardHeader>
            <CardTitle>Expiring soon</CardTitle>
            <CardDescription>Next {EXPIRY_WINDOW_DAYS} days</CardDescription>
            <CardAction><Button asChild size="sm"><Link to={p("/stock/log")}><Plus /> Log new stock</Link></Button></CardAction>
          </CardHeader>
          <CardContent className="divide-y">
            {expiring.error && <LoadError message={expiring.error} retry={expiring.reload} />}
            {expiring.loading && !expiring.data && [0, 1, 2].map((i) => <div key={i} className="py-3"><Skeleton className="shimmer h-10" /></div>)}
            {expiring.data?.length === 0 && <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><CircleCheck className="size-4 text-success" /> Nothing logged expires in the next {EXPIRY_WINDOW_DAYS} days.</p>}
            {expiring.data?.map((e) => {
              const d = daysBetween(t, e.expires_on!)
              return (
                <div key={e.id} className="flex items-center justify-between gap-3 py-3">
                  <div><p className="text-sm font-medium">{e.product?.name ?? "Item"}</p><p className="text-xs text-muted-foreground">{where(e)}{e.expiry_is_estimate ? " · estimated date" : ""}</p></div>
                  <div className="flex items-center gap-2 whitespace-nowrap text-sm">
                    {shortDate(e.expires_on!)}
                    <Badge className={cn(d <= 7 ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground")}>{d < 0 ? "expired" : d === 0 ? "today" : `${d} days`}</Badge>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
  )
  const owedCard = (
        <Card>
          <CardHeader>
            <CardTitle>Owed</CardTitle>
            <CardDescription>Check trips, then mark paid</CardDescription>
            <CardAction>{trips.loading && !trips.data ? <Skeleton className="shimmer h-8 w-24" /> : <span className="font-heading text-2xl font-bold text-primary">{money(total)}</span>}</CardAction>
          </CardHeader>
          <CardContent className="space-y-1">
            {trips.error && <LoadError message={trips.error} retry={trips.reload} />}
            {trips.loading && !trips.data && [0, 1, 2].map((i) => <Skeleton key={i} className="shimmer my-2 h-12" />)}
            {trips.data && unpaid.length === 0 && <p className="flex items-center gap-2 py-4 text-sm text-success"><CircleCheck className="size-4" /> All caught up.</p>}
            {unpaid.length > 1 && (
              <label className="flex cursor-pointer items-center gap-3 px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Checkbox checked={sel.length === unpaid.length ? true : sel.length ? "indeterminate" : false}
                  onCheckedChange={(c) => setSel(c ? unpaid.map((x) => x.id) : [])} /> Select all
              </label>
            )}
            {unpaid.map((x) => (
              <label key={x.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-3 hover:bg-muted/60">
                <Checkbox className="size-5" checked={sel.includes(x.id)} onCheckedChange={(c) => setSel(c ? [...sel, x.id] : sel.filter((y) => y !== x.id))} />
                <div className="flex-1">
                  <p className="text-sm font-semibold">{x.member_name ?? "Restocker"} · <TextLink to={`/trips/${x.id}`} onClick={(e) => e.stopPropagation()}>{longDate(x.trip_date)}</TextLink></p>
                  <p className="text-xs text-muted-foreground">{x.hours} h ({money(x.hours * 20)}) + {x.miles} mi ({money(x.miles * 0.7)}){x.edited ? " · edited" : ""}</p>
                </div>
                <span className="font-heading font-bold">{money(x.owed)}</span>
              </label>
            ))}
            {unpaid.length > 0 && (
              <Button className="mt-3 w-full" disabled={!sel.length || busy} onClick={pay}>
                {busy ? <><Spinner /> Saving…</> : `Mark ${sel.length || ""} paid${sel.length ? ` · ${money(unpaid.filter((x) => sel.includes(x.id)).reduce((s, x) => s + x.owed, 0))}` : ""}`}
              </Button>
            )}
            {recentPaid.length > 0 && <Separator className="my-4" />}
            {recentPaid.map((x) => (
              <div key={x.id} className="flex justify-between gap-3 py-1 text-sm">
                <span className="text-muted-foreground">Paid · {x.member_name ?? "Restocker"} · <TextLink to={`/trips/${x.id}`}>{shortDate(x.trip_date)}</TextLink></span>
                <span className="whitespace-nowrap font-semibold text-success">{money(x.owed)} · {shortDate(tsDay(x.paid_at!))}</span>
              </div>
            ))}
            {recentPaid.length > 0 && <p className="pt-2 text-xs"><TextLink to="/trips">See all trips</TextLink></p>}
          </CardContent>
        </Card>
  )

  return (
    <>
      <PageTitle title="Home" sub={todayLong()} />
      {editNote && (
        <Alert className="relative mb-6 border-[#5c4a1e] bg-[#1f1a10] pr-12 text-[#fefdd3]">
          <PencilLine />
          <AlertTitle className="uppercase tracking-wider">{editNote.title}</AlertTitle>
          <AlertDescription className="text-[#e8c46a]">
            <p>{editNote.body} · {when(editNote.created_at)}</p>
            <div className="mt-2 flex gap-2">
              <Button asChild size="sm" variant="outline" className="h-8 border-[#5c4a1e] bg-transparent"><Link to={dbLink(editNote.link)} onClick={() => notifs.markRead(editNote.id)}>Review</Link></Button>
              <TextLink to="/alerts" className="self-center px-2 text-[#e8c46a]">All notifications</TextLink>
            </div>
          </AlertDescription>
          <Button variant="ghost" size="icon" className="absolute right-2 top-2 size-8 text-[#e8c46a] hover:bg-[#2a2418]" aria-label="Clear this notice"
            onClick={() => {
              notifs.dismiss(editNote.id)
              toast("Cleared", { description: <>Still in the <TextLink to={appPath(editNote.link)}>trip edit history</TextLink>.</>, action: { label: "Undo", onClick: () => notifs.restore(editNote) } })
            }}><X className="size-4" /></Button>
        </Alert>
      )}

      {!!drafts.data?.length && <InProgress drafts={drafts.data} venue={(id) => machines.data?.find((m) => m.id === id)?.name ?? ""} />}

      <HomeDashboard machines={machines.data ?? []} right={<>{owedCard}{expiringCard}</>} />
    </>
  )
}

/** Drafts the team hasn't submitted yet. View only: they count for nothing until submitted. */
function InProgress({ drafts, venue }: { drafts: TripDraft[]; venue: (id: string) => string }) {
  return (
    <Card className="mb-6 gap-3 border-dashed border-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><FileClock className="size-4 text-primary" /> In progress</CardTitle>
        <CardDescription>Drafts your team hasn't submitted yet. View only, not counted in owed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {drafts.map((d) => {
          const p = d.payload as { machines?: string[]; hours?: string; miles?: string; machineNotes?: Record<string, string> }
          const names = (p.machines ?? []).map(venue).filter(Boolean).join(", ") || "No machines yet"
          const notes = Object.values(p.machineNotes ?? {}).filter((n) => n?.trim()).length
          const bits = [`Started ${longDate(tsDay(d.created_at))}`, `last saved ${when(d.updated_at)}`, p.hours && `${p.hours} h`, p.miles && `${p.miles} mi`,
            d.photo_paths.length && `${d.photo_paths.length} photo${d.photo_paths.length === 1 ? "" : "s"}`, notes && `${notes} machine note${notes === 1 ? "" : "s"}`].filter(Boolean).join(" · ")
          return (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-secondary/60 px-4 py-3 text-sm">
              <div><p className="font-semibold">{d.member_name ?? "Restocker"} · {names}</p><p className="text-xs text-muted-foreground">{bits}</p></div>
              <Badge variant="outline" className="border-primary/30 text-primary">Draft</Badge>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
