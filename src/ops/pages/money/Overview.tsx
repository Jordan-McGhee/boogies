import { TooltipProvider } from "@/ops/ui/tooltip"
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { AlertTriangle, CalendarClock, CircleCheck, FileWarning, Receipt as ReceiptIcon, Wallet } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { p } from "@/ops/lib/paths"
import { addDays, daysBetween, longDate, shortDate, today } from "@/ops/lib/format"
import { catKind, dueSoon, moneyNeeds, overview, saveChecks, setAsideMonth, usd, type MoneyData, type NeedIcon, type SetAsideLine } from "@/ops/lib/money"
import { booksChecks, healthScore } from "@/ops/lib/score"
import { TextLink } from "@/ops/components/TextLink"
import { Badge } from "@/ops/ui/badge"
import { Button } from "@/ops/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ops/ui/card"
import { Checkbox } from "@/ops/ui/checkbox"
import { Input } from "@/ops/ui/input"
import { Spinner } from "@/ops/ui/spinner"
import { Bar, Tile } from "./parts"
import { tone, useMoney } from "@/ops/lib/moneyUi"

export default function Overview() {
  const { d, reload } = useMoney()
  const o = overview(d)
  const score = healthScore(d)
  return (
    <div className="space-y-6">
      <MoneyTiles d={d} />
      {/* Two independent columns, so neither side leaves a gap when the other is short. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <SetAside d={d} />
          <Card>
            <CardHeader>
              <CardTitle>Mercury, week by week</CardTitle>
              <CardDescription>Actual for the last 12 weeks, then a rough projection: your recent weekly pace minus the bills on the calendar</CardDescription>
            </CardHeader>
            <CardContent><CashChart d={d} floor={o.floor + o.setAside} /></CardContent>
          </Card>
        </div>
        <div className="space-y-6 lg:col-span-2">
          <NeedsYou d={d} />
        <Card>
          <CardHeader>
            <CardTitle>Health score</CardTitle>
            <CardDescription>Same 8 areas as your dashboard, from the live books{score.missing ? ` · ${score.missing} need more data` : ""}</CardDescription>
            <CardAction className="text-right">
              <span className="text-gold font-heading text-5xl font-extrabold leading-none">{score.total ?? "—"}</span>
              {score.band && <Badge className="ml-2 align-top bg-warning/15 text-warning">{score.band}</Badge>}
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-3">
            {score.areas.map((a) => (
              <div key={a.key} className="space-y-1">
                <div className="flex justify-between text-sm"><span className="font-medium">{a.area}</span><span className="tabular-nums text-muted-foreground">{a.score === null ? "—" : `${Math.round((a.score / 5) * a.weight)}/${a.weight}`}</span></div>
                <Bar pct={a.score === null ? 0 : (a.score / 5) * 100} tone={tone(a.score)} />
                <p className="text-xs text-muted-foreground">{a.detail}</p>
              </div>
            ))}
            <FixedCosts d={d} reload={reload} score={score} />
            <BooksChecklist d={d} reload={reload} />
          </CardContent>
        </Card>
        </div>
      </div>
    </div>
  )
}

export function DueBadge({ days }: { days: number }) {
  return <Badge className={cn("min-w-12 justify-center", days < 0 || days <= 3 ? "bg-destructive/15 text-destructive" : days <= 14 ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground")}>{days < 0 ? "late" : days === 0 ? "today" : `${days}d`}</Badge>
}

export function MoneyTiles({ d, compact }: { d: MoneyData; compact?: boolean }) {
  const o = overview(d)
  const noBank = !d.accounts.some((a) => a.kind === "bank" && a.balance !== null)
  const score = compact ? healthScore(d) : null
  return (
    <TooltipProvider>
    <div className={cn("grid grid-cols-2 gap-3", compact ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
      <Tile label="Cash in Mercury" value={noBank ? "—" : usd(o.cash)} sub={noBank ? "Press Sync to load Mercury" : o.inTransit ? `+ ${usd(o.inTransit)} on the way` : "Bank balance now"} />
      <Tile label="Free cash" value={noBank ? "—" : usd(o.free)} sub={`Floor ${usd(o.floor, false)}`} tone={!noBank && o.free < o.floor ? "bad" : !noBank && o.free < o.floor * 1.3 ? "warn" : undefined}
        info={<>Cash in Mercury minus everything set aside. Your floor is {usd(o.floor, false)}. After the cards and bills due in the next 14 days: {usd(o.afterCards)}.</>} />
      <Tile label="Set aside" value={usd(o.setAside)} sub="Owed out, not yours yet"
        info={<>Sales tax {usd(o.salesTax)} · commissions {usd(o.commissions)} · investor pool {usd(o.investorPool)}{o.teamOwed ? ` · team pay owed ${usd(o.teamOwed)}` : ""}</>} />
      <Tile label="Card use" value={o.cardPct === null ? "—" : `${Math.round(o.cardPct * 100)}%`} sub={o.cardPct === null ? "Add card limits on Bills & debt" : `${usd(o.cardUsed)} of ${usd(o.cardLimit)}`} tone={o.cardPct !== null && o.cardPct >= 0.9 ? "bad" : o.cardPct !== null && o.cardPct >= 0.5 ? "warn" : undefined}>
        {o.cardPct !== null && <Bar pct={o.cardPct * 100} tone={o.cardPct >= 0.9 ? "bad" : o.cardPct >= 0.5 ? "warn" : "good"} />}
      </Tile>
      {score && <Tile label="Health score" value={score.total === null ? "—" : String(score.total)} sub={score.band ?? "Needs more data"} tone={score.total !== null && score.total < 50 ? "warn" : undefined} />}
    </div>
    </TooltipProvider>
  )
}

const GROUPS: [SetAsideLine["group"], string][] = [["owed", "Already earned, owed out"], ["cards", "Cards to pay in full"], ["bills", "Bills from Mercury"]]

/** What has to come out of Mercury in the next 30 days, grouped, against what's in Mercury now. */
function SetAside({ d }: { d: MoneyData }) {
  const s = setAsideMonth(d)
  const onCards = dueSoon(d.bills, 30).filter((b) => b.amount && d.accounts.find((a) => a.id === b.account_id)?.kind === "card")
  return (
    <Card>
      <CardHeader>
        <CardTitle>Set aside: next 30 days</CardTitle>
        <CardDescription>Everything that leaves Mercury through {longDate(s.end)}, and when. Emails go out on each bill's reminder days.</CardDescription>
        <CardAction className="flex gap-3"><TextLink to="/money/bills">All bills</TextLink><TextLink to="/money/plan">Plan</TextLink></CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {GROUPS.map(([g, title]) => {
          const ls = s.lines.filter((l) => l.group === g)
          if (!ls.length) return null
          return (
            <div key={g}>
              <div className="mb-1 flex justify-between text-[11px] font-bold uppercase tracking-widest text-muted-foreground"><span>{title}</span><span className="tabular-nums">{usd(ls.reduce((a, l) => a + l.amount, 0), true)}</span></div>
              <div className="divide-y rounded-lg border">
                {ls.map((l) => (
                  <div key={l.label + (l.due ?? "")} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0"><p className="truncate text-sm font-medium">{l.label}</p><p className="truncate text-xs text-muted-foreground">{l.due ? `Due ${shortDate(l.due)} · ` : ""}{l.note}</p></div>
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <span className="text-sm tabular-nums">{usd(l.amount, true)}</span>
                      {l.due ? <DueBadge days={daysBetween(today(), l.due)} /> : <span className="min-w-12" />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
        {onCards.length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Also due, charged to a card</div>
            <div className="divide-y rounded-lg border border-dashed">
              {onCards.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0"><p className="truncate text-sm">{b.name}</p><p className="truncate text-xs text-muted-foreground">Due {shortDate(b.next_due)} · on {d.accounts.find((a) => a.id === b.account_id)?.name} · counted in that card's payoff</p></div>
                  <div className="flex items-center gap-2 whitespace-nowrap"><span className="text-sm tabular-nums text-muted-foreground">{usd(b.amount, true)}</span><DueBadge days={b.days} /></div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/60 p-3 text-center">
          <div><p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Set aside</p><p className="font-heading text-xl font-bold tabular-nums">{usd(s.total)}</p></div>
          <div><p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">In Mercury</p><p className="font-heading text-xl font-bold tabular-nums">{usd(s.cash)}</p></div>
          <div><p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Left</p><p className={cn("font-heading text-xl font-bold tabular-nums", s.left < 0 ? "text-destructive" : "text-primary")}>{usd(s.left)}</p></div>
        </div>
        <p className="text-xs text-muted-foreground">Sales coming in over the month aren't counted, so "Left" is the worst case. The <TextLink to="/money/plan">Plan</TextLink> adds expected sales week by week.</p>
      </CardContent>
    </Card>
  )
}

const ICON: Record<NeedIcon, React.ReactNode> = {
  alert: <AlertTriangle className="text-destructive" />, wallet: <Wallet className="text-destructive" />, receipt: <ReceiptIcon className="text-primary" />,
  "receipt-bad": <ReceiptIcon className="text-destructive" />, file: <FileWarning className="text-primary" />, "file-muted": <FileWarning className="text-muted-foreground" />,
  calendar: <CalendarClock className="text-warning" />, paid: <CircleCheck className="text-success" />,
}
export function NeedIconView({ kind }: { kind: NeedIcon }) { return <span className="[&>svg]:size-5">{ICON[kind]}</span> }

function NeedsYou({ d, className }: { d: MoneyData; className?: string }) {
  const items = moneyNeeds(d)
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Needs you</CardTitle>
        <CardDescription>Cleared items drop off on their own</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {!items.length && <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CircleCheck className="size-4 text-success" /> All caught up.</p>}
        {items.map((i) => (
          <div key={i.key} className="flex flex-wrap items-center gap-3 py-3">
            <NeedIconView kind={i.icon} />
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{i.title}</p><p className="text-xs text-muted-foreground">{i.sub}</p></div>
            <Button size="sm" variant={i.urgent ? "default" : "outline"} asChild><Link to={p(i.to)}>{i.action}</Link></Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

/** Fixed costs drive four of the eight areas, so the owner can set the real monthly number. */
function FixedCosts({ d, reload, score }: { d: MoneyData; reload: () => Promise<void>; score: ReturnType<typeof healthScore> }) {
  const [v, setV] = useState(score.fixedIsSet ? String(score.fixed) : "")
  const [busy, setBusy] = useState(false)
  const save = async (clear?: boolean) => {
    setBusy(true)
    try {
      const n = Number(v.replace(/[$,]/g, ""))
      await saveChecks({ ...d.settings.checks, fixed_monthly: clear || !n ? null : n })
      if (clear) setV("")
      await reload()
    } catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
    finally { setBusy(false) }
  }
  return (
    <div className={cn("rounded-lg border p-3", !score.fixedIsSet && "border-warning/40 bg-warning/5")}>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-widest text-primary">Fixed costs per month</p>
      <p className="mb-2 text-xs text-muted-foreground">
        {score.fixedIsSet
          ? <>Using your number. The ledger alone shows {score.ledgerFixed === null ? "too little history" : `${usd(score.ledgerFixed, false)}/mo`}.</>
          : <span className="text-warning">Using the ledger only ({score.ledgerFixed === null ? "too little history" : `${usd(score.ledgerFixed, false)}/mo`}). It misses fees taken out of payouts, restock labor and the {score.uncategorized} uncategorized costs, so Liquidity, Cash generation, Debt load and New commitments score too high. Enter your real monthly number.</span>}
      </p>
      <div className="flex gap-2">
        <Input aria-label="Fixed costs per month" inputMode="decimal" placeholder="e.g. 1,800" value={v} onChange={(e) => setV(e.target.value)} className="h-9" />
        <Button size="sm" className="h-9" disabled={busy || !v.trim()} onClick={() => save()}>{busy ? <Spinner /> : "Save"}</Button>
        {score.fixedIsSet && <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => save(true)}>Use ledger</Button>}
      </div>
    </div>
  )
}

function BooksChecklist({ d, reload }: { d: MoneyData; reload: () => Promise<void> }) {
  const checks = booksChecks(d)
  const manual: Record<string, (on: boolean) => Record<string, unknown>> = {
    inventory: (on) => ({ inventory_counted_on: on ? today() : null }),
    autopay: (on) => ({ autopay: on }),
    tax: (on) => ({ sales_tax_squared: on }),
  }
  const toggle = async (key: string, on: boolean) => {
    try { await saveChecks({ ...d.settings.checks, ...manual[key](on) }); await reload() }
    catch (e) { toast.error("Couldn't save", { description: e instanceof Error ? e.message : String(e) }) }
  }
  return (
    <div className="rounded-lg border bg-secondary/40 p-3">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-primary">Books checklist</p>
      {checks.map((c) => (
        <label key={c.key} className={cn("flex items-start gap-2 py-1 text-sm", manual[c.key] ? "cursor-pointer" : "")}>
          <Checkbox className="mt-0.5" checked={c.passed} disabled={!manual[c.key]} onCheckedChange={(v) => manual[c.key] && toggle(c.key, !!v)} />
          <span className="flex-1">{c.label}{!c.passed && <span className="block text-xs text-muted-foreground">{c.fix}</span>}</span>
        </label>
      ))}
    </div>
  )
}

/** Weekly Mercury balance: actual (walked back from today's balance) and a rough projection. */
function CashChart({ d, floor }: { d: MoneyData; floor: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const series = useMemo(() => {
    const t = today()
    const banks = new Set(d.accounts.filter((a) => a.kind === "bank" && !a.is_personal).map((a) => a.id))
    const now = d.accounts.filter((a) => banks.has(a.id)).reduce((s, a) => s + (a.balance ?? 0), 0)
    if (!banks.size || !d.accounts.some((a) => banks.has(a.id) && a.balance !== null)) return null
    const lines = d.txns.filter((x) => banks.has(x.account_id) && !x.pending)
    const weeks: { label: string; end: string; value: number; actual: boolean }[] = []
    // Actual: balance at the end of each of the last 12 weeks.
    for (let w = 12; w >= 0; w--) {
      const end = addDays(t, -7 * w)
      const after = lines.filter((x) => x.posted_on > end).reduce((s, x) => s + x.amount, 0)
      weeks.push({ label: shortDate(end), end, value: now - after, actual: true })
    }
    // Projection: average weekly change over the last 8 weeks, leaving out bill-type lines,
    // then the bills on the calendar in the week they're due.
    const kind = catKind(d.cats)
    const billKinds = new Set(["loan", "tax", "commission", "investor", "transfer"])
    const recent = lines.filter((x) => x.posted_on > addDays(t, -56) && !billKinds.has(kind.get(x.category_id ?? "") ?? ""))
    const pace = recent.reduce((s, x) => s + x.amount, 0) / 8
    let v = now
    for (let w = 1; w <= 8; w++) {
      const start = addDays(t, 7 * (w - 1) + 1), end = addDays(t, 7 * w)
      const bills = d.bills.filter((b) => b.next_due >= start && b.next_due <= end && (!b.account_id || banks.has(b.account_id))).reduce((s, b) => s + (b.amount ?? 0), 0)
      v += pace - bills
      weeks.push({ label: shortDate(end), end, value: v, actual: false })
    }
    return weeks
  }, [d])
  if (!series) return <p className="py-8 text-center text-sm text-muted-foreground">Shows once Mercury is connected and synced.</p>
  const W = 640, H = 220, P = { l: 48, r: 10, t: 10, b: 26 }
  const vals = [...series.map((s) => s.value), floor, 0]
  const max = Math.max(...vals) * 1.1, min = Math.min(0, ...vals)
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / (series.length - 1)
  const y = (v: number) => P.t + (1 - (v - min) / (max - min || 1)) * (H - P.t - P.b)
  const lastActual = series.filter((s) => s.actual).length - 1
  const path = (a: number, b: number) => series.slice(a, b + 1).map((s, k) => `${k ? "L" : "M"}${x(a + k)},${y(s.value)}`).join("")
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(1, max - min)))) / 2
  const ticks = Array.from({ length: 12 }, (_, i) => Math.ceil(min / step) * step + i * step).filter((v) => v <= max).filter((_, i, a) => a.length <= 6 || i % 2 === 0)
  const low = series.slice(lastActual).reduce((a, b) => (b.value < a.value ? b : a))
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(series.length - 1, Math.round(((px - P.l) / (W - P.l - P.r)) * (series.length - 1))))) }}>
        {ticks.map((t) => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#2e2a22" /><text x={P.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#a39b88">{usd(t, false)}</text></g>)}
        <line x1={P.l} x2={W - P.r} y1={y(floor)} y2={y(floor)} stroke="#e5484d" strokeDasharray="4 4" />
        <text x={W - P.r} y={y(floor) - 5} textAnchor="end" fontSize="10" fill="#e5484d">Floor + set-asides</text>
        <path d={path(0, lastActual)} fill="none" stroke="#fad458" strokeWidth="2.5" />
        <path d={path(lastActual, series.length - 1)} fill="none" stroke="#fad458" strokeWidth="2" strokeDasharray="5 4" />
        {series.map((s, i) => i % 3 === 0 && <text key={s.end} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="#a39b88">{s.label}</text>)}
        {hover !== null && <><line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="#a39b88" strokeOpacity="0.4" /><circle cx={x(hover)} cy={y(series[hover].value)} r="4" fill="#fad458" /></>}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow" style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 60px), calc(100% - 130px))` }}>
          <p className="font-semibold">Week ending {series[hover].label}</p>
          <p>{usd(series[hover].value)} {series[hover].actual ? "actual" : "projected"}</p>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Solid = actual · dashed = projected. Lowest projected: <span className="text-foreground">{usd(low.value)} week ending {low.label}</span>.</p>
    </div>
  )
}
