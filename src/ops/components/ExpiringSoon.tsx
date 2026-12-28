import { CalendarClock, CircleCheck } from "lucide-react"
import { listExpiring, useData, type StockItem } from "@/ops/lib/api"
import { EXPIRY_WINDOW_DAYS, addDays, daysBetween, shortDate, today } from "@/ops/lib/format"
import { cn } from "@/lib/utils"
import { Badge } from "@/ops/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"

const stockWhere = (e: StockItem, venue: (id: string | null) => string) =>
  `${e.location === "machine" ? venue(e.machine_id) || "Machine" : "Storage unit"} · ${e.qty} ${e.location === "machine" ? "left" : "units"}`

export function ExpiryBadge({ days }: { days: number }) {
  return (
    <Badge className={cn(days <= 7 ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground")}>
      {days < 0 ? "expired" : days === 0 ? "today" : `${days} days`}
    </Badge>
  )
}

/** Everyone on the team sees this on Pack: stock to grab first or pull. */
export function ExpiringSoon({ venue, className }: { venue: (id: string | null) => string; className?: string }) {
  const t = today()
  const items = useData(() => listExpiring(addDays(t, EXPIRY_WINDOW_DAYS)))
  return (
    <Card className={cn("gap-3", className)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><CalendarClock className="size-4 text-warning" /> Expiring soon</CardTitle>
        <CardDescription>Next {EXPIRY_WINDOW_DAYS} days. Grab these first or pull them.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-x-6 divide-y sm:grid-cols-2 sm:divide-y-0">
        {items.loading && !items.data && [0, 1].map((i) => <Skeleton key={i} className="shimmer my-2 h-9" />)}
        {items.error && <p className="text-sm text-muted-foreground">Couldn't load expiring items.</p>}
        {items.data?.length === 0 && <p className="flex items-center gap-2 py-1 text-sm text-muted-foreground"><CircleCheck className="size-4 text-success" /> Nothing logged expires in the next {EXPIRY_WINDOW_DAYS} days.</p>}
        {items.data?.map((e) => (
          <div key={e.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0"><p className="truncate text-sm font-medium">{e.product?.name ?? "Item"}</p><p className="text-xs text-muted-foreground">{stockWhere(e, venue)}{e.expiry_is_estimate ? " · estimated date" : ""}</p></div>
            <div className="flex items-center gap-2 whitespace-nowrap text-sm">{shortDate(e.expires_on!)}<ExpiryBadge days={daysBetween(t, e.expires_on!)} /></div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
