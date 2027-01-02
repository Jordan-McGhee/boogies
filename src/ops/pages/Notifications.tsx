import { useState } from "react"
import { Link } from "react-router-dom"
import { Bell, BellOff, BellRing, PencilLine, Route, PackageX, CalendarClock, X, CheckCheck, RotateCcw, MessageSquare, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { PhoneAlerts } from "@/ops/components/PhoneAlerts"
import { PageActions } from "@/ops/components/PageMenu"
import { LoadError, PageTitle } from "@/ops/Layout"
import { Pager } from "@/ops/components/Paged"
import { usePaged } from "@/ops/lib/paged"
import { listCleared, notifs, useNotifs, useNotifsLoaded, type Notif } from "@/ops/lib/notifs"
import { dbLink, p } from "@/ops/lib/paths"
import { shortDate, tsDay, when } from "@/ops/lib/format"
import { useData } from "@/ops/lib/api"
import { useRole } from "@/ops/lib/auth"
import { loadStock, stockSummary } from "@/ops/lib/stock"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardContent } from "@/ops/ui/card"
import { Badge } from "@/ops/ui/badge"
import { Skeleton } from "@/ops/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/ops/ui/tabs"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger, SheetFooter, SheetClose } from "@/ops/ui/sheet"

const ICON = { edit: PencilLine, trip: Route, low: PackageX, expiry: CalendarClock, request: MessageSquare, notice: TriangleAlert, reminder: BellRing }
const TINT = { edit: "bg-[#2a2418] text-[#fad458]", trip: "bg-secondary text-primary", low: "bg-rose-500/15 text-rose-300", expiry: "bg-orange-500/15 text-orange-300", request: "bg-sky-500/15 text-sky-300", notice: "bg-pink-500/15 text-pink-300", reminder: "bg-secondary text-primary" }

function clearWithUndo(n: Notif) {
  notifs.dismiss(n.id)
  toast("Cleared", { description: "It's still under Past.", action: { label: "Undo", onClick: () => notifs.restore(n) } })
}

