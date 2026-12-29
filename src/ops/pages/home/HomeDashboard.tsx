// Owner Home, top half: the one list of things that need Jordan, the money strip,
// sales pulse and machine status. Each widget hides itself if its data isn't set up yet.
import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { AlertTriangle, BellRing, CalendarClock, CircleCheck, ClipboardList, FileText, Inbox, PackageX, ShoppingCart, TrendingDown, TrendingUp, WifiOff } from "lucide-react"
import { PageActions } from "@/ops/components/PageMenu"
import { PageTitle } from "@/ops/Layout"
import { listParOverrides, useData, type Machine } from "@/ops/lib/api"
import { loadStock, parFor, stockSummary } from "@/ops/lib/stock"
import { parTotals } from "@/ops/lib/parCalc"
import { VerticalIcon } from "@/ops/lib/verticals"
import type { LucideIcon } from "lucide-react"
import { addDays, daysBetween, shortDate, today, todayLong } from "@/ops/lib/format"
import { getSettings, loadMoney, monthLabel, moneyNeeds, saveChecks, usd, type MoneyData, type SalesDay } from "@/ops/lib/money"
import { AiFindings } from "@/ops/components/Ai"
import { aiReview, useAiReview, type Finding } from "@/ops/lib/ai"
import { LINKS, machinesBrief, moneyBrief, stockBrief } from "@/ops/lib/aiData"
import { preview } from "@/ops/lib/supabase"
import { aisleStatus, listVtm, vtmName, type VtmMachine } from "@/ops/lib/vtm"
import { dueReminders, reminderTitle } from "@/ops/lib/accounts"
import { statementsToDo } from "@/ops/lib/venue"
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

const agoText = (iso: string | null) => {
  if (!iso) return "No restock logged"
  const n = daysBetween(iso, today())
  return `Restocked ${n <= 0 ? "today" : `${n} day${n === 1 ? "" : "s"} ago`}`
}

