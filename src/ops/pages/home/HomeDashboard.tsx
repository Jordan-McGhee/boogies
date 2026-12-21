// Owner Home, top half: the one list of things that need Jordan, the money strip,
// sales pulse and machine status. Each widget hides itself if its data isn't set up yet.
import { Link } from "react-router-dom"
import { AlertTriangle, CircleCheck, Inbox, PackageX, TrendingDown, TrendingUp, WifiOff } from "lucide-react"
import { useData, type Machine } from "@/ops/lib/api"
import { addDays, shortDate, today } from "@/ops/lib/format"
import { loadMoney, moneyNeeds, usd, type MoneyData, type SalesDay } from "@/ops/lib/money"
import { aisleStatus, listVtm, vtmName, type VtmMachine } from "@/ops/lib/vtm"
import { useRequests, type ReqKind } from "@/ops/lib/requests"
import { p } from "@/ops/lib/paths"
import { TextLink } from "@/ops/components/TextLink"
import { MoneyTiles, NeedIconView } from "@/ops/pages/money/Overview"
import { cn } from "@/lib/utils"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Skeleton } from "@/ops/ui/skeleton"

type Item = { key: string; icon: React.ReactNode; title: string; sub: string; to: string; action: string; urgent?: boolean }

const KIND: Record<ReqKind, string> = { product: "product request", refund: "refund", overcharge: "overcharge", issue: "machine problem" }
const missingTable = (e: string | null) => !!e && /does not exist|42P01|schema cache/i.test(e)