export function NotifRow({ n, onOpen, onPutBack }: { n: Notif; onOpen?: () => void; onPutBack?: () => void }) {
  const Icon = ICON[n.kind] ?? Bell
  return (
    <div className={cn("group flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-muted/60", !n.read_at && !onPutBack && "bg-secondary/40")}>
      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", TINT[n.kind] ?? "bg-muted")}><Icon className="size-4" /></span>
      <Link to={dbLink(n.link)} onClick={() => { notifs.markRead(n.id); onOpen?.() }} className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold">{n.title}{!n.read_at && !onPutBack && <span className="size-2 rounded-full bg-brand-pink" aria-label="Unread" />}</p>
        {n.body && <p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{when(n.created_at)}{n.dismissed_at ? ` · cleared ${shortDate(tsDay(n.dismissed_at))}` : ""}</p>
      </Link>
      {onPutBack
        ? <Button variant="outline" size="sm" aria-label={`Put back ${n.title}`} onClick={onPutBack}><RotateCcw /> Put back</Button>
        : <Button variant="ghost" size="icon" className="size-8 shrink-0 text-muted-foreground" aria-label={`Clear ${n.title}`} onClick={() => clearWithUndo(n)}><X className="size-4" /></Button>}
    </div>
  )
}

function Empty() {
  return <div className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground"><BellOff className="size-8" /><p className="text-sm">You're all caught up.</p></div>
}

export function NotifBell({ dark }: { dark?: boolean }) {
  const list = useNotifs()
  const unread = list.filter((n) => !n.read_at).length
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notifications, ${unread} unread`} className={cn("relative", dark && "text-[#d8d1bf] hover:bg-white/5 hover:text-primary")}>
          <Bell className="size-5" />
          {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-brand-pink text-3xs font-bold text-[#121212]">{unread}</span>}
        </Button>
      </SheetTrigger>
      <SheetContent className="h-dvh w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="font-heading uppercase tracking-wider">Notifications</SheetTitle>
          <SheetDescription>{unread} unread · tap one to review, or clear it</SheetDescription>
          {/* At the top, where it can't be cut off: this is the phone's way to the alert switches. */}
          <SheetClose asChild><Button asChild variant="outline" className="mt-2 justify-start"><Link to={p("/alerts")}><BellRing /> All notifications and phone alerts</Link></Button></SheetClose>
        </SheetHeader>
        <div className="flex-1 space-y-1 overflow-y-auto p-3">
          {list.length ? list.map((n) => <NotifRow key={n.id} n={n} onOpen={() => setOpen(false)} />) : <Empty />}
        </div>
        <SheetFooter className="flex-row border-t pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <Button variant="outline" className="flex-1" disabled={!list.length} onClick={() => notifs.clearAll()}><X /> Clear all</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export default function Notifications() {
  const list = useNotifs()
  const [tab, setTab] = useState("all")
  const loaded = useNotifsLoaded()
  const shown = tab === "unread" ? list.filter((n) => !n.read_at) : list
  return (
    <>
      <PageTitle title="Notifications" sub="New trips, edits, low stock and expiring items. Cleared ones move to Past.">
        <PageActions>
          <Button variant="outline" onClick={() => notifs.markAllRead()} disabled={!list.some((n) => !n.read_at)}><CheckCheck /> Mark all read</Button>
          <Button variant="outline" onClick={() => notifs.clearAll()} disabled={!list.length}><X /> Clear all</Button>
        </PageActions>
      </PageTitle>
      <PhoneAlerts />
      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList>
          <TabsTrigger value="all" className="px-2.5">Current <Badge variant="secondary" className="ml-1">{list.length}</Badge></TabsTrigger>
          <TabsTrigger value="unread" className="px-2.5">Unread <Badge variant="secondary" className="ml-1">{list.filter((n) => !n.read_at).length}</Badge></TabsTrigger>
          <TabsTrigger value="past" className="px-2.5">Past</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "past" ? <Past /> : <>
      <StockAlerts />
      <Card className="py-2">
        <CardContent className="space-y-1 px-2">
          {shown.length ? shown.map((n) => <NotifRow key={n.id} n={n} />)
            : loaded ? <Empty /> : <NotifSkeleton />}
        </CardContent>
      </Card>
      </>}
    </>
  )
}

/** Everything that was cleared, kept for good. */
function Past() {
  const past = useData(listCleared)
  const pg = usePaged(past.data ?? [])
  if (past.error) return <LoadError message={past.error} retry={past.reload} />
  return (
    <Card className="py-2">
      <CardContent className="space-y-1 px-2">
        {past.loading && !past.data && <NotifSkeleton />}
        {past.data?.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing cleared yet.</p>}
        {pg.rows.map((n) => <NotifRow key={n.id} n={n} onPutBack={async () => { await notifs.restore({ ...n, dismissed_at: null }); await past.reload() }} />)}
        <Pager {...pg} className="px-3 pb-2" />
      </CardContent>
    </Card>
  )
}

function NotifSkeleton() {
  return <div className="space-y-3 p-3">{[0, 1, 2].map((i) => <div key={i} className="flex gap-3"><Skeleton className="shimmer size-9 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="shimmer h-4 w-1/2" /><Skeleton className="shimmer h-4 w-3/4" /></div></div>)}</div>
}

/** Stock alerts are worked out live (not stored), so they sit above the list and clear on their own. */
function StockAlerts() {
  const owner = useRole() === "owner"
  const d = useData(async () => (owner ? await loadStock().catch(() => null) : null), [owner])
  if (!d.data) return null
  const s = stockSummary(d.data)
  if (!s.buy.length && !s.dating.length) return null
  return (
    <Card className="mb-4 border-[#3d2f12] py-2">
      <CardContent className="space-y-1 px-2">
        {s.buy.length > 0 && <StockRow kind="low" title={`Buy ${s.buy.length} item${s.buy.length === 1 ? "" : "s"} before the next run`} body={s.buy.slice(0, 5).map((r) => `${r.name} (short ${r.short})`).join(", ")} />}
        {s.dating.length > 0 && <StockRow kind="expiry" title={`${s.dating.length} batch${s.dating.length === 1 ? "" : "es"} dating out`} body={s.dating.slice(0, 4).map((x) => `${x.name} ${shortDate(x.expires_on)}`).join(" · ")} />}
      </CardContent>
    </Card>
  )
}

function StockRow({ kind, title, body }: { kind: "low" | "expiry"; title: string; body: string }) {
  const Icon = ICON[kind]
  return (
    <Link to={p("/stock")} className="flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-muted/60">
      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", TINT[kind])}><Icon className="size-4" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span><span className="mt-0.5 block text-sm text-muted-foreground">{body}</span><span className="mt-1 block text-xs text-muted-foreground">Stock · updates live</span></span>
    </Link>
  )
}