function MachineTile({ name, icon: Icon, pct, sub, restocked, offline, warn }: { name: string; icon: LucideIcon; pct: number | null; sub?: React.ReactNode; restocked: string | null; offline?: boolean; warn?: boolean }) {
  const stale = restocked && daysBetween(restocked, today()) > 10
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="flex items-center gap-2 font-heading font-bold uppercase tracking-wide">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" /><span className="truncate">{name}</span>
        {offline && <WifiOff className="ml-auto size-4 shrink-0 text-destructive" aria-label="Offline" />}
      </p>
      <div className="mt-1.5 flex items-center gap-2">
        {pct === null ? <Skeleton className="shimmer h-1.5 flex-1" /> : <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true"><span className={cn("block h-full rounded-full", pct <= 34 ? "bg-[#e19c13]" : "bg-gold")} style={{ width: `${pct}%` }} /></span>}
        <span className={cn("w-20 text-right text-xs tabular-nums", warn ? "font-semibold text-warning" : "text-muted-foreground")}>{pct === null ? "" : `${pct}% stocked`}</span>
      </div>
      <p className={cn("mt-1 text-2xs", stale ? "font-semibold text-warning" : "text-muted-foreground")}>{agoText(restocked)}{sub}</p>
    </div>
  )
}

function Machines({ machines, vtm }: { machines: Machine[]; vtm: VtmMachine[] }) {
  const minis = machines.filter((m) => m.kind === "mini_market" && !m.soon && m.haha_market_id)
  const ids = minis.map((m) => m.id).join(",")
  const par = useData(async () => (ids ? await parFor(ids.split(",")) : null), [ids])
  const ov = useData(listParOverrides)
  const restockOf = (id: string | null) => machines.find((m) => m.id === id)?.last_restock_on ?? null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Machines</CardTitle>
        <CardDescription>How full each machine is. Mini markets are estimated from sales since the last restock; nicotine is live from VTM.</CardDescription>
        <CardAction><TextLink to="/par">Par levels</TextLink></CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {minis.length > 0 && (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-widest text-muted-foreground"><VerticalIcon.mini className="size-3.5" /> Mini markets</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {minis.map((m) => {
                const d = par.data?.[m.id]
                const t = d && ov.data ? parTotals(m, d, ov.data) : null
                const failed = !!par.error
                return <MachineTile key={m.id} name={m.name} icon={VerticalIcon.mini} pct={failed ? 0 : t ? t.pct : null} warn={!!t && t.short > 0}
                  restocked={d?.last_restock ?? m.last_restock_on} sub={t && t.short > 0 ? <> · <span className="font-semibold text-warning">{t.short} low</span></> : null} />
              })}
            </div>
          </div>
        )}
        {vtm.length > 0 && (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-widest text-muted-foreground"><VerticalIcon.nicotine className="size-3.5" /> Nicotine &amp; tobacco</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {vtm.map((m) => {
                const cur = m.aisles.reduce((s, a) => s + a.current_stock, 0), max = m.aisles.reduce((s, a) => s + a.max_stock, 0)
                const low = m.aisles.filter((a) => aisleStatus(a) !== "ok").length
                return <MachineTile key={m.machine_no} name={vtmName(m.name)} icon={VerticalIcon.nicotine} pct={max ? Math.round((cur / max) * 100) : 0}
                  offline={!!m.status && m.status !== "online"} restocked={restockOf(m.machine_id)} warn={low > 0}
                  sub={low > 0 ? <> · <span className="font-semibold text-warning">{low} low</span></> : null} />
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default function HomeDashboard({ machines, notices, left, right }: { machines: Machine[]; notices?: React.ReactNode; left?: React.ReactNode; right?: React.ReactNode }) {
  const money = useData(async () => { try { return await loadMoney() } catch (e) { if (missingTable(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))) return null; throw e } })
  const vtm = useData(listVtm)
  const stock = useData(async () => { try { return await loadStock() } catch { return null } })
  const reqs = useRequests(true)
  const reminders = useData(async () => { try { return await dueReminders() } catch { return [] } })
  const statements = useData(async () => { try { return await statementsToDo() } catch { return [] } })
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
  for (const r of reminders.data ?? []) items.push({ key: `rem-${r.id}`, icon: <BellRing className="text-primary" />, title: `${r.account}: ${reminderTitle(r)}`, sub: `Reminder for ${shortDate(r.remind_on!)}`, to: `/accounts/${r.account_id}`, action: "Open" })
  for (const s of statements.data ?? []) items.push({ key: `stmt-${s.contract_id}-${s.month}`, icon: <FileText className="text-primary" />, title: `${s.name}: ${monthLabel(s.month)} statement is ready`, sub: "Check it, lock it, then write the check", to: `/accounts/statements/${s.contract_id}/${s.month.slice(0, 7)}`, action: "Check" })
  for (const m of vtm.data ?? []) {
    if (m.status && m.status !== "online") items.push({ key: `off-${m.machine_no}`, icon: <WifiOff className="text-destructive" />, urgent: true, title: `${vtmName(m.name)} is offline`, sub: m.last_seen ? `Last seen ${shortDate(m.last_seen.slice(0, 10))}` : "Check the machine", to: "/par", action: "Check" })
    const bad = m.aisles.filter((a) => aisleStatus(a) === "out" || aisleStatus(a) === "fault")
    if (bad.length) items.push({ key: `out-${m.machine_no}`, icon: <PackageX className="text-warning" />, title: `${vtmName(m.name)}: ${bad.length} aisle${bad.length === 1 ? "" : "s"} empty or faulted`, sub: bad.slice(0, 3).map((a) => a.product_name ?? `Aisle ${a.aisle_no}`).join(", "), to: "/par", action: "See aisles" })
  }
  if (stock.data) {
    const s = stockSummary(stock.data)
    if (s.buy.length) items.push({ key: "stock-buy", icon: <ShoppingCart className="text-warning" />, title: `Buy ${s.buy.length} item${s.buy.length === 1 ? "" : "s"} before the next run`, sub: s.buy.slice(0, 4).map((r) => r.name).join(", "), to: "/stock", action: "See stock" })
    if (s.dating.length) items.push({ key: "stock-dating", icon: <CalendarClock className="text-warning" />, title: `${s.dating.length} batch${s.dating.length === 1 ? "" : "es"} dating out`, sub: s.dating.slice(0, 3).map((x) => `${x.name} ${shortDate(x.expires_on)}`).join(" · "), to: "/stock", action: "See stock" })
    if (!stock.data.missingSql && s.stale) items.push({ key: "stock-count", icon: <ClipboardList className="text-muted-foreground" />, title: s.countAge === null ? "Count the storage unit" : `Storage count is ${s.countAge} days old`, sub: "A quick count keeps the buy list right.", to: "/stock", action: "Count" })
  }
  items.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent))

  const brief = () => ({
    needs_you: items.map((i) => ({ title: i.title, detail: i.sub, urgent: !!i.urgent })),
    money: d ? moneyBrief(d) : "not set up",
    stock: stock.data ? stockBrief(stock.data) : "not available",
    machines: machinesBrief(machines, vtm.data ?? []),
    open_customer_requests: reqs.list.filter((r) => r.status === "new").map((r) => ({ kind: KIND[r.kind], machine: r.machine?.venue ?? null, created: r.created_at?.slice(0, 10) })),
  })
  const ai = useAiReview("home", brief, LINKS.home)
  const ready = !!d && !money.loading && !vtm.loading && !stock.loading

  return (
    <>
    <PageTitle title="Home" sub={todayLong()}>{ready && <PageActions>{ai.button}</PageActions>}</PageTitle>
    {notices}
    <div className="mb-6 space-y-6">
      {ai.panel}
      {d && <MondayDigest d={d} ready={ready} brief={brief} />}
      {d && <MoneyTiles d={d} compact />}
      {money.data === null && !money.loading && !money.error && (
        <p className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          <AlertTriangle className="size-4 text-warning" /> Money isn't set up yet. Run the Money SQL, then the cash and bills strip shows here.
        </p>
      )}
      {/* Two independent columns, so a short card never leaves a gap beside a tall one. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <NeedsYou items={items} loading={money.loading || vtm.loading} />
          <Machines machines={machines} vtm={vtm.data ?? []} />
          {left}
        </div>
        <div className="space-y-6">
          {d && d.sales.length > 0 && <SalesPulse sales={d.sales} machines={machines} />}
          {right}
        </div>
      </div>
    </div>
    </>
  )
}

/** Once a week, the first time Home opens on or after Monday: last week in three lines. */
function MondayDigest({ d, ready, brief }: { d: MoneyData; ready: boolean; brief: () => unknown }) {
  const t = today()
  const monday = addDays(t, -((new Date(t + "T12:00").getDay() + 6) % 7))
  const saved = (d.settings.checks.digest ?? null) as { week: string; findings: Finding[]; at: string } | null
  const [digest, setDigest] = useState(saved)
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const started = useRef(false)
  const make = useCallback(async () => {
    setState({ busy: true, error: null })
    try {
      const findings = await aiReview("digest", brief(), LINKS.home)
      const next = { week: monday, findings, at: new Date().toISOString() }
      setDigest(next)
      if (!preview.on) { const s = await getSettings(); await saveChecks({ ...s.checks, digest: next }) }
      setState({ busy: false, error: null })
    } catch (e) { setState({ busy: false, error: e instanceof Error ? e.message : String(e) }) }
  }, [brief, monday])
  useEffect(() => {
    if (!ready || started.current || preview.on || (digest && digest.week >= monday)) return
    started.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once a week, on first open
    void make()
  }, [ready, digest, monday, make])
  if (!digest && !state.busy && !state.error) return null
  return (
    <AiFindings title={`Monday digest · week of ${shortDate(digest?.week ?? monday)}`} busy={state.busy} error={state.error}
      findings={state.busy ? null : digest?.findings ?? null} labels={new Map(LINKS.home.map((l) => [l.path, l.label]))} onRetry={make} />
  )
}