function NeedsYou({ items, loading }: { items: Item[]; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs you</CardTitle>
        <CardDescription>Everything waiting on you, most urgent first. Items clear on their own.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {loading && !items.length && [0, 1, 2].map((i) => <div key={i} className="py-3"><Skeleton className="shimmer h-10" /></div>)}
        {!loading && !items.length && <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CircleCheck className="size-4 text-success" /> All caught up.</p>}
        {items.map((i) => (
          <div key={i.key} className="flex flex-wrap items-center gap-3 py-3">
            <span className="[&>svg]:size-5">{i.icon}</span>
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{i.title}</p><p className="text-xs text-muted-foreground">{i.sub}</p></div>
            <Button size="sm" variant={i.urgent ? "default" : "outline"} asChild><Link to={p(i.to)}>{i.action}</Link></Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function SalesPulse({ sales, machines }: { sales: SalesDay[]; machines: Machine[] }) {
  const t = today()
  const sum = (from: string, to: string, id?: string) => sales.filter((s) => s.day >= from && s.day <= to && (!id || s.machine_id === id)).reduce((a, s) => a + s.gross, 0)
  const todayGross = sum(t, t)
  const week = sum(addDays(t, -6), t)
  const last = sum(addDays(t, -13), addDays(t, -7))
  const change = last ? (week - last) / last : null
  const ids = [...new Set(sales.map((s) => s.machine_id))]
  const rows = ids.map((id) => {
    const m = machines.find((x) => x.id === id)
    const w = sum(addDays(t, -6), t, id), l = sum(addDays(t, -13), addDays(t, -7), id)
    const quiet = sum(addDays(t, -1), t, id) === 0
    return { id, name: m?.name ?? "Machine", w, l, quiet }
  }).sort((a, b) => b.w - a.w)
  const latest = sales.reduce<string>((a, s) => (s.updated_at > a ? s.updated_at : a), "")
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sales</CardTitle>
        <CardDescription>Last 7 days vs the 7 before, tax included{latest && ` · synced ${shortDate(latest.slice(0, 10))}`}</CardDescription>
        <CardAction><TextLink to="/money/pnl">P&amp;L</TextLink></CardAction>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          <div><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Today</p><p className="font-heading text-3xl font-extrabold text-gold">{usd(todayGross)}</p></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">This week</p>
            <p className="font-heading text-3xl font-extrabold">{usd(week)}</p>
            {change !== null && (
              <p className={cn("flex items-center gap-1 text-xs font-semibold", change >= 0 ? "text-success" : "text-warning")}>
                {change >= 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}{change >= 0 ? "+" : ""}{Math.round(change * 100)}% vs last week
              </p>
            )}
          </div>
        </div>
        <ul className="mt-4 divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="flex-1">{r.name}{r.quiet && <span className="ml-2 text-xs font-semibold text-warning">no sales since yesterday</span>}</span>
              <span className="text-xs text-muted-foreground">{usd(r.l)} →</span>
              <span className="w-20 text-right font-semibold">{usd(r.w)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function Machines({ machines, vtm }: { machines: Machine[]; vtm: VtmMachine[] }) {
  const t = today()
  const minis = machines.filter((m) => m.kind === "mini_market" && !m.soon)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Machines</CardTitle>
        <CardDescription>Last restock, and live stock for nicotine machines</CardDescription>
        <CardAction><TextLink to="/par">Par levels</TextLink></CardAction>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2">
        {minis.map((m) => {
          const ago = m.last_restock_on ? Math.round((new Date(t).getTime() - new Date(m.last_restock_on).getTime()) / 86400000) : null
          return (
            <div key={m.id} className="rounded-lg border border-border p-3">
              <p className="font-heading font-bold uppercase tracking-wide">{m.name}</p>
              <p className={cn("text-xs", ago !== null && ago > 10 ? "font-semibold text-warning" : "text-muted-foreground")}>
                {ago === null ? "No restock logged" : `Restocked ${ago === 0 ? "today" : `${ago} day${ago === 1 ? "" : "s"} ago`}`}
              </p>
            </div>
          )
        })}
        {vtm.map((m) => {
          const cur = m.aisles.reduce((s, a) => s + a.current_stock, 0), max = m.aisles.reduce((s, a) => s + a.max_stock, 0)
          const pct = max ? Math.round((cur / max) * 100) : 0
          const offline = m.status && m.status !== "online"
          return (
            <div key={m.machine_no} className="rounded-lg border border-border p-3">
              <p className="flex items-center gap-2 font-heading font-bold uppercase tracking-wide">{vtmName(m.name)}{offline && <WifiOff className="size-4 text-destructive" aria-label="Offline" />}</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true"><span className="bg-gold block h-full rounded-full" style={{ width: `${pct}%` }} /></span>
                <span className="text-xs text-muted-foreground">{pct}% stocked</span>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

export default function HomeDashboard({ machines }: { machines: Machine[] }) {
  const money = useData(async () => { try { return await loadMoney() } catch (e) { if (missingTable(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))) return null; throw e } })
  const vtm = useData(listVtm)
  const reqs = useRequests(true)
  const d: MoneyData | null = money.data ?? null

  const items: Item[] = []
  if (d) for (const n of moneyNeeds(d)) items.push({ ...n, icon: <NeedIconView kind={n.icon} /> })
  const urgentReqs = reqs.list.filter((r) => r.kind !== "product" && r.status === "new")
  if (urgentReqs.length) items.push({
    key: "reqs", icon: <Inbox className="text-destructive" />, urgent: true,
    title: `${urgentReqs.length} new ${urgentReqs.length === 1 ? "refund or problem" : "refunds or problems"}`,
    sub: urgentReqs.slice(0, 3).map((r) => `${r.machine?.venue ?? "Machine"} · ${KIND[r.kind]}`).join(", "),
    to: "/requests", action: "Open",
  })
  for (const m of vtm.data ?? []) {
    if (m.status && m.status !== "online") items.push({ key: `off-${m.machine_no}`, icon: <WifiOff className="text-destructive" />, urgent: true, title: `${vtmName(m.name)} is offline`, sub: m.last_seen ? `Last seen ${shortDate(m.last_seen.slice(0, 10))}` : "Check the machine", to: "/par", action: "Check" })
    const bad = m.aisles.filter((a) => aisleStatus(a) === "out" || aisleStatus(a) === "fault")
    if (bad.length) items.push({ key: `out-${m.machine_no}`, icon: <PackageX className="text-warning" />, title: `${vtmName(m.name)}: ${bad.length} aisle${bad.length === 1 ? "" : "s"} empty or faulted`, sub: bad.slice(0, 3).map((a) => a.product_name ?? `Aisle ${a.aisle_no}`).join(", "), to: "/par", action: "See aisles" })
  }
  items.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent))

  return (
    <div className="mb-6 space-y-6">
      {d && <MoneyTiles d={d} compact />}
      {money.data === null && !money.loading && !money.error && (
        <p className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          <AlertTriangle className="size-4 text-warning" /> Money isn't set up yet. Run the Money SQL, then the cash and bills strip shows here.
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <NeedsYou items={items} loading={money.loading || vtm.loading} />
        <div className="space-y-6">
          {d && d.sales.length > 0 && <SalesPulse sales={d.sales} machines={machines} />}
          <Machines machines={machines} vtm={vtm.data ?? []} />
        </div>
      </div>
    </div>
  )
}
